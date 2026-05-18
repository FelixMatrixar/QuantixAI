import { Injectable } from '@nestjs/common'
import { Logger } from '../logger/logger.service'

@Injectable()
export class PdfEngineClient {
  private readonly baseUrl: string

  constructor(private readonly logger: Logger) {
    const url = process.env.PYTHON_PDF_ENGINE_URL
    if (!url) throw new Error('PYTHON_PDF_ENGINE_URL is required but not set')
    this.baseUrl = url
  }

  async call(endpoint: string, body: Record<string, unknown>): Promise<unknown> {
    const res = await fetch(`${this.baseUrl}${endpoint}`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      this.logger.error({
        context:  'PdfEngineClient',
        message:  `PDF engine error ${res.status}`,
        endpoint,
        body:     text,
      })
      throw new Error(`PDF engine ${endpoint} → ${res.status}: ${text}`)
    }
    return res.json()
  }
}
