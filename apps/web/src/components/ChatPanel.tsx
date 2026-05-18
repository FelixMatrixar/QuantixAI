import { useEffect, useRef } from 'react'
import { ChatMessage } from './ChatMessage'
import { ToolCallCard } from './ToolCallCard'
import type { Message, ToolCallRecord } from '../types/api'

interface StreamingState {
  toolCalls:   (ToolCallRecord & { result: Record<string, unknown> | null })[]
  text:        string
  isThinking:  boolean
}

interface Props {
  messages:             Message[]
  streaming:            StreamingState | null
  onSuggestion?:        (text: string) => void
  onRejectAnnotation?:  (toolCall: ToolCallRecord) => void
}

const SUGGESTIONS = [
  'What members are there?',
  'How many pages does this drawing have?',
  'What is the scale of this drawing?',
]

export function ChatPanel({ messages, streaming, onSuggestion, onRejectAnnotation }: Props) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, streaming?.text, streaming?.toolCalls.length])

  if (messages.length === 0 && !streaming) {
    return (
      <div className="chat-empty">
        <p className="chat-empty-hint">Upload a PDF drawing to get started, or try a suggestion:</p>
        <div className="chat-suggestions">
          {SUGGESTIONS.map(s => (
            <button key={s} className="suggestion-pill" onClick={() => onSuggestion?.(s)}>
              {s}
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="chat-panel">
      {messages.map(msg => (
        <ChatMessage key={msg.id} message={msg} onRejectAnnotation={onRejectAnnotation} />
      ))}

      {streaming && (
        <div className="message message--assistant">
          {streaming.isThinking && streaming.toolCalls.length === 0 && (
            <div className="thinking-dots">
              <span /><span /><span />
            </div>
          )}
          {streaming.toolCalls.length > 0 && (
            <div className="message-tool-calls">
              {streaming.toolCalls.map((tc, i) => (
                <ToolCallCard
                  key={i}
                  toolCall={tc}
                  isLast={i === streaming.toolCalls.length - 1}
                  onReject={onRejectAnnotation ? () => onRejectAnnotation(tc) : undefined}
                />
              ))}
            </div>
          )}
          {streaming.text && (
            <div className="message-bubble">
              <span className="message-text">
                {streaming.text}
                <span className="message-cursor">▋</span>
              </span>
            </div>
          )}
        </div>
      )}

      <div ref={bottomRef} />
    </div>
  )
}
