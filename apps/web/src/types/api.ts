import type { DrawingBbox } from './drawing'

export interface Conversation {
  id:             string
  title:          string | null
  pdfType:        'vector' | 'raster'
  pdfPath:        string | null
  workingPdfPath: string | null
  filename:       string | null
  createdAt:      string
  updatedAt:      string
  messages?:      Message[]
}

export interface Message {
  id:             string
  conversationId: string
  role:           'USER' | 'ASSISTANT'
  content:        string
  toolCalls:      ToolCallRecord[] | null
  drawingBbox:    DrawingBbox | null
  createdAt:      string
}

export interface ToolCallRecord {
  tool:       string
  args:       Record<string, unknown>
  result:     Record<string, unknown> | null
  error?:     string
  durationMs: number
}

export interface LineSegment {
  id:     number
  x0:     number
  y0:     number
  x1:     number
  y1:     number
  mx:     number
  my:     number
  len:    number
  sw:     number
  style:  'S' | 'D'
  orient: 'H' | 'V' | 'D'
}

export interface OcrDetection {
  text:       string
  cx:         number
  cy:         number
  confidence: number
}
