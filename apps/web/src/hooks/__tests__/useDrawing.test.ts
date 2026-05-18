import { renderHook, act } from '@testing-library/react'
import { useDrawing } from '../useDrawing'

// ---- helpers ----------------------------------------------------------------

function makeCanvas(): HTMLCanvasElement {
  const canvas         = document.createElement('canvas')
  canvas.width         = 800
  canvas.height        = 600
  canvas.getBoundingClientRect = () => ({
    left: 0, top: 0, right: 800, bottom: 600,
    width: 800, height: 600, x: 0, y: 0,
    toJSON: () => ({}),
  })
  return canvas
}

function mockViewport(scale: number) {
  return { scale }
}

function fire(canvas: HTMLCanvasElement, type: string, x: number, y: number) {
  canvas.dispatchEvent(
    new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }),
  )
}

function simulateRect(
  canvas: HTMLCanvasElement,
  r: { x1: number; y1: number; x2: number; y2: number },
) {
  fire(canvas, 'mousedown', r.x1, r.y1)
  fire(canvas, 'mousemove', r.x2, r.y2)
  fire(canvas, 'mouseup',   r.x2, r.y2)
}

function simulateClick(canvas: HTMLCanvasElement, pos: { x: number; y: number }) {
  fire(canvas, 'mousedown', pos.x, pos.y)
  fire(canvas, 'mouseup',   pos.x, pos.y)
  fire(canvas, 'click',     pos.x, pos.y)
}

function simulateFreehand(
  canvas: HTMLCanvasElement,
  pts: Array<{ x: number; y: number }>,
) {
  fire(canvas, 'mousedown', pts[0].x, pts[0].y)
  for (const p of pts.slice(1)) fire(canvas, 'mousemove', p.x, p.y)
  fire(canvas, 'mouseup', pts[pts.length - 1].x, pts[pts.length - 1].y)
}

// ---- tests ------------------------------------------------------------------

test('rect mode converts pixel coords to PDF points using viewport transform', () => {
  const canvas = makeCanvas()
  const vp     = mockViewport(2) // 1 PDF pt = 2 canvas px

  const { result } = renderHook(() => useDrawing(vp))

  // Attach canvas to the hook's ref
  ;(result.current.canvasRef as React.MutableRefObject<HTMLCanvasElement>).current = canvas

  act(() => result.current.setMode('rect'))
  act(() => simulateRect(canvas, { x1: 144, y1: 144, x2: 288, y2: 288 }))

  // 144 px / scale 2 = 72 pt
  expect(result.current.bbox).toEqual({ x0: 72, y0: 72, x1: 144, y1: 144, page: 0 })
})

test('clear resets bbox to null', () => {
  const canvas = makeCanvas()
  const { result } = renderHook(() => useDrawing(mockViewport(1)))
  ;(result.current.canvasRef as React.MutableRefObject<HTMLCanvasElement>).current = canvas

  act(() => result.current.setMode('rect'))
  act(() => simulateRect(canvas, { x1: 50, y1: 50, x2: 200, y2: 200 }))
  expect(result.current.bbox).not.toBeNull()

  act(() => result.current.clear())
  expect(result.current.bbox).toBeNull()
})

test('point mode creates small bbox centred on click', () => {
  const canvas = makeCanvas()
  const { result } = renderHook(() => useDrawing(mockViewport(1)))
  ;(result.current.canvasRef as React.MutableRefObject<HTMLCanvasElement>).current = canvas

  act(() => result.current.setMode('point'))
  act(() => simulateClick(canvas, { x: 200, y: 200 }))

  const bbox = result.current.bbox!
  expect(bbox).not.toBeNull()
  expect(bbox.x1 - bbox.x0).toBeLessThan(30)
  expect(bbox.y1 - bbox.y0).toBeLessThan(30)
})

test('freehand bbox encompasses all drawn points', () => {
  const canvas = makeCanvas()
  const { result } = renderHook(() => useDrawing(mockViewport(1)))
  ;(result.current.canvasRef as React.MutableRefObject<HTMLCanvasElement>).current = canvas

  act(() => result.current.setMode('freehand'))
  act(() => simulateFreehand(canvas, [{ x: 50, y: 50 }, { x: 300, y: 100 }, { x: 100, y: 250 }]))

  expect(result.current.bbox!.x0).toBeLessThanOrEqual(50)
  expect(result.current.bbox!.x1).toBeGreaterThanOrEqual(300)
})

test('switching mode clears previous bbox', () => {
  const canvas = makeCanvas()
  const { result } = renderHook(() => useDrawing(mockViewport(1)))
  ;(result.current.canvasRef as React.MutableRefObject<HTMLCanvasElement>).current = canvas

  act(() => result.current.setMode('rect'))
  act(() => simulateRect(canvas, { x1: 50, y1: 50, x2: 200, y2: 200 }))
  expect(result.current.bbox).not.toBeNull()

  act(() => result.current.setMode('point'))
  expect(result.current.bbox).toBeNull()
})
