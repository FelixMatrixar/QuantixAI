import { Injectable, Inject } from '@nestjs/common'
import { existsSync, readFileSync } from 'fs'
import { resolve } from 'path'
import { Logger } from '../logger/logger.service'
import { ChatService, ToolCallRecord } from '../chat/chat.service'
import { SYSTEM_PROMPT } from './agent.prompts'
import { stripFencesAndParse, safeObservation } from './agent.utils'
import type { DrawingBbox } from '../types/drawing'

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? 'uploads'
// Configurable via env; default looks in apps/api/reference/ next to the source tree
const REFERENCE_IMAGE_PATH = process.env.REFERENCE_IMAGE_PATH
  ? resolve(process.env.REFERENCE_IMAGE_PATH)
  : resolve('reference', 'reference_example.png')

function maxIterations() {
  return parseInt(process.env.AGENT_MAX_ITERATIONS ?? '40', 10)
}

export interface LlmMessage {
  role:    'user' | 'assistant' | 'system'
  content: string | ContentBlock[]
}

interface ContentBlock {
  type:       'text' | 'image_url'
  text?:      string
  image_url?: { url: string }
}

export interface AgentRunOptions {
  conversationId: string
  pdfPath:        string
  pdfType:        'vector' | 'raster'
  userMessage:    string
  drawingBbox?:   DrawingBbox
  onToken?:       (token: string) => void
  onToolCall?:    (call: { tool: string; args: unknown }) => void
  onToolDone?:    (record: ToolCallRecord & { index: number }) => void
}

export interface ToolExecutor {
  execute(tool: string, args: unknown, pdfPath: string, regionBbox?: DrawingBbox): Promise<{ result: unknown; durationMs: number }>
}

export interface LlmCaller {
  call(messages: LlmMessage[], opts?: { onToken?: (t: string) => void }): Promise<{ text: string }>
}

@Injectable()
export class AgentService {
  // mark-to-profile cache keyed by conversationId
  private scheduleCache = new Map<string, Map<string, string>>()

  constructor(
    @Inject('LlmCaller')    private readonly llm:    LlmCaller,
    @Inject('ToolExecutor') private readonly tools:  ToolExecutor,
    private readonly chat:   ChatService,
    private readonly logger: Logger,
  ) {}

  async run(opts: AgentRunOptions): Promise<{ assistantMessage: string; hasDownloads: boolean }> {
    const { conversationId, pdfPath, pdfType, userMessage, drawingBbox, onToken, onToolCall, onToolDone } = opts

    // Build the message history for context
    const history = await this.buildHistory(conversationId)

    // Build system prompt with PDF context and drawing type
    const systemPrompt = `${SYSTEM_PROMPT}

PDF_TYPE: ${pdfType}

## Current Session Context
A PDF drawing has been uploaded and is ready for processing. The pdf_path is already set and available to all tools. You can immediately start calling tools like get_page_count, rasterize_page, get_drawing_scale, etc. without asking the user to upload a file.`

    // Inject drawing bbox hint into user message if provided
    const userContent = drawingBbox
      ? `[REFERENCE BOX — page_num=${drawingBbox.page} (0-indexed), bbox_pts=[${drawingBbox.x0},${drawingBbox.y0},${drawingBbox.x1},${drawingBbox.y1}] (PDF points).
The user has drawn this box around ONE specific instance of a mark code on the drawing. Follow this exact sequence:
1. Call find_members_by_pattern with broad patterns on page ${drawingBbox.page} to see all marks. Identify which mark code has its centre (cx, cy) inside the reference box — that is the target mark.
2. Call snap_vector_in_bbox using exactly this bbox_pts to capture the member geometry of the reference instance.
3. Annotate this reference instance first.
4. Find ALL OTHER instances of the SAME mark code on the page from the find_members_by_pattern results and annotate each one using the full-page direction-aware workflow (Step 2 in the standard workflow).
Do NOT limit annotation to inside this box — annotate every instance of the identified mark code across the entire page.]\n${userMessage}`
      : userMessage

    const referenceMessages = this.loadReferenceExampleMessages()

    const messages: LlmMessage[] = [
      { role: 'system',    content: systemPrompt },
      ...referenceMessages,
      ...history,
      { role: 'user',      content: userContent },
    ]

    const toolCallRecords: ToolCallRecord[] = []
    let   iterations = 0
    let   finalText  = ''

    try {
      while (iterations < maxIterations()) {
        iterations++

        const response = await this.llm.call(messages, { onToken })
        const text     = response.text

        // Extract all <tool_call> blocks from the response
        const toolCalls = this.extractToolCalls(text)

        if (toolCalls.length === 0) {
          // No tool calls — this is the final answer
          finalText = text
          break
        }

        // Append the assistant's tool-call response to the message thread
        messages.push({ role: 'assistant', content: text })

        // Execute each tool call and collect observations
        const observations: string[] = []

        for (const { tool, args } of toolCalls) {
          onToolCall?.({ tool, args })

          let result:     unknown = null
          let error:      string | undefined
          let durationMs: number = 0

          try {
            const outcome = await this.executWithRetry(tool, args, pdfPath, drawingBbox)
            result     = outcome.result
            durationMs = outcome.durationMs
          } catch (err) {
            error = err instanceof Error ? err.message : String(err)
            this.logger.error({
              context:        'AgentService',
              message:        'Tool call failed',
              tool,
              conversationId,
              stack:          err instanceof Error ? err.stack : String(err),
            })
          }

          const record: ToolCallRecord = { tool, args: args as Record<string, unknown>, result, error, durationMs }
          toolCallRecords.push(record)
          onToolDone?.({ ...record, index: toolCallRecords.length - 1 })

          // Handle vision injection for image-returning tools
          const obs = this.buildObservation(tool, result, messages, drawingBbox)
          observations.push(`<observation tool="${tool}">${obs}</observation>`)
        }

        // Feed all observations back to the LLM as a user turn
        messages.push({ role: 'user', content: observations.join('\n') })
      }

      if (iterations >= maxIterations()) {
        const warning = 'I reached the maximum iterations limit and could not complete the task. Please try a more specific request.'
        onToken?.(warning)
        finalText = warning
        this.logger.warn({
          context:        'AgentService',
          message:        'MAX_ITERATIONS reached',
          iterations,
          conversationId,
        })
      }
    } catch (err) {
      this.logger.error({
        context:        'AgentService',
        message:        'Unhandled error in ReAct loop',
        conversationId,
        stack:          err instanceof Error ? err.stack : String(err),
      })
      finalText = 'An error occurred while processing your request.'
    }

    await this.chat.saveAssistantMessage(conversationId, finalText, toolCallRecords, 'openrouter')

    const hasDownloads = toolCallRecords.some(
      tc => (tc.tool === 'annotate_member' || tc.tool === 'annotate_raster_page') && !tc.error && tc.result !== null,
    )

    return { assistantMessage: finalText, hasDownloads }
  }

  async buildHistory(conversationId: string): Promise<LlmMessage[]> {
    const conv = await this.chat.getConversation(conversationId)
    return this.chat.buildHistory(conv.messages)
  }

  /**
   * If a reference example image exists at uploads/reference_example.png,
   * return a synthetic user/assistant exchange that shows the LLM what a
   * correctly annotated member looks like before any real conversation starts.
   */
  private loadReferenceExampleMessages(): LlmMessage[] {
    if (!existsSync(REFERENCE_IMAGE_PATH)) return []

    try {
      const b64 = readFileSync(REFERENCE_IMAGE_PATH).toString('base64')
      return [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Here is a reference example of annotation style. It shows a VERTICAL member (column/stud) annotated with a vertical green line and a rotated label. Note: this is just a style reference — direction is NOT always vertical. Horizontal members (beams, lintels) get a HORIZONTAL green line and a label placed above the beam. The label format is always "MARK - LENGTHunit" with no profile code.',
            },
            {
              type:      'image_url',
              image_url: { url: `data:image/png;base64,${b64}` },
            },
          ],
        },
        {
          role:    'assistant',
          content: 'Understood. The reference shows a vertical column annotated with a vertical green line and rotated label — but this is style reference only, not a direction rule. Horizontal beams get a horizontal green line with the label placed above. Vertical columns get a vertical green line with a rotated label beside it. Label format is always "MARK - LENGTHunit", no profile, length to 3 decimal places. The direction always follows the actual snapped member, not this example.',
        },
      ]
    } catch {
      return []
    }
  }

  private extractToolCalls(text: string): Array<{ tool: string; args: unknown }> {
    const calls: Array<{ tool: string; args: unknown }> = []
    const regex = /<tool_call>([\s\S]*?)<\/tool_call>/g
    let match: RegExpExecArray | null

    while ((match = regex.exec(text)) !== null) {
      try {
        const parsed = stripFencesAndParse(match[1]) as { tool: string; args: unknown }
        if (parsed && typeof parsed.tool === 'string') {
          calls.push(parsed)
        }
      } catch (err) {
        this.logger.warn({
          context:  'AgentService',
          message:  'Malformed JSON in tool_call — skipping',
          raw:      match[1].slice(0, 200),
          stack:    err instanceof Error ? err.stack : String(err),
        })
      }
    }

    return calls
  }

  private async executWithRetry(tool: string, args: unknown, pdfPath: string, regionBbox?: DrawingBbox) {
    try {
      return await this.tools.execute(tool, args, pdfPath, regionBbox)
    } catch (firstErr) {
      this.logger.warn({
        context: 'AgentService',
        message: 'Tool call failed on first attempt, retrying',
        tool,
        stack:   firstErr instanceof Error ? firstErr.stack : String(firstErr),
      })
      // Single retry
      return await this.tools.execute(tool, args, pdfPath, regionBbox)
    }
  }

  private buildObservation(tool: string, result: unknown, messages: LlmMessage[], regionBbox?: DrawingBbox): string {
    if (result && typeof result === 'object') {
      const r = result as Record<string, unknown>

      // Vision injection — for tools that return images, inject as a content block
      const imageField = r.png_b64 ?? r.cropped_png_b64
      if (typeof imageField === 'string') {
        messages.push({
          role: 'user',
          content: [
            { type: 'text',      text: `[Image from ${tool}:]` },
            { type: 'image_url', image_url: { url: `data:image/png;base64,${imageField}` } },
          ],
        })
      }

      // When a reference box is active, highlight which mark detection entry falls inside it
      // so the agent can quickly identify the target mark code.
      if ((tool === 'vision_scan_marks' || tool === 'find_members_by_pattern') && regionBbox && Array.isArray(r.marks)) {
        type Mark = { mark: string; cx: number; cy: number }
        const inside = (r.marks as Mark[]).filter(m =>
          m.cx >= regionBbox.x0 && m.cx <= regionBbox.x1 &&
          m.cy >= regionBbox.y0 && m.cy <= regionBbox.y1
        )
        if (inside.length > 0) {
          r._reference_mark = inside[0].mark
          r._hint = `The mark inside the user's reference box is "${inside[0].mark}". Annotate this instance first using the reference bbox_pts, then annotate all other instances of "${inside[0].mark}" on the full page.`
        }
      }
    }

    return safeObservation(result)
  }

}
