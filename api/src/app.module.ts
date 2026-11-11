import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AuditModule } from './audit/audit.module';
import { MeController } from './common/me.controller';
import { DemoModule } from './demo/demo.module';
import { GovernanceModule } from './governance/governance.module';

@Module({
  imports: [ScheduleModule.forRoot(), AuditModule, DemoModule, GovernanceModule],
  controllers: [MeController],
})
export class AppModule {}
