import { useEffect, useRef, useState } from 'react'

interface Props {
  x0:        number
  y0:        number
  x1:        number
  y1:        number
  labelText: string
  pageNum:   number
  status:    'animating' | 'done' | 'skipped'
}

function parseLabel(labelText: string): { mark: string; length: number | null; unit: string } {
  const parts = labelText.split(' - ')
  const mark  = parts[0]?.trim() ?? labelText
  const m     = parts[1]?.match(/^([\d.]+)\s*(m|cm|mm|ft)/)
  return { mark, length: m ? parseFloat(m[1]) : null, unit: m?.[2] ?? 'm' }
}

const SVG_W = 260
const SVG_H = 72
const PAD   = 18

export function AnnotationAnimationCard({ x0, y0, x1, y1, labelText, pageNum, status }: Props) {
  const lineRef   = useRef<SVGLineElement>(null)
  const rafRef    = useRef<number>(0)
  const [counter, setCounter] = useState(0)

  const { mark, length, unit } = parseLabel(labelText)

  // Normalise member line into SVG viewport
  const isH    = Math.abs(x1 - x0) >= Math.abs(y1 - y0)
  const sx0    = isH ? PAD          : SVG_W / 2
  const sy0    = isH ? SVG_H / 2   : PAD
  const sx1    = isH ? SVG_W - PAD : SVG_W / 2
  const sy1    = isH ? SVG_H / 2   : SVG_H - PAD
  const svgLen = Math.hypot(sx1 - sx0, sy1 - sy0)

  const color =
    status === 'done'    ? '#10b981' :
    status === 'skipped' ? '#4b5563' : '#f59e0b'

  // Animate line draw via dashoffset
  useEffect(() => {
    const el = lineRef.current
    if (!el) return
    if (status === 'animating') {
      el.style.strokeDasharray  = String(svgLen)
      el.style.strokeDashoffset = String(svgLen)
      el.style.transition       = ''
      // Force reflow then animate
      void el.getBoundingClientRect()
      el.style.transition       = 'stroke-dashoffset 0.9s cubic-bezier(0.4,0,0.2,1)'
      el.style.strokeDashoffset = '0'
    } else {
      el.style.strokeDashoffset = '0'
      el.style.strokeDasharray  = 'none'
    }
  }, [status, svgLen])

  // Animate length counter
  useEffect(() => {
    if (!length) return
    cancelAnimationFrame(rafRef.current)

    if (status !== 'animating') {
      setCounter(status === 'done' ? length : 0)
      return
    }

    const duration = 900
    const start    = performance.now()
    function tick(now: number) {
      const t = Math.min((now - start) / duration, 1)
      setCounter(length! * (1 - Math.pow(1 - t, 3)))
      if (t < 1) rafRef.current = requestAnimationFrame(tick)
      else setCounter(length!)
    }
    rafRef.current = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(rafRef.current)
  }, [status, length])

  return (
    <div className="anim-card">
      <div className="anim-card-header">
        <span className="anim-card-mark">{mark}</span>
        <span className="anim-card-meta">page {pageNum + 1}</span>
      </div>

      <svg width={SVG_W} height={SVG_H} className="anim-card-svg">
        {/* Subtle grid */}
        <line x1={PAD} y1={SVG_H / 2} x2={SVG_W - PAD} y2={SVG_H / 2} stroke="#1e2130" strokeWidth={1} />
        <line x1={SVG_W / 2} y1={PAD} x2={SVG_W / 2} y2={SVG_H - PAD}  stroke="#1e2130" strokeWidth={1} />

        {/* Member line */}
        <line
          ref={lineRef}
          x1={sx0} y1={sy0} x2={sx1} y2={sy1}
          stroke={color}
          strokeWidth={2.5}
          strokeLinecap="round"
        />

        {/* End caps */}
        <circle cx={sx0} cy={sy0} r={3.5} fill={color} />
        <circle cx={sx1} cy={sy1} r={3.5} fill={color} />
      </svg>

      <div className="anim-card-footer">
        {length != null ? (
          <span className="anim-card-length" style={{ color }}>
            {counter.toFixed(3)}{unit}
          </span>
        ) : (
          <span className="anim-card-length" style={{ color }}>{mark}</span>
        )}
        {status === 'skipped' && (
          <span className="anim-card-badge">already annotated</span>
        )}
        {status === 'done' && (
          <span className="anim-card-badge anim-card-badge--done">annotated</span>
        )}
      </div>
    </div>
  )
}
