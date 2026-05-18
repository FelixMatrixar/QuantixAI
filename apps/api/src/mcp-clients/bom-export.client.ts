import { Injectable } from '@nestjs/common'
import { Logger } from '../logger/logger.service'
import type { BomItemData } from '../chat/chat.service'

@Injectable()
export class BomExportClient {
  private readonly baseUrl: string

  constructor(private readonly logger: Logger) {
    const url = process.env.PYTHON_BOM_EXPORT_URL
    if (!url) throw new Error('PYTHON_BOM_EXPORT_URL is required but not set')
    this.baseUrl = url
  }

  /**
   * POST /export-bom → returns raw .xlsx bytes.
   * Maps BomItemData to the flexible Python schema (all fields optional).
   */
  async exportBom(items: BomItemData[]): Promise<Buffer> {
    const payload = items.map(i => ({
      mark:           i.mark,
      label_text:     i.label_text,
      designation:    i.designation ?? null,
      length_m:       i.length_m ?? null,
      multiplier:     i.multiplier,
      total_length_m: i.total_length_m ?? null,
      mass_per_m:     i.mass_per_m ?? null,
      total_mass_kg:  null,
      notes:          '',
      page_num:       i.page_num ?? null,
    }))

    const res = await fetch(`${this.baseUrl}/export-bom`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ items: payload }),
    })

    if (!res.ok) {
      const text = await res.text().catch(() => '')
      this.logger.error({
        context:  'BomExportClient',
        message:  `BOM export failed ${res.status}`,
        body:     text,
      })
      throw new Error(`BOM export → ${res.status}: ${text}`)
    }

    const arrayBuffer = await res.arrayBuffer()
    return Buffer.from(arrayBuffer)
  }

  /** Generic JSON call — kept for other potential endpoints. */
  async call(endpoint: string, body: Record<string, unknown>): Promise<unknown> {
    const res = await fetch(`${this.baseUrl}${endpoint}`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      this.logger.error({
        context:  'BomExportClient',
        message:  `BOM export error ${res.status}`,
        endpoint,
        body:     text,
      })
      throw new Error(`BOM export ${endpoint} → ${res.status}: ${text}`)
    }
    return res.json()
  }
}
