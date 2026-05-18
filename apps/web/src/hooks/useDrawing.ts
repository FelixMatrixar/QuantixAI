import { useState, useCallback, useRef, useEffect } from 'react'
import type { DrawingBbox } from '../types/drawing'

export type DrawingMode = 'none' | 'rect' | 'point' | 'freehand'

export interface PdfViewport {
  scale: number
}

interface UseDrawingResult {
  mode:    DrawingMode
  bbox:    DrawingBbox | null
  setMode: (m: DrawingMode) => void
  clear:   () => void
  /** Attach this ref to the overlay <canvas> element. */
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  /** Call after PDF.js renders so the hook knows the current page. */
  setPage: (page: number) => void
}

function pxToPt(px: number, scale: number): number {
  return px / scale
}

export function useDrawing(viewport: PdfViewport | null): UseDrawingResult {
  const [mode,    setModeState] = useState<DrawingMode>('none')
  const [bbox,    setBbox]      = useState<DrawingBbox | null>(null)
  const [page,    setPage]      = useState(0)
  const canvasRef               = useRef<HTMLCanvasElement | null>(null)

  // Internal drawing state
  const drawing = useRef(false)
  const start   = useRef({ x: 0, y: 0 })
  const points  = useRef<Array<{ x: number; y: number }>>([])

  const scale = viewport?.scale ?? 1

  const clear = useCallback(() => {
    setBbox(null)
    const canvas = canvasRef.current
    if (canvas) canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
  }, [])

  const setMode = useCallback((m: DrawingMode) => {
    setModeState(prev => {
      if (prev !== m) setBbox(null)   // only clear when mode actually changes
      return m
    })
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || mode === 'none') return

    const ctx = canvas.getContext('2d')!

    function getPos(e: MouseEvent) {
      const rect = canvas!.getBoundingClientRect()
      return { x: e.clientX - rect.left, y: e.clientY - rect.top }
    }

    function drawRect(x0: number, y0: number, x1: number, y1: number) {
      ctx.clearRect(0, 0, canvas!.width, canvas!.height)
      ctx.save()
      ctx.strokeStyle = '#3b82f6'
      ctx.lineWidth   = 2
      ctx.setLineDash([6, 3])
      ctx.fillStyle   = 'rgba(59,130,246,0.08)'
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0)
      ctx.strokeRect(x0, y0, x1 - x0, y1 - y0)
      ctx.restore()
    }

    function onMouseDown(e: MouseEvent) {
      const pos = getPos(e)
      drawing.current = true
      start.current   = pos
      points.current  = [pos]
    }

    function onMouseMove(e: MouseEvent) {
      if (!drawing.current) return
      const pos = getPos(e)
      points.current.push(pos)

      if (mode === 'rect') {
        drawRect(start.current.x, start.current.y, pos.x, pos.y)
      } else if (mode === 'freehand') {
        ctx.clearRect(0, 0, canvas!.width, canvas!.height)
        ctx.save()
        ctx.strokeStyle = '#3b82f6'
        ctx.lineWidth   = 2
        ctx.setLineDash([])
        ctx.beginPath()
        points.current.forEach((p, i) =>
          i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y),
        )
        ctx.stroke()
        ctx.restore()
      }
    }

    function onMouseUp(e: MouseEvent) {
      if (!drawing.current) return
      drawing.current = false
      const pos = getPos(e)

      if (mode === 'rect') {
        const x0 = Math.min(start.current.x, pos.x)
        const y0 = Math.min(start.current.y, pos.y)
        const x1 = Math.max(start.current.x, pos.x)
        const y1 = Math.max(start.current.y, pos.y)
        setBbox({ x0: pxToPt(x0, scale), y0: pxToPt(y0, scale), x1: pxToPt(x1, scale), y1: pxToPt(y1, scale), page })
      } else if (mode === 'freehand') {
        const xs = points.current.map(p => p.x)
        const ys = points.current.map(p => p.y)
        setBbox({
          x0: pxToPt(Math.min(...xs), scale),
          y0: pxToPt(Math.min(...ys), scale),
          x1: pxToPt(Math.max(...xs), scale),
          y1: pxToPt(Math.max(...ys), scale),
          page,
        })
      }
    }

    function onClick(e: MouseEvent) {
      if (mode !== 'point') return
      const pos   = getPos(e)
      const HALF  = 12 // 12pt radius around click
      setBbox({
        x0: pxToPt(pos.x - HALF, scale),
        y0: pxToPt(pos.y - HALF, scale),
        x1: pxToPt(pos.x + HALF, scale),
        y1: pxToPt(pos.y + HALF, scale),
        page,
      })
      ctx.clearRect(0, 0, canvas!.width, canvas!.height)
      ctx.save()
      ctx.strokeStyle = '#3b82f6'
      ctx.lineWidth   = 2
      ctx.setLineDash([])
      ctx.beginPath()
      ctx.arc(pos.x, pos.y, HALF, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }

    canvas.style.cursor = (mode as string) === 'none' ? 'default' : 'crosshair'
    canvas.addEventListener('mousedown', onMouseDown)
    canvas.addEventListener('mousemove', onMouseMove)
    canvas.addEventListener('mouseup',   onMouseUp)
    canvas.addEventListener('click',     onClick)

    return () => {
      canvas.removeEventListener('mousedown', onMouseDown)
      canvas.removeEventListener('mousemove', onMouseMove)
      canvas.removeEventListener('mouseup',   onMouseUp)
      canvas.removeEventListener('click',     onClick)
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
  }, [mode, scale, page])

  return { mode, bbox, setMode, clear, canvasRef, setPage }
}
