import {
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../common/auth.guard';
import { Roles } from '../common/roles.decorator';
import { AuditService } from './audit.service';

@Controller('audit')
@UseGuards(AuthGuard)
export class AuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  @Roles('director', 'analyst')
  list(@Query('entityId') entityId?: string) {
    return this.audit.list(entityId);
  }

  @Delete(':id')
  @Roles('director')
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.audit.remove(id);
  }
}
