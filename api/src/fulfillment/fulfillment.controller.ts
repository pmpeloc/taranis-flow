import { Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../common/auth.guard';
import { AuthUser, Roles } from '../common/roles.decorator';
import { FulfillmentService } from './fulfillment.service';

@UseGuards(AuthGuard)
@Controller('dispatch')
export class FulfillmentController {
  constructor(private readonly fulfillment: FulfillmentService) {}

  @Get()
  @Roles('warehouse')
  list() {
    return this.fulfillment.list();
  }

  @Post(':orderId')
  @Roles('warehouse')
  dispatch(@Param('orderId') orderId: string, @Req() req: { user: AuthUser }) {
    return this.fulfillment.dispatch(orderId, req.user);
  }
}
