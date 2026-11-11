import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../common/auth.guard';
import { AuthUser, Roles } from '../common/roles.decorator';
import { ReconciliationService } from './reconciliation.service';

@UseGuards(AuthGuard)
@Controller('reconciliation')
export class ReconciliationController {
  constructor(private readonly reconciliation: ReconciliationService) {}

  @Get()
  @Roles('analyst', 'director')
  list() {
    return this.reconciliation.list();
  }

  @Post('import')
  @Roles('analyst')
  import(@Body() body: { csv?: string }) {
    return this.reconciliation.importCsv(body?.csv ?? '');
  }

  @Post('reminders')
  @Roles('analyst')
  reminders() {
    return this.reconciliation.sendReminders(new Date());
  }

  @Post(':txId/resolve')
  @Roles('analyst')
  resolve(@Param('txId') txId: string, @Body() body: { boletoId?: string }, @Req() req: { user: AuthUser }) {
    return this.reconciliation.resolve(txId, body?.boletoId ?? '', req.user);
  }
}
