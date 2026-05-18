import { Module } from '@nestjs/common'
import { PrismaModule } from './prisma/prisma.module'
import { ConversationModule } from './conversation/conversation.module'
import { LoggerModule } from './logger/logger.module';

@Module({
  imports:   [PrismaModule, ConversationModule, LoggerModule],
})
export class AppModule {}
