import type { Conversation, LineSegment, OcrDetection } from '../types/api'
import type { DrawingBbox } from '../types/drawing'

const API  = import.meta.env.VITE_API_URL ?? ''
const BASE = `${API}/chat/conversations`

let _token: string | null = null
export function setAuthToken(t: string | null) { _token = t }

function authHeaders(): Record<string, string> {
  return _token ? { Authorization: `Bearer ${_token}` } : {}
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...(init?.headers as Record<string, string> | undefined),
    },
  })
  if (!res.ok) {
    const body = await res.json().catch(() => ({ message: res.statusText }))
    const err  = new Error(body.message ?? res.statusText) as Error & { status: number }
    err.status = res.status
    throw err
  }
  if (res.status === 204) return undefined as T
  return res.json()
}

export const api = {
  listConversations: (): Promise<Conversation[]> =>
    req(BASE),

  createConversation: (pdfType: 'vector' | 'raster' = 'vector'): Promise<Conversation> =>
    req(BASE, { method: 'POST', body: JSON.stringify({ pdf_type: pdfType }) }),

  getConversation: (id: string): Promise<Conversation> =>
    req(`${BASE}/${id}`),

  deleteConversation: (id: string): Promise<void> =>
    req(`${BASE}/${id}`, { method: 'DELETE' }),

  sendMessage: (id: string, content: string, drawingBbox?: DrawingBbox): Promise<void> =>
    req(`${BASE}/${id}/messages`, {
      method: 'POST',
      body:   JSON.stringify({ content, drawingBbox }),
    }),

  uploadPdf: async (id: string, file: File): Promise<void> => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch(`${BASE}/${id}/upload`, {
      method:  'POST',
      body:    form,
      headers: authHeaders(),
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({ message: res.statusText }))
      const err  = new Error(body.message ?? res.statusText) as Error & { status: number }
      err.status = res.status
      throw err
    }
  },

  getPdfUrl:  (id: string) => `${BASE}/${id}/pdf`,
  getBomUrl:  (id: string) => `${BASE}/${id}/bom`,
  getPageUrl: (id: string, page: number) => `${BASE}/${id}/pdf/page/${page}`,

  getLines: (id: string, pageNum: number): Promise<{ lines: LineSegment[]; count: number }> =>
    req(`${BASE}/${id}/lines?page=${pageNum}`),

  getRasterOcr: (id: string, pageNum: number): Promise<{ detections: OcrDetection[]; count: number }> =>
    req(`${BASE}/${id}/raster-ocr?page=${pageNum}`),

  uploadReferenceExample: async (file: File): Promise<void> => {
    const form = new FormData()
    form.append('file', file)
    const res = await fetch(`${API}/chat/reference-example`, {
      method:  'POST',
      body:    form,
      headers: authHeaders(),
    })
    if (!res.ok) {
      const body = await res.json().catch(() => ({ message: res.statusText }))
      throw new Error(body.message ?? res.statusText)
    }
  },
}
