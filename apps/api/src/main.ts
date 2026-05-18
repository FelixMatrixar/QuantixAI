import { NestFactory } from '@nestjs/core'
import { AppModule } from './app.module'
import { IoAdapter } from '@nestjs/platform-socket.io'
import { mkdirSync } from 'fs'

async function bootstrap() {
  const uploadDir = process.env.UPLOAD_DIR ?? 'uploads'
  mkdirSync(uploadDir, { recursive: true })

  const app = await NestFactory.create(AppModule)
  app.enableCors({ origin: true, credentials: true })
  app.useWebSocketAdapter(new IoAdapter(app))

  await app.listen(process.env.PORT ?? 3000)
}
bootstrap()
