import { Module } from '@nestjs/common';
import { CreditModule } from '../credit/credit.module';
import { FulfillmentModule } from '../fulfillment/fulfillment.module';
import { ApprovalsController } from './approvals.controller';
import { ApprovalsService } from './approvals.service';

@Module({
  imports: [CreditModule, FulfillmentModule],
  controllers: [ApprovalsController],
  providers: [ApprovalsService],
})
export class ApprovalsModule {}
