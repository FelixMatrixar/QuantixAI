import { Injectable } from '@nestjs/common'
import { PdfEngineClient } from '../mcp-clients/pdf-engine.client'
import { SteelDbClient }   from '../mcp-clients/steel-db.client'
import { BomExportClient }  from '../mcp-clients/bom-export.client'
import type { ToolExecutor } from './agent.service'
import type { DrawingBbox } from '../types/drawing'

const DETECT_SCALES_PROMPT = `You are analyzing a structural engineering drawing.
Find ALL scale indicators on this page.

A scale indicator can be:
1. A text notation like "1:100", "SCALE 1:50", "1/4\\"=1'-0\\"", "NTS", "NOT TO SCALE"
2. A graphical scale bar (a ruled line with tick marks and measurements)

For each scale indicator found, return a JSON object:
- "scale_text": the raw text as printed, or "SCALE BAR" for graphical bars
- "scale_ratio": the decimal ratio (1:100 → 0.01, 1/4\\"=1'-0\\" → 0.020833). null for NTS.
- "method": "text" or "scalebar"
- "bbox": [ymin, xmin, ymax, xmax] as integers 0-1000 relative to the image dimensions
  For a scale that applies to the full page, use [0, 0, 1000, 1000].
  For a scale that applies to a specific region (e.g. an enlarged detail box), use that region's bbox.

Return ONLY a valid JSON array, no markdown, no explanation.
If none found: []`

const VISION_SCAN_PROMPT = `You are analyzing a structural engineering drawing.
Find ALL structural member mark codes that are ACTUALLY PRINTED in this image.

Mark codes:
- Are labels placed next to structural member lines (beams, columns, bracings, trusses, slabs)
- Start with one or more letters and may include digits and hyphens (2–10 characters total)
- Are NOT: plain dimension numbers, grid axis labels (single letters A, B, C alone), scale notation, title block company/project text, or section/detail callouts

IMPORTANT: Report ONLY marks you can visually confirm in this image. Do NOT invent or guess codes.

For each mark found, return a JSON object:
- "mark": the exact text as printed (preserve case and hyphens exactly)
- "bbox": [ymin, xmin, ymax, xmax] as integers 0-1000 relative to the image dimensions

Return ONLY a valid JSON array, no markdown, no explanation.
If none found: []`

/** Maps agent tool names to HTTP endpoints on the Python microservices. */
const PDF_ENGINE_ROUTES: Record<string, string> = {
  get_page_count:        '/page-count',
  rasterize_page:        '/rasterize',
  get_drawing_scale:     '/scale',
  snap_vector_in_bbox:   '/snap-vector',
  annotate_member:       '/annotate',
  save_page_checkpoint:  '/checkpoint',
  read_page_text:        '/read-page-text',
  find_text:             '/find-text',
  inspect_region:        '/inspect-region',
  clear_page_annotations:   '/clear-page',
  pts_to_realworld:         '/pts-to-realworld',
  init_working_copy:        '/init-working-copy',
  get_all_lines:            '/get-all-lines',
  extract_table:            '/extract-table',
  find_members_by_pattern:  '/find-members-by-pattern',
  annotate_raster_page:     '/annotate-raster-page',
  get_raster_ocr:           '/raster-ocr',
}

const STEEL_DB_ROUTES: Record<string, string> = {
  find_profile:  '/find-profile',
  list_profiles: '/list-profiles',
  lookup_mark:   '/lookup-mark',
}

const BOM_EXPORT_ROUTES: Record<string, string> = {
  export_bom: '/export',
}

// Tools whose results never change for a given (pdfPath, args) — cache forever
const CACHE_FOREVER = new Set(['read_page_text', 'get_drawing_scale', 'get_page_count', 'find_text', 'vision_scan_marks', 'detect_scales_on_page', 'get_all_lines', 'find_members_by_pattern', 'extract_table', 'get_raster_ocr'])
// Tools whose results change after a write — cache until the PDF is modified
const CACHE_UNTIL_WRITE = new Set(['rasterize_page', 'inspect_region'])
// Tools that modify the PDF — invalidate CACHE_UNTIL_WRITE entries on call
const WRITE_TOOLS = new Set(['annotate_member', 'clear_page_annotations', 'annotate_raster_page'])

@Injectable()
export class ToolExecutorService implements ToolExecutor {
  private readonly cache = new Map<string, unknown>()

  constructor(
    private readonly pdfEngine: PdfEngineClient,
    private readonly steelDb:   SteelDbClient,
    private readonly bomExport: BomExportClient,
  ) {}

  async execute(tool: string, args: unknown, pdfPath: string, _regionBbox?: DrawingBbox): Promise<{ result: unknown; durationMs: number }> {
    const start = Date.now()

    const normalized = this.normalizeArgs(tool, args as Record<string, unknown>)
    const body = { ...normalized, pdf_path: pdfPath }

    // Return cached result for read-only tools — avoids redundant Python calls
    const cacheable = CACHE_FOREVER.has(tool) || CACHE_UNTIL_WRITE.has(tool)
    if (cacheable) {
      const key = this.cacheKey(tool, body)
      if (this.cache.has(key)) {
        return { result: this.cache.get(key), durationMs: 0 }
      }
    }

    // Invalidate rasterize/inspect cache when the PDF is modified
    if (WRITE_TOOLS.has(tool)) {
      for (const key of this.cache.keys()) {
        if (key.includes(pdfPath) && (key.startsWith('rasterize_page:') || key.startsWith('inspect_region:'))) {
          this.cache.delete(key)
        }
      }
    }

    let result: unknown

    if (tool === 'vision_scan_marks') {
      result = await this.visionScanMarks(normalized.page_num as number, pdfPath)
    } else if (tool === 'detect_scales_on_page') {
      result = await this.detectScalesOnPage(normalized.page_num as number, pdfPath)
    } else if (tool in PDF_ENGINE_ROUTES) {
      result = await this.pdfEngine.call(PDF_ENGINE_ROUTES[tool], body)
    } else if (tool in STEEL_DB_ROUTES) {
      result = await this.steelDb.call(STEEL_DB_ROUTES[tool], normalized)
    } else if (tool in BOM_EXPORT_ROUTES) {
      result = await this.bomExport.call(BOM_EXPORT_ROUTES[tool], body)
    } else {
      throw new Error(`Unknown tool: ${tool}`)
    }

    if (cacheable) {
      this.cache.set(this.cacheKey(tool, body), result)
    }

    return { result, durationMs: Date.now() - start }
  }

  private cacheKey(tool: string, body: Record<string, unknown>): string {
    return `${tool}:${JSON.stringify(body, Object.keys(body).sort())}`
  }

  private async visionScanMarks(pageNum: number, pdfPath: string): Promise<unknown> {
    const raster = await this.pdfEngine.call('/rasterize', { pdf_path: pdfPath, page_num: pageNum, dpi: 150 }) as Record<string, unknown>
    const { png_b64, page_width: pw, page_height: ph } = raster as { png_b64: string; page_width: number; page_height: number }

    const apiKey = process.env.OPENROUTER_API_KEY
    const model  = process.env.VISION_MODEL ?? process.env.OPENROUTER_MODEL ?? 'google/gemini-2.0-flash'

    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body:    JSON.stringify({
        model,
        stream: false,
        messages: [{
          role:    'user',
          content: [
            { type: 'image_url', image_url: { url: `data:image/png;base64,${png_b64}` } },
            { type: 'text',      text: VISION_SCAN_PROMPT },
          ],
        }],
        temperature: 0,
      }),
    })

    if (!res.ok) {
      const err = await res.text().catch(() => '')
      throw new Error(`vision_scan_marks OpenRouter error ${res.status}: ${err}`)
    }

    const data = await res.json() as { choices: Array<{ message: { content: string } }> }
    let raw = data.choices[0].message.content.trim()
    raw = raw.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim()

    let marksRaw: Array<{ mark: string; bbox: number[] }> = []
    try { marksRaw = JSON.parse(raw) } catch { marksRaw = [] }

    const marks = marksRaw.map(item => {
      const [ymin, xmin, ymax, xmax] = item.bbox
      const x0 = Math.round(((xmin / 1000) * pw) * 10) / 10
      const y0 = Math.round(((ymin / 1000) * ph) * 10) / 10
      const x1 = Math.round(((xmax / 1000) * pw) * 10) / 10
      const y1 = Math.round(((ymax / 1000) * ph) * 10) / 10
      return { mark: item.mark, x0, y0, x1, y1, cx: Math.round((x0 + x1) / 2 * 10) / 10, cy: Math.round((y0 + y1) / 2 * 10) / 10 }
    })

    return { marks }
  }

  private async detectScalesOnPage(pageNum: number, pdfPath: string): Promise<unknown> {
    const raster = await this.pdfEngine.call('/rasterize', { pdf_path: pdfPath, page_num: pageNum, dpi: 150 }) as Record<string, unknown>
    const { png_b64, page_width: pw, page_height: ph } = raster as { png_b64: string; page_width: number; page_height: number }

    const apiKey = process.env.OPENROUTER_API_KEY
    const model  = process.env.VISION_MODEL ?? process.env.OPENROUTER_MODEL ?? 'google/gemini-2.0-flash'

    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body:    JSON.stringify({
        model,
        stream: false,
        messages: [{
          role:    'user',
          content: [
            { type: 'image_url', image_url: { url: `data:image/png;base64,${png_b64}` } },
            { type: 'text',      text: DETECT_SCALES_PROMPT },
          ],
        }],
        temperature: 0,
      }),
    })

    if (!res.ok) {
      const err = await res.text().catch(() => '')
      throw new Error(`detect_scales_on_page OpenRouter error ${res.status}: ${err}`)
    }

    const data = await res.json() as { choices: Array<{ message: { content: string } }> }
    let raw = data.choices[0].message.content.trim()
    raw = raw.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim()

    type RawScale = { scale_text: string; scale_ratio: number | null; method: string; bbox: number[] }
    let rawScales: RawScale[] = []
    try { rawScales = JSON.parse(raw) } catch { rawScales = [] }

    return rawScales.map(item => {
      const [ymin, xmin, ymax, xmax] = item.bbox
      const x0 = Math.round(((xmin / 1000) * (pw as number)) * 10) / 10
      const y0 = Math.round(((ymin / 1000) * (ph as number)) * 10) / 10
      const x1 = Math.round(((xmax / 1000) * (pw as number)) * 10) / 10
      const y1 = Math.round(((ymax / 1000) * (ph as number)) * 10) / 10
      return { bbox: [x0, y0, x1, y1], scale_ratio: item.scale_ratio, scale_text: item.scale_text, method: item.method }
    })
  }

  private normalizeArgs(tool: string, args: Record<string, unknown>): Record<string, unknown> {
    const out = { ...args }

    // Fallback: rename page_number → page_num if LLM drifts from the schema
    if ('page_number' in out && !('page_num' in out)) {
      out.page_num = out.page_number
      delete out.page_number
    }

    // Guard: page_num must be 0-indexed. LLMs occasionally send 1 for the first page.
    // A page_num of 0 is always safe; anything >=0 passes through unchanged.
    // We can't auto-correct arbitrary values (1 could be legitimately the second page),
    // but we ensure it's a non-negative integer so Python doesn't blow up.
    if ('page_num' in out) {
      const p = Number(out.page_num)
      out.page_num = Number.isFinite(p) && p >= 0 ? Math.floor(p) : 0
    }

    // snap_vector_in_bbox: LLM may send flat {x0,y0,x1,y1} instead of bbox_pts array
    if (tool === 'snap_vector_in_bbox' && !('bbox_pts' in out) && 'x0' in out) {
      out.bbox_pts = [out.x0, out.y0, out.x1, out.y1]
      delete out.x0; delete out.y0; delete out.x1; delete out.y1
    }

    // inspect_region: same bbox_pts fallback
    if (tool === 'inspect_region' && !('bbox_pts' in out) && 'x0' in out) {
      out.bbox_pts = [out.x0, out.y0, out.x1, out.y1]
      delete out.x0; delete out.y0; delete out.x1; delete out.y1
    }

    // annotate_member: build or normalise label_text to "MARK - LENGTHunit" (no profile)
    if (tool === 'annotate_member') {
      if (!('label_text' in out)) {
        // LLM sent structured fields — build label from scratch
        const mark   = String(out.mark_code ?? out.mark ?? '')
        const rawLen = out.length_m ?? out.length
        const lenStr = rawLen != null ? ` - ${Number(rawLen).toFixed(3)}m` : ''
        out.label_text = mark + lenStr
        delete out.mark_code; delete out.mark; delete out.profile
        delete out.length_m;  delete out.length;  delete out.notes
      } else {
        // LLM provided label_text — strip profile if it's the 3-part "MARK - PROFILE - LENGTH" format
        const parts = String(out.label_text).split(' - ')
        if (parts.length === 3) {
          out.label_text = `${parts[0]} - ${parts[2]}`
        }
      }
    }

    return out
  }
}
