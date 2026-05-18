import { Module } from '@nestjs/common'
import { LlmService } from './llm.service'
import { ChatModule } from '../chat/chat.module'

@Module({
  imports:   [ChatModule],
  providers: [LlmService],
  exports:   [LlmService],
})
export class LlmModule {}
