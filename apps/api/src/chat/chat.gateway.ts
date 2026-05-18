import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets'
import { Server, Socket } from 'socket.io'
import { Logger } from '../logger/logger.service'

@WebSocketGateway({ cors: { origin: '*' } })
export class ChatGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server

  constructor(private readonly logger: Logger) {}

  handleConnection(client: Socket) {
    this.logger.info({ context: 'ChatGateway', message: 'client connected', id: client.id })
  }

  handleDisconnect(client: Socket) {
    this.logger.info({ context: 'ChatGateway', message: 'client disconnected', id: client.id })
  }

  @SubscribeMessage('join')
  handleJoin(@MessageBody() conversationId: string, @ConnectedSocket() client: Socket) {
    client.join(conversationId)
  }

  @SubscribeMessage('leave')
  handleLeave(@MessageBody() conversationId: string, @ConnectedSocket() client: Socket) {
    client.leave(conversationId)
  }

  emitThinking(conversationId: string) {
    this.server.to(conversationId).emit('agent:thinking')
  }

  emitToolCall(conversationId: string, payload: { tool: string; args: unknown; index: number }) {
    this.server.to(conversationId).emit('agent:tool_call', payload)
  }

  emitToolDone(conversationId: string, payload: { tool: string; result: unknown; error?: string; durationMs: number; index: number }) {
    this.server.to(conversationId).emit('agent:tool_done', payload)
  }

  emitToken(conversationId: string, token: string) {
    this.server.to(conversationId).emit('agent:token', token)
  }

  emitMessageDone(conversationId: string, message: string, hasDownloads = false) {
    this.server.to(conversationId).emit('agent:message_done', { message, hasDownloads })
  }

  emitPdfUpdated(conversationId: string) {
    this.server.to(conversationId).emit('pdf:updated')
  }

  emitPageCheckpoint(conversationId: string, pageNum: number, memberCount: number) {
    this.server.to(conversationId).emit('page:checkpoint', { pageNum, memberCount })
  }

}
