import type { ApprovalPayload } from '../hooks/useSocket'

interface Props {
  payload:  ApprovalPayload
  onApprove: () => void
  onReject:  () => void
}

const SVG_W = 240
const SVG_H = 60
const PAD   = 20

export function ApprovalModal({ payload, onApprove, onReject }: Props) {
  const { mark, orient, len } = payload

  const isH = orient === 'H'
  const sx0 = isH ? PAD          : SVG_W / 2
  const sy0 = isH ? SVG_H / 2   : PAD
  const sx1 = isH ? SVG_W - PAD : SVG_W / 2
  const sy1 = isH ? SVG_H / 2   : SVG_H - PAD

  return (
    <div className="approval-modal">
      <div className="approval-modal-header">
        <span className="approval-modal-label">Confirm line for</span>
        <span className="approval-modal-mark">{mark}</span>
      </div>

      <svg width={SVG_W} height={SVG_H} className="approval-modal-svg">
        <line x1={PAD} y1={SVG_H / 2} x2={SVG_W - PAD} y2={SVG_H / 2} stroke="#1e2130" strokeWidth={1} />
        <line x1={SVG_W / 2} y1={PAD} x2={SVG_W / 2} y2={SVG_H - PAD} stroke="#1e2130" strokeWidth={1} />
        <line
          x1={sx0} y1={sy0} x2={sx1} y2={sy1}
          stroke="#f59e0b" strokeWidth={3} strokeLinecap="round"
        />
        <circle cx={sx0} cy={sy0} r={4} fill="#f59e0b" />
        <circle cx={sx1} cy={sy1} r={4} fill="#f59e0b" />
      </svg>

      <div className="approval-modal-meta">
        {orient === 'H' ? 'Horizontal' : 'Vertical'} · {Math.round(len)} pts
      </div>

      <div className="approval-modal-actions">
        <button className="approval-btn approval-btn--approve" onClick={onApprove}>
          ✓ Looks right
        </button>
        <button className="approval-btn approval-btn--reject" onClick={onReject}>
          ✗ Try next
        </button>
      </div>
    </div>
  )
}
