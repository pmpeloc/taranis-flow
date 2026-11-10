import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { AuditModule } from './audit/audit.module';
import { MeController } from './common/me.controller';
import { DemoModule } from './demo/demo.module';

@Module({
  imports: [ScheduleModule.forRoot(), AuditModule, DemoModule],
  controllers: [MeController],
})
export class AppModule {}
