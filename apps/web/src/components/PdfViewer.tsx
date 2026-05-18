import { useEffect, useRef, useState, useCallback } from 'react'
import type { DrawingMode } from '../hooks/useDrawing'
import type { DrawingBbox } from '../types/drawing'
import type { LineSegment, OcrDetection } from '../types/api'
import { useDrawing } from '../hooks/useDrawing'
import { usePdfDocument } from '../hooks/usePdfDocument'

// PDF.js worker must be configured at the app level before using this component.
// In main.tsx: import { GlobalWorkerOptions } from 'pdfjs-dist'; GlobalWorkerOptions.workerSrc = ...

interface Props {
  pdfUrl:          string | null
  onBboxChange:    (bbox: DrawingBbox | null) => void
  onPageCount:     (n: number) => void
  onAnnotatePage:  (pageNum: number) => void
  onPageChange?:   (page: number) => void
  jumpToPage?:     number
  onFetchLines?:   () => Promise<LineSegment[]>
  onFetchOcr?:     () => Promise<OcrDetection[]>
}

export function PdfViewer({ pdfUrl, onBboxChange, onPageCount, onAnnotatePage, onPageChange, jumpToPage, onFetchLines, onFetchOcr }: Props) {
  const pdfCanvasRef  = useRef<HTMLCanvasElement>(null)
  const linesCanvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef  = useRef<HTMLDivElement>(null)

  const [pageNum,        setPageNum]        = useState(1)
  const [zoom,           setZoom]           = useState(1.5)
  const [drawMode,       setDrawMode]       = useState<DrawingMode>('none')
  const [rotationOffset, setRotationOffset] = useState(0)
  const [showLines,      setShowLines]      = useState(false)
  const [lineSegments,   setLineSegments]   = useState<LineSegment[] | null>(null)
  const [linesFetching,  setLinesFetching]  = useState(false)
  const [showOcr,        setShowOcr]        = useState(false)
  const [ocrDetections,  setOcrDetections]  = useState<OcrDetection[] | null>(null)
  const [ocrFetching,    setOcrFetching]    = useState(false)

  // Load PDF document with error handling
  const { pdfDoc, numPages, error } = usePdfDocument(pdfUrl, onPageCount)

  // Initialize drawing with computed viewport
  const drawing = useDrawing({ scale: zoom })

  // Reset to page 1 when PDF changes
  useEffect(() => {
    if (pdfDoc) {
      setPageNum(1)
    }
  }, [pdfDoc])

  // Jump to requested page when parent changes jumpToPage
  useEffect(() => {
    if (jumpToPage != null && jumpToPage >= 1 && jumpToPage !== pageNum) {
      setPageNum(jumpToPage)
    }
  }, [jumpToPage])

  // Report current page to parent
  useEffect(() => { onPageChange?.(pageNum) }, [pageNum, onPageChange])

  // Reset overlays when page or PDF changes
  useEffect(() => {
    setLineSegments(null); setShowLines(false)
    setOcrDetections(null); setShowOcr(false)
  }, [pageNum, pdfDoc])

  async function handleToggleLines() {
    if (!showLines && lineSegments === null && onFetchLines) {
      setLinesFetching(true)
      try {
        const segs = await onFetchLines()
        setLineSegments(segs)
      } finally {
        setLinesFetching(false)
      }
    }
    setShowLines(s => !s)
  }

  async function handleToggleOcr() {
    if (!showOcr && ocrDetections === null && onFetchOcr) {
      setOcrFetching(true)
      try {
        const dets = await onFetchOcr()
        setOcrDetections(dets)
      } finally {
        setOcrFetching(false)
      }
    }
    setShowOcr(s => !s)
  }

  // Destructure stable function refs so effects don't re-run on every drawing object recreation
  const { setPage: drawingSetPage, setMode: drawingSetMode, bbox: drawingBbox } = drawing

  // Sync page number into drawing hook
  useEffect(() => { drawingSetPage(pageNum - 1) }, [pageNum, drawingSetPage])
  // Sync toolbar mode into drawing hook (only fires when drawMode changes)
  useEffect(() => { drawingSetMode(drawMode) }, [drawMode, drawingSetMode])
  // Report bbox to parent only when it actually changes
  useEffect(() => { onBboxChange(drawingBbox) }, [drawingBbox, onBboxChange])

  // Render current page
  const renderPage = useCallback(async () => {
    if (!pdfDoc || !pdfCanvasRef.current) return

    const page     = await pdfDoc.getPage(pageNum)
    const vp       = page.getViewport({ scale: zoom, rotation: (page.rotate + rotationOffset) % 360 })
    const canvas   = pdfCanvasRef.current
    const ctx      = canvas.getContext('2d')!

    canvas.width   = vp.width
    canvas.height  = vp.height

    // Sync overlay canvas size
    const overlay  = drawing.canvasRef.current
    if (overlay) { overlay.width = vp.width; overlay.height = vp.height }

    // Sync lines canvas size
    const linesCanvas = linesCanvasRef.current
    if (linesCanvas) { linesCanvas.width = vp.width; linesCanvas.height = vp.height }

    await page.render({ canvasContext: ctx, viewport: vp }).promise

    // Draw line detection and OCR overlays
    if (linesCanvas) {
      const lctx = linesCanvas.getContext('2d')!
      lctx.clearRect(0, 0, linesCanvas.width, linesCanvas.height)
      if (showLines && lineSegments) {
        lctx.globalAlpha = 0.5
        lctx.lineWidth   = 1.5
        for (const seg of lineSegments) {
          lctx.strokeStyle = seg.orient === 'H' ? '#00aaff'
                           : seg.orient === 'V' ? '#22cc66'
                           : '#ffaa00'
          lctx.beginPath()
          lctx.moveTo(seg.x0 * zoom, seg.y0 * zoom)
          lctx.lineTo(seg.x1 * zoom, seg.y1 * zoom)
          lctx.stroke()
        }
      }
      if (showOcr && ocrDetections) {
        lctx.globalAlpha = 1
        lctx.font        = '11px monospace'
        for (const det of ocrDetections) {
          const px = det.cx * zoom
          const py = det.cy * zoom
          lctx.fillStyle = '#ff4400'
          lctx.beginPath()
          lctx.arc(px, py, 5, 0, Math.PI * 2)
          lctx.fill()
          lctx.fillStyle = '#cc2200'
          lctx.fillText(`${det.text} ${Math.round(det.confidence * 100)}%`, px + 8, py + 4)
        }
      }
    }
  }, [pdfDoc, pageNum, zoom, rotationOffset, drawing, showLines, lineSegments, showOcr, ocrDetections])

  useEffect(() => { renderPage() }, [renderPage])

  return (
    <div className="pdf-viewer" ref={containerRef}>
      {error && (
        <div style={{ padding: '1rem', backgroundColor: '#fee', color: '#c00', borderRadius: '4px', margin: '1rem' }}>
          {error}
        </div>
      )}
      <div className="pdf-toolbar">
        <button onClick={() => setPageNum(p => Math.max(1, p - 1))} disabled={pageNum <= 1}>‹</button>
        <span>{pageNum} / {numPages}</span>
        <button onClick={() => setPageNum(p => Math.min(numPages, p + 1))} disabled={pageNum >= numPages}>›</button>
        <span className="toolbar-sep" />
        <button onClick={() => setZoom(z => Math.max(0.5, z - 0.25))}>−</button>
        <span>{Math.round(zoom * 100)}%</span>
        <button onClick={() => setZoom(z => Math.min(4, z + 0.25))}>+</button>
        <span className="toolbar-sep" />
        <button
          title="Rotate view 90° clockwise"
          onClick={() => setRotationOffset(r => (r + 90) % 360)}
        >↻</button>
        {onFetchLines && (
          <button
            className={showLines ? 'toolbar-btn--active' : ''}
            title="Toggle detected line segments overlay"
            onClick={handleToggleLines}
            disabled={linesFetching}
          >
            {linesFetching ? 'Loading…' : 'Lines'}
          </button>
        )}
        {onFetchOcr && (
          <button
            className={showOcr ? 'toolbar-btn--active' : ''}
            title="Toggle PaddleOCR text detections overlay"
            onClick={handleToggleOcr}
            disabled={ocrFetching}
          >
            {ocrFetching ? 'Loading…' : 'OCR'}
          </button>
        )}
        {numPages > 0 && (
          <button onClick={() => onAnnotatePage(pageNum)}>
            Annotate page {pageNum} ↗
          </button>
        )}
      </div>

      {showOcr && ocrDetections && (
        <div className="ocr-debug-panel">
          <div className="ocr-debug-header">PaddleOCR — {ocrDetections.length} detections on page {pageNum}</div>
          <div className="ocr-debug-list">
            {ocrDetections.map((det, i) => (
              <div key={i} className="ocr-debug-item">
                <span className="ocr-text">{det.text}</span>
                <span className="ocr-coords">cx:{Math.round(det.cx)} cy:{Math.round(det.cy)}</span>
                <span className="ocr-conf">{Math.round(det.confidence * 100)}%</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="pdf-canvas-wrap">
        <div style={{ position: 'relative', display: 'inline-block' }}>
          <canvas ref={pdfCanvasRef} />
          {/* Line detection overlay — 50% opacity, pointer-events off */}
          <canvas
            ref={linesCanvasRef}
            style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none' }}
          />
          {/* Drawing / bbox overlay — on top */}
          <canvas
            ref={drawing.canvasRef as React.RefObject<HTMLCanvasElement>}
            style={{ position: 'absolute', top: 0, left: 0, pointerEvents: drawMode === 'none' ? 'none' : 'auto' }}
          />
        </div>
      </div>
    </div>
  )
}
