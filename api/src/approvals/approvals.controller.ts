import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../common/auth.guard';
import { AuthUser, Roles } from '../common/roles.decorator';
import { ApprovalsService } from './approvals.service';

@UseGuards(AuthGuard)
@Controller()
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get('inbox')
  @Roles('analyst', 'manager')
  inbox(@Req() req: { user: AuthUser }) {
    return this.approvals.inbox(req.user);
  }

  // El rol exacto (analista o gerente) lo valida el servicio según el estado del pedido.
  @Post('orders/:id/decision')
  @Roles('analyst', 'manager')
  decide(
    @Param('id') id: string,
    @Body() body: { decision: 'approved' | 'rejected'; justification?: string },
    @Req() req: { user: AuthUser },
  ) {
    return this.approvals.decide(id, req.user, body?.decision, body?.justification ?? '');
  }

  @Post('orders/:id/price-approval')
  @Roles('analyst')
  approvePrice(@Param('id') id: string, @Req() req: { user: AuthUser }) {
    return this.approvals.approvePrice(id, req.user);
  }
}
