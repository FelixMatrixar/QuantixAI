import { Module } from '@nestjs/common'
import { ChatController } from '../chat/chat.controller'
import { ChatModule } from '../chat/chat.module'
import { AgentModule } from '../agent/agent.module'
import { McpClientsModule } from '../mcp-clients/mcp-clients.module'

/** Ties ChatController (HTTP layer) to both ChatModule and AgentModule. */
@Module({
  imports:     [ChatModule, AgentModule, McpClientsModule],
  controllers: [ChatController],
})
export class ConversationModule {}
