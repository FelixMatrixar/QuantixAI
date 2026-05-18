import { Injectable, NotFoundException } from '@nestjs/common'
import { PrismaService } from '../prisma/prisma.service'
import { Logger } from '../logger/logger.service'
import { MessageRole } from '@prisma/client'
import type { LlmMessage } from '../agent/agent.service'

type HistoryMsg = { role: string; content: string; toolCalls?: unknown }

function summariseTool(tc: ToolCallRecord): string {
  const page = (tc.args as Record<string, unknown>)?.page_num
  const N    = page !== undefined ? Number(page) + 1 : null

  switch (tc.tool) {
    case 'annotate_member': {
      const label = (tc.result as Record<string, unknown>)?.label_text ?? ''
      return `page ${N}: annotate_member — ${label}`
    }
    case 'save_page_checkpoint': {
      const count = (tc.result as Record<string, unknown>)?.member_count ?? ''
      return `page ${N}: checkpoint saved — ${count} members`
    }
    case 'get_drawing_scale': {
      const text = (tc.result as Record<string, unknown>)?.scale_text ?? 'unknown'
      return `page ${N}: scale detected ${text}`
    }
    case 'rasterize_page':
      return `page ${N}: rasterized`
    case 'get_page_count': {
      const count = (tc.result as Record<string, unknown>)?.page_count ?? ''
      return `page_count: ${count}`
    }
    case 'snap_vector_in_bbox': {
      const len = (tc.result as Record<string, unknown>)?.length_pts ?? ''
      return `page ${N}: snapped vector, length ${len} pts`
    }
    case 'annotate_raster_page': {
      const count   = (tc.result as Record<string, unknown>)?.annotated_count ?? 0
      const totalM  = (tc.result as Record<string, unknown>)?.total_length_m ?? 0
      return `page ${N}: raster annotated — ${count} members, ${totalM}m total`
    }
    default:
      return `${tc.tool}: ok`
  }
}

export function buildHistoryFromMessages(msgs: HistoryMsg[]): LlmMessage[] {
  const out: LlmMessage[] = []
  for (const msg of msgs) {
    if (msg.role === 'USER') {
      out.push({ role: 'user', content: msg.content })
    } else {
      const toolCalls = (msg.toolCalls ?? []) as ToolCallRecord[]
      const summary = toolCalls
        .filter(tc => !tc.error && tc.result !== null)
        .map(tc => summariseTool(tc))
        .join('\n')
      out.push({
        role:    'assistant',
        content: summary ? `${summary}\n${msg.content}` : msg.content,
      })
    }
  }
  return out
}

export interface ToolCallRecord {
  tool:      string
  args:      Record<string, unknown>
  result:    unknown
  error?:    string
  durationMs: number
}

export interface BomItemData {
  mark:           string | null
  label_text:     string        // raw label as written on the PDF, e.g. "SB1 - 4.381m"
  designation:    string | null // section profile if known, null otherwise
  length_m:       number | null // null when label has no length (mark-only annotations)
  mass_per_m:     number | null
  multiplier:     number
  total_length_m: number | null
  page_num:       number | null
}

/** Parse "MARK - LENGTHunit" → {mark, length_m}. Works with m, cm, mm. */
function parseLabelText(label: string): { mark: string | null; length_m: number | null } {
  const parts = label.split(' - ').map(s => s.trim())
  const mark = parts[0] || null

  if (parts.length < 2) return { mark, length_m: null }

  const lenStr = parts[parts.length - 1]
  const m = lenStr.match(/^([\d.]+)\s*(m|cm|mm)?$/i)
  if (!m) return { mark, length_m: null }

  const num  = parseFloat(m[1])
  const unit = (m[2] ?? 'm').toLowerCase()
  const length_m =
    unit === 'cm'  ? parseFloat((num / 100).toFixed(3))  :
    unit === 'mm'  ? parseFloat((num / 1000).toFixed(3)) :
    parseFloat(num.toFixed(3))

  return { mark, length_m }
}

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: Logger,
  ) {}

  async createConversation(pdfType: 'vector' | 'raster' = 'vector', userId?: string) {
    return this.prisma.conversation.create({ data: { pdfType, userId } })
  }

  async countConversations(userId: string): Promise<number> {
    return this.prisma.conversation.count({ where: { userId } })
  }

  async countUserMessages(userId: string): Promise<number> {
    return this.prisma.message.count({
      where: { role: MessageRole.USER, conversation: { userId } },
    })
  }

  async getConversation(id: string) {
    const conv = await this.prisma.conversation.findUnique({
      where:   { id },
      include: { messages: { orderBy: { createdAt: 'asc' } } },
    })
    if (!conv) throw new NotFoundException('Conversation not found')
    return conv
  }

  async listConversations(userId: string) {
    return this.prisma.conversation.findMany({
      where:   { userId, deletedAt: null },
      orderBy: { updatedAt: 'desc' },
      select:  { id: true, title: true, filename: true, createdAt: true, updatedAt: true },
    })
  }

  async deleteConversation(id: string) {
    await this.prisma.conversation.update({ where: { id }, data: { deletedAt: new Date() } })
  }

  async setPdfPath(id: string, pdfPath: string, filename: string) {
    const title = filename
      .replace(/\.[^.]+$/, '')     // remove extension
      .replace(/_/g, ' ')          // underscores → spaces
    return this.prisma.conversation.update({
      where: { id },
      data:  { pdfPath, filename, title },
    })
  }

  async setWorkingPdfPath(id: string, workingPdfPath: string) {
    return this.prisma.conversation.update({
      where: { id },
      data:  { workingPdfPath },
    })
  }

  async updateTitle(id: string, title: string) {
    return this.prisma.conversation.update({
      where: { id },
      data:  { title },
    })
  }

  async saveUserMessage(conversationId: string, content: string, drawingBbox?: object) {
    return this.prisma.message.create({
      data: {
        conversationId,
        role:        MessageRole.USER,
        content,
        drawingBbox: drawingBbox ?? undefined,
      },
    })
  }

  async saveAssistantMessage(
    conversationId: string,
    content:        string,
    toolCalls:      ToolCallRecord[],
    llmTier:        string,
  ) {
    return this.prisma.message.create({
      data: {
        conversationId,
        role:      MessageRole.ASSISTANT,
        content,
        toolCalls: toolCalls as object[],
        llmTier,
      },
    })
  }

  /** Sync: converts persisted message rows into LLM-ready history. */
  buildHistory(msgs: Array<{ role: string; content: string; toolCalls?: unknown }>): LlmMessage[] {
    return buildHistoryFromMessages(msgs)
  }

  async logLlmCall(params: {
    conversationId?: string
    model:           string
    success:         boolean
    errorCode?:      string
    durationMs:      number
  }) {
    try {
      await this.prisma.llmCallLog.create({ data: params })
    } catch (err) {
      this.logger.error({
        context:       'ChatService',
        message:       'Failed to write LlmCallLog',
        conversationId: params.conversationId ?? null,
        stack:         err instanceof Error ? err.stack : String(err),
      })
    }
  }

  /**
   * Walk all ASSISTANT messages and collect one BomItemData per successful
   * annotate_member call. Parses mark + length directly from label_text so
   * the BOM works for any drawing type without needing a structured bom_item.
   */
  async collectBomItems(conversationId: string): Promise<BomItemData[]> {
    const conv    = await this.getConversation(conversationId)
    const itemMap = new Map<string, BomItemData>()  // key → aggregated item

    for (const msg of conv.messages) {
      if (msg.role !== 'ASSISTANT') continue
      const toolCalls = (msg.toolCalls ?? []) as unknown as ToolCallRecord[]

      for (const tc of toolCalls) {
        if (tc.error) continue

        if (tc.tool === 'annotate_member') {
          const result = tc.result as Record<string, unknown> | null
          if (!result || result.skipped) continue

          const label    = (tc.args.label_text as string | undefined) ?? ''
          const page_num = tc.args.page_num != null ? Number(tc.args.page_num) : null
          if (!label) continue

          const key = `${page_num}:${label}`
          const { mark, length_m } = parseLabelText(label)

          const existing = itemMap.get(key)
          if (existing) {
            existing.multiplier++
            existing.total_length_m = length_m != null ? parseFloat((length_m * existing.multiplier).toFixed(3)) : null
          } else {
            itemMap.set(key, {
              mark, label_text: label, designation: null, length_m,
              mass_per_m: null, multiplier: 1, total_length_m: length_m, page_num,
            })
          }
        }

        if (tc.tool === 'annotate_raster_page') {
          const result   = tc.result as Record<string, unknown> | null
          const marks    = (result?.marks ?? []) as Array<{ mark: string; length_m: number | null }>
          const page_num = tc.args.page_num != null ? Number(tc.args.page_num) : null

          for (const m of marks) {
            const label = m.length_m != null ? `${m.mark} - ${m.length_m.toFixed(3)}m` : m.mark
            const key   = `${page_num}:${label}`

            const existing = itemMap.get(key)
            if (existing) {
              existing.multiplier++
              existing.total_length_m = m.length_m != null ? parseFloat((m.length_m * existing.multiplier).toFixed(3)) : null
            } else {
              itemMap.set(key, {
                mark: m.mark, label_text: label, designation: null, length_m: m.length_m,
                mass_per_m: null, multiplier: 1, total_length_m: m.length_m, page_num,
              })
            }
          }
        }
      }
    }

    return Array.from(itemMap.values())
  }
}
