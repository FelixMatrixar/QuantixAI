import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Query,
  Body,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
  UseGuards,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
  ConflictException,
  HttpCode,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import type { Response } from 'express'
import { diskStorage } from 'multer'
import { extname, resolve } from 'path'
import { existsSync, mkdirSync } from 'fs'
import { ClerkGuard } from '../auth/clerk.guard'
import { ChatService } from './chat.service'
import { ChatGateway } from './chat.gateway'
import { AgentService } from '../agent/agent.service'
import { BomExportClient }  from '../mcp-clients/bom-export.client'
import { PdfEngineClient } from '../mcp-clients/pdf-engine.client'
import { Logger } from '../logger/logger.service'
import type { DrawingBbox } from '../types/drawing'

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? 'uploads'

@Controller('chat/conversations')
export class ChatController {
  constructor(
    private readonly chat:       ChatService,
    private readonly gateway:    ChatGateway,
    private readonly agent:      AgentService,
    private readonly bomClient:  BomExportClient,
    private readonly pdfEngine:  PdfEngineClient,
    private readonly logger:     Logger,
  ) {}

  @UseGuards(ClerkGuard)
  @Get()
  listConversations(@Req() req: { userId: string }) {
    return this.chat.listConversations(req.userId)
  }

  @UseGuards(ClerkGuard)
  @Post()
  async createConversation(@Req() req: { userId: string }, @Body() body: { pdf_type?: 'vector' | 'raster' }) {
    const count = await this.chat.countConversations(req.userId)
    if (count >= 2) {
      throw new ForbiddenException('Usage limit reached — you have used your 2 free analyses. Contact us to upgrade.')
    }
    return this.chat.createConversation(body.pdf_type ?? 'vector', req.userId)
  }

  @Get(':id')
  getConversation(@Param('id') id: string) {
    return this.chat.getConversation(id)
  }

  @Patch(':id')
  updateConversation(@Param('id') id: string, @Body() body: { title?: string }) {
    if (!body.title?.trim()) throw new BadRequestException('title is required')
    return this.chat.updateTitle(id, body.title.trim())
  }

  @Delete(':id')
  @HttpCode(204)
  async deleteConversation(@Param('id') id: string) {
    await this.chat.deleteConversation(id)
  }

  @UseGuards(ClerkGuard)
  @Post(':id/messages')
  @HttpCode(202)
  async sendMessage(
    @Req() req: { userId: string },
    @Param('id') conversationId: string,
    @Body() body: { content?: string; drawingBbox?: DrawingBbox },
  ) {
    const content = body.content?.trim()
    if (!content) throw new BadRequestException('content is required')

    const msgCount = await this.chat.countUserMessages(req.userId)
    if (msgCount >= 10) {
      throw new ForbiddenException('Message limit reached — you have used your 10 free messages. Contact us to upgrade.')
    }

    const conv = await this.chat.getConversation(conversationId)
    if (!conv.workingPdfPath) throw new BadRequestException('No PDF uploaded for this conversation')

    await this.chat.saveUserMessage(conversationId, content, body.drawingBbox)
    this.gateway.emitThinking(conversationId)

    // Fire agent asynchronously — response arrives via WebSocket
    this.runAgent(conversationId, conv.workingPdfPath, conv.pdfType as 'vector' | 'raster', content, body.drawingBbox).catch(err => {
      this.logger.error({
        context:        'ChatController',
        message:        'Unhandled agent error',
        conversationId,
        stack:          err instanceof Error ? err.stack : String(err),
      })
    })

    return { status: 'accepted' }
  }

  private async runAgent(
    conversationId: string,
    pdfPath:        string,
    pdfType:        'vector' | 'raster',
    userMessage:    string,
    drawingBbox?:   DrawingBbox,
  ) {
    let toolIndex = 0

    const result = await this.agent.run({
      conversationId,
      pdfPath,
      pdfType,
      userMessage,
      drawingBbox,
      onToken: token => this.gateway.emitToken(conversationId, token),
      onToolCall: ({ tool, args }) =>
        this.gateway.emitToolCall(conversationId, { tool, args, index: toolIndex }),
      onToolDone: record => {
        this.gateway.emitToolDone(conversationId, record)
        toolIndex++

        // Notify clients whenever a page is written to (both vector and raster)
        if (record.tool === 'annotate_member' || record.tool === 'annotate_raster_page') {
          this.gateway.emitPdfUpdated(conversationId)
        }
        if (record.tool === 'save_page_checkpoint') {
          const r = record.result as Record<string, unknown>
          this.gateway.emitPageCheckpoint(
            conversationId,
            Number(r?.page_num ?? 0),
            Number(r?.member_count ?? 0),
          )
        }
      },
    })

    this.gateway.emitMessageDone(conversationId, result.assistantMessage, result.hasDownloads)
  }

  @Get(':id/lines')
  async getLines(
    @Param('id') id: string,
    @Query('page') page?: string,
  ) {
    const conv = await this.chat.getConversation(id)
    if (!conv.workingPdfPath) throw new NotFoundException('No PDF uploaded for this conversation')
    const pageNum = Math.max(0, parseInt(page ?? '0', 10) || 0)
    return this.pdfEngine.call('/get-all-lines', { pdf_path: conv.workingPdfPath, page_num: pageNum })
  }

  @Get(':id/raster-ocr')
  async getRasterOcr(
    @Param('id') id: string,
    @Query('page') page?: string,
  ) {
    const conv = await this.chat.getConversation(id)
    if (!conv.workingPdfPath) throw new NotFoundException('No PDF uploaded for this conversation')
    const pageNum = Math.max(0, parseInt(page ?? '0', 10) || 0)
    return this.pdfEngine.call('/raster-ocr', { pdf_path: conv.workingPdfPath, page_num: pageNum })
  }

  @Post(':id/upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, cb) => {
          if (!existsSync(UPLOAD_DIR)) mkdirSync(UPLOAD_DIR, { recursive: true })
          cb(null, UPLOAD_DIR)
        },
        filename: (req, file, cb) => {
          const id  = (req.params as Record<string, string>).id
          const ext = extname(file.originalname)
          cb(null, `orig_${id}${ext}`)
        },
      }),
    }),
  )
  async uploadPdf(
    @Param('id') conversationId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    if (!file) throw new BadRequestException('No file uploaded')

    const conv = await this.chat.getConversation(conversationId)
    if (conv.pdfPath) {
      throw new ConflictException(
        'This conversation already has a PDF. Start a new conversation to upload a different drawing.',
      )
    }

    const maxSizeMb = parseInt(process.env.UPLOAD_MAX_SIZE_MB ?? '50', 10)
    if (file.size > maxSizeMb * 1024 * 1024) {
      throw new PayloadTooLargeException(
        `File exceeds maximum upload size of ${maxSizeMb} MB`,
      )
    }

    const allowedExts = ['.pdf']
    if (!allowedExts.includes(extname(file.originalname).toLowerCase())) {
      throw new BadRequestException('Only PDF files are accepted')
    }

    // Validate page count via PDF engine before accepting the file
    const maxPages = parseInt(process.env.UPLOAD_MAX_PAGES ?? '10', 10)
    try {
      const engineUrl = process.env.PYTHON_PDF_ENGINE_URL ?? 'http://localhost:8001'
      const countRes  = await fetch(`${engineUrl}/page-count`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ pdf_path: resolve(file.path) }),
      })
      if (countRes.ok) {
        const { page_count } = await countRes.json() as { page_count: number }
        if (page_count > maxPages) {
          throw new UnprocessableEntityException(
            `Drawing set has ${page_count} pages — please split into sets of ${maxPages} or fewer`,
          )
        }
      }
    } catch (err) {
      if (err instanceof UnprocessableEntityException) throw err
      // Engine not reachable — skip validation, let annotation fail later
      this.logger.warn({ context: 'ChatController', message: 'Page count check skipped', error: String(err) })
    }

    // Copy to working path — use absolute paths so the Python PDF engine
    // can locate the file regardless of its own working directory
    const origAbsPath    = resolve(file.path)
    const workingAbsPath = resolve(UPLOAD_DIR, `work_${conversationId}.pdf`)
    const { copyFileSync } = await import('fs')
    copyFileSync(origAbsPath, workingAbsPath)

    await this.chat.setPdfPath(conversationId, origAbsPath, file.originalname)
    await this.chat.setWorkingPdfPath(conversationId, workingAbsPath)

    return { pdfPath: file.path, workingPdfPath: workingAbsPath }
  }

  @Get(':id/pdf')
  async getPdf(@Param('id') id: string, @Res() res: Response) {
    const conv = await this.chat.getConversation(id)
    if (!conv.workingPdfPath) throw new NotFoundException('No PDF uploaded for this conversation')
    res.setHeader('Content-Disposition', 'inline; filename="drawing.pdf"')
    res.setHeader('Content-Type', 'application/pdf')
    res.sendFile(conv.workingPdfPath)
  }

  @Get(':id/pdf/page/:num')
  async getPageCheckpoint(@Param('id') id: string, @Param('num') num: string, @Res() res: Response) {
    const pageNum   = parseInt(num, 10)
    const checkPath = resolve(UPLOAD_DIR, `checkpoints_${id}`, `page_${pageNum}.pdf`)

    if (!existsSync(checkPath)) {
      throw new NotFoundException(`No checkpoint exists for page ${pageNum + 1}`)
    }

    res.setHeader('Content-Disposition', `inline; filename="page_${pageNum}.pdf"`)
    res.setHeader('Content-Type', 'application/pdf')
    res.sendFile(checkPath)
  }

  @Get(':id/bom')
  async getBom(@Param('id') id: string, @Res() res: Response) {
    try {
      const items = await this.chat.collectBomItems(id)

      if (items.length === 0) {
        throw new NotFoundException('No annotations found for this conversation — annotate some members first')
      }

      const xlsx = await this.bomClient.exportBom(items)
      const conv = await this.chat.getConversation(id)
      const filename = conv.filename
        ? conv.filename.replace(/\.[^.]+$/, '') + '_BOM.xlsx'
        : `BOM_${id}.xlsx`

      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
      res.setHeader('Content-Length', xlsx.length)
      res.send(xlsx)
    } catch (err) {
      if (err instanceof NotFoundException) throw err
      this.logger.error({
        context:        'ChatController',
        message:        'BOM export failed',
        conversationId: id,
        stack:          err instanceof Error ? err.stack : String(err),
      })
      throw err
    }
  }

  /** Upload a reference example image (PNG/JPG) used for one-shot learning. */
  @Post('reference-example')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_req, _file, cb) => {
          if (!existsSync(UPLOAD_DIR)) mkdirSync(UPLOAD_DIR, { recursive: true })
          cb(null, UPLOAD_DIR)
        },
        filename: (_req, _file, cb) => cb(null, 'reference_example.png'),
      }),
    }),
  )
  uploadReferenceExample(@UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('No file uploaded')
    return { saved: true, path: file.path }
  }
}
