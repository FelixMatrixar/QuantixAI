import { Module } from '@nestjs/common'
import { AgentService }        from './agent.service'
import { ToolExecutorService } from './tool-executor.service'
import { LlmModule }           from '../llm/llm.module'
import { LlmService }          from '../llm/llm.service'
import { ChatModule }          from '../chat/chat.module'
import { McpClientsModule }    from '../mcp-clients/mcp-clients.module'

@Module({
  imports:   [LlmModule, ChatModule, McpClientsModule],
  providers: [
    AgentService,
    ToolExecutorService,
    { provide: 'ToolExecutor', useExisting: ToolExecutorService },
    { provide: 'LlmCaller',    useExisting: LlmService },
  ],
  exports: [AgentService],
})
export class AgentModule {}
