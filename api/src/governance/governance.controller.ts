import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../common/auth.guard';
import { AuthUser, Roles } from '../common/roles.decorator';
import { isFlagModule } from './flags';
import { GovernanceService } from './governance.service';
import type { Thresholds } from './rules';

@Controller('governance')
@UseGuards(AuthGuard)
export class GovernanceController {
  constructor(private readonly governance: GovernanceService) {}

  @Get('rules')
  rules() {
    return this.governance.activeRules();
  }

  @Post('rules')
  @Roles('director')
  publish(@Body() body: Thresholds, @Req() req: { user: AuthUser }) {
    return this.governance.publish(body, req.user);
  }

  @Get('flags')
  flags() {
    return this.governance.flags();
  }

  @Post('flags/:module')
  @Roles('director')
  setFlag(
    @Param('module') module: string,
    @Body() body: { enabled?: unknown },
    @Req() req: { user: AuthUser },
  ) {
    if (!isFlagModule(module) || typeof body?.enabled !== 'boolean')
      throw new BadRequestException('Módulo o estado inválido');
    return this.governance.setFlag(module, body.enabled, req.user);
  }
}
