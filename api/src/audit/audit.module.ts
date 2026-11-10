import { Global, Module } from '@nestjs/common';
import { EpochService } from '../common/epoch.service';
import { AuditController } from './audit.controller';
import { AuditService } from './audit.service';

// Global: el resto de los módulos registra eventos con AuditService.record.
@Global()
@Module({
  controllers: [AuditController],
  providers: [AuditService, EpochService],
  exports: [AuditService, EpochService],
})
export class AuditModule {}
