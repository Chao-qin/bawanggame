import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { Logger } from '@nestjs/common'
import { networkInterfaces } from 'node:os'
import { AppModule } from './app.module.js'
import { AppLogger } from './reporting/reporting.module.js'

const PORT = Number(process.env.PORT ?? 8080)
const logger = new Logger('Bootstrap')

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bodyParser: false, bufferLogs: true })
  app.useLogger(app.get(AppLogger))
  app.enableShutdownHooks()
  await app.listen(PORT, process.env.HOST ?? '0.0.0.0')

  const lanAddress = Object.values(networkInterfaces())
    .flat()
    .find((item) => item && item.family === 'IPv4' && !item.internal)?.address
  logger.log(`http://localhost:${PORT}`)
  if (process.env.WEB_DEV_URL) logger.log(`Web UI: ${process.env.WEB_DEV_URL}`)
  if (lanAddress) logger.log(`http://${lanAddress}:${PORT}`)
}

void bootstrap().catch(error => {
  logger.error('Server startup failed', error instanceof Error ? error.stack : String(error))
  process.exitCode = 1
})
