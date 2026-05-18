import { useEffect, useRef } from 'react'
import { io, Socket } from 'socket.io-client'
import type { ToolCallRecord } from '../types/api'

export interface AgentEvents {
  onThinking:    () => void
  onToolCall:    (payload: { tool: string; args: unknown; index: number }) => void
  onToolDone:    (payload: ToolCallRecord & { index: number }) => void
  onToken:       (token: string) => void
  onMessageDone: (message: string) => void
  onPdfUpdated:  () => void
  onCheckpoint:  (payload: { pageNum: number; memberCount: number }) => void
}

const API = import.meta.env.VITE_API_URL ?? ''

export function useSocket(conversationId: string | null, events: AgentEvents) {
  const socketRef = useRef<Socket | null>(null)
  const eventsRef = useRef(events)
  eventsRef.current = events

  useEffect(() => {
    if (!conversationId) return

    const socket = io(API || undefined, { path: '/socket.io', transports: ['websocket'] })
    socketRef.current = socket

    socket.on('connect', () => socket.emit('join', conversationId))

    socket.on('agent:thinking',    ()      => eventsRef.current.onThinking())
    socket.on('agent:tool_call',   payload => eventsRef.current.onToolCall(payload))
    socket.on('agent:tool_done',   payload => eventsRef.current.onToolDone(payload))
    socket.on('agent:token',       token   => eventsRef.current.onToken(token))
    socket.on('agent:message_done', ({ message }) => eventsRef.current.onMessageDone(message))
    socket.on('pdf:updated',       ()      => eventsRef.current.onPdfUpdated())
    socket.on('page:checkpoint',   payload => eventsRef.current.onCheckpoint(payload))

    return () => {
      socket.emit('leave', conversationId)
      socket.disconnect()
    }
  }, [conversationId])
}
