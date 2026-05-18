import { ToolCallCard } from './ToolCallCard'
import type { Message, ToolCallRecord } from '../types/api'

interface StreamingMessage {
  role:        'ASSISTANT'
  content:     string
  toolCalls:   (ToolCallRecord & { result: Record<string, unknown> | null })[]
  isStreaming: boolean
}

interface Props {
  message:              Message | StreamingMessage
  onRejectAnnotation?:  (toolCall: ToolCallRecord) => void
}

function isStreaming(m: Message | StreamingMessage): m is StreamingMessage {
  return 'isStreaming' in m
}

export function ChatMessage({ message, onRejectAnnotation }: Props) {
  const isUser = message.role === 'USER'

  return (
    <div className={`message ${isUser ? 'message--user' : 'message--assistant'}`}>
      {!isUser && message.toolCalls && message.toolCalls.length > 0 && (
        <div className="message-tool-calls">
          {message.toolCalls.map((tc, i) => (
            <ToolCallCard
              key={i}
              toolCall={tc as ToolCallRecord & { result: Record<string, unknown> | null }}
              isLast={i === message.toolCalls!.length - 1}
              onReject={onRejectAnnotation ? () => onRejectAnnotation(tc as ToolCallRecord) : undefined}
            />
          ))}
        </div>
      )}

      <div className="message-bubble">
        <span className="message-text">
          {message.content}
          {isStreaming(message) && message.isStreaming && (
            <span className="message-cursor">▋</span>
          )}
        </span>
      </div>

    </div>
  )
}
