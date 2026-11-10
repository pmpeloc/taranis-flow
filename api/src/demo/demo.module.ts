import { Module } from '@nestjs/common';
import { DemoController } from './demo.controller';
import { DemoService } from './demo.service';

// AuditService y EpochService llegan del AuditModule global.
@Module({
  controllers: [DemoController],
  providers: [DemoService],
})
export class DemoModule {}
