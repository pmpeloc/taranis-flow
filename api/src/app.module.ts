import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { ApprovalsModule } from './approvals/approvals.module';
import { AuditModule } from './audit/audit.module';
import { MeController } from './common/me.controller';
import { DemoModule } from './demo/demo.module';
import { ExtractionModule } from './extraction/extraction.module';
import { GovernanceModule } from './governance/governance.module';
import { MetricsModule } from './metrics/metrics.module';
import { OrdersModule } from './orders/orders.module';

@Module({
  imports: [ScheduleModule.forRoot(), AuditModule, DemoModule, GovernanceModule, OrdersModule, ApprovalsModule, MetricsModule, ExtractionModule],
  controllers: [MeController],
})
export class AppModule {}
