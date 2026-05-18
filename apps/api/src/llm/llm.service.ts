import { Injectable } from '@nestjs/common'
import { ChatService } from '../chat/chat.service'
import { Logger } from '../logger/logger.service'
import type { LlmCaller, LlmMessage } from '../agent/agent.service'

@Injectable()
export class LlmService implements LlmCaller {
  private readonly apiKey: string
  private readonly model:  string

  constructor(
    private readonly chat:   ChatService,
    private readonly logger: Logger,
  ) {
    const apiKey = process.env.OPENROUTER_API_KEY
    const model  = process.env.OPENROUTER_MODEL
    if (!apiKey) throw new Error('OPENROUTER_API_KEY is required but not set')
    if (!model)  throw new Error('OPENROUTER_MODEL is required but not set')
    this.apiKey = apiKey
    this.model  = model
  }

  /** Exposed for tests to inspect the request body without making a real HTTP call. */
  buildRequest(messages: LlmMessage[]): Record<string, unknown> {
    return {
      model:    this.model,
      messages: messages.map(m => ({
        role:    m.role,
        content: m.content,
      })),
      stream: true,
    }
  }

  async call(
    messages: LlmMessage[],
    opts?: { onToken?: (t: string) => void; conversationId?: string },
  ): Promise<{ text: string }> {
    const startMs = Date.now()
    const body    = this.buildRequest(messages)
    let   success = false
    let   errorCode: string | undefined

    try {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method:  'POST',
        headers: {
          'Content-Type':  'application/json',
          'Authorization': `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        errorCode = String(res.status)
        this.logger.error({
          context:        'LlmService',
          message:        'OpenRouter returned error',
          status:         res.status,
          body:           data,
          conversationId: opts?.conversationId ?? null,
        })
        throw new Error(`OpenRouter error ${res.status}: ${JSON.stringify(data)}`)
      }

      const text = await this.readSseStream(res, opts?.onToken)
      success    = true
      return { text }
    } finally {
      const durationMs = Date.now() - startMs
      await this.chat.logLlmCall({
        conversationId: opts?.conversationId,
        model:          this.model,
        success,
        errorCode,
        durationMs,
      })
    }
  }

  private async readSseStream(res: Response, onToken?: (t: string) => void): Promise<string> {
    if (!res.body) throw new Error('No response body from OpenRouter')

    const reader  = res.body.getReader()
    const decoder = new TextDecoder()
    let   buffer  = ''
    let   full    = ''

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''

      for (const line of lines) {
        const trimmed = line.trim()
        if (!trimmed.startsWith('data:')) continue

        const payload = trimmed.slice(5).trim()
        if (payload === '[DONE]') return full

        try {
          const chunk   = JSON.parse(payload)
          const content = chunk?.choices?.[0]?.delta?.content
          if (typeof content === 'string') {
            full += content
            onToken?.(content)
          }
        } catch {
          // malformed SSE line — skip
        }
      }
    }

    return full
  }
}
