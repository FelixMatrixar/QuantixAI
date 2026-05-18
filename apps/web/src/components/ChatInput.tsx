import { useState, type KeyboardEvent } from 'react'
import type { DrawingBbox } from '../types/drawing'

interface Props {
  onSend:         (content: string, bbox: DrawingBbox | null) => void
  onOpenUpload:   () => void
  onClearDrawing: () => void
  disabled:       boolean
  drawingBbox:    DrawingBbox | null
  uploadError?:   string | null
}

export function ChatInput({ onSend, onOpenUpload, onClearDrawing, disabled, drawingBbox, uploadError }: Props) {
  const [text, setText] = useState('')

  const canSend = text.trim().length > 0 && !disabled

  function submit() {
    if (!canSend) return
    onSend(text.trim(), drawingBbox)
    setText('')
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      submit()
    }
  }

  return (
    <div className="chat-input-wrap">
      {uploadError && (
        <div className="chat-input-error" role="alert">{uploadError}</div>
      )}

      {drawingBbox && (
        <div className="chat-input-badge">
          <span>Region selected · page {drawingBbox.page + 1}</span>
          <button onClick={onClearDrawing} className="badge-clear" aria-label="Clear region">×</button>
        </div>
      )}

      <div className="chat-input-row">
        <button
          className="btn-upload"
          onClick={onOpenUpload}
          disabled={disabled}
          aria-label="Upload PDF"
        >
          📎
        </button>

        <textarea
          className="chat-input-textarea"
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Type a message…"
          disabled={disabled}
          rows={1}
        />

        <button
          className="btn-send"
          onClick={submit}
          disabled={!canSend}
          aria-label="Send"
        >
          Send
        </button>
      </div>
    </div>
  )
}
