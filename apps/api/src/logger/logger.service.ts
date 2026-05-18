import { Injectable } from '@nestjs/common'

interface LogEntry {
  level:          'info' | 'warn' | 'error'
  context?:       string
  message?:       string
  conversationId?: string | null
  stack?:         string
  [key: string]:  unknown
}

@Injectable()
export class Logger {
  private write(entry: LogEntry) {
    console.log(JSON.stringify({ timestamp: new Date().toISOString(), ...entry }))
  }

  info(entry: Omit<LogEntry, 'level'>) {
    this.write({ level: 'info', ...entry })
  }

  warn(entry: Omit<LogEntry, 'level'>) {
    this.write({ level: 'warn', ...entry })
  }

  error(entry: Omit<LogEntry, 'level'>) {
    this.write({ level: 'error', ...entry })
  }
}
