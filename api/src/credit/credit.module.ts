import { Module } from '@nestjs/common';
import { FulfillmentModule } from '../fulfillment/fulfillment.module';
import { GovernanceModule } from '../governance/governance.module';
import { CreditService } from './credit.service';

@Module({
  imports: [GovernanceModule, FulfillmentModule],
  providers: [CreditService],
  exports: [CreditService],
})
export class CreditModule {}
