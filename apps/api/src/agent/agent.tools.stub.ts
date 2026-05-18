import { Injectable } from '@nestjs/common'
import type { ToolExecutor } from './agent.service'

/** Placeholder until Phase 8 implements real PDF engine clients. */
@Injectable()
export class StubToolExecutor implements ToolExecutor {
  async execute(tool: string, _args: unknown, _pdfPath: string) {
    return { result: { stub: true, tool }, durationMs: 0 }
  }
}
