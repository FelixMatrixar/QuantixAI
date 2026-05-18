import { Module } from '@nestjs/common'
import { PdfEngineClient } from './pdf-engine.client'
import { SteelDbClient }   from './steel-db.client'
import { BomExportClient }  from './bom-export.client'
import { Logger }           from '../logger/logger.service'

@Module({
  providers: [PdfEngineClient, SteelDbClient, BomExportClient, Logger],
  exports:   [PdfEngineClient, SteelDbClient, BomExportClient],
})
export class McpClientsModule {}
