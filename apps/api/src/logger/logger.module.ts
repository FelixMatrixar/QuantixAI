import { Global, Module } from '@nestjs/common';
import { Logger } from './logger.service';

@Global() // This makes the Logger available everywhere automatically
@Module({
  providers: [Logger],
  exports: [Logger],
})
export class LoggerModule {}