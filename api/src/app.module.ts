import { Module } from '@nestjs/common';
import { AuditModule } from './audit/audit.module';
import { MeController } from './common/me.controller';

@Module({
  imports: [AuditModule],
  controllers: [MeController],
})
export class AppModule {}
