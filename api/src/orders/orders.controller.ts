import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../common/auth.guard';
import { AuthUser, Roles } from '../common/roles.decorator';
import type { OrderInput } from './order-validation';
import { OrdersService } from './orders.service';

@UseGuards(AuthGuard)
@Controller()
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get('catalog/clients')
  clients() {
    return this.orders.clients();
  }

  @Get('catalog/products')
  products() {
    return this.orders.products();
  }

  @Post('orders')
  @Roles('seller')
  submit(@Body() body: OrderInput, @Req() req: { user: AuthUser }) {
    return this.orders.submit({
      ...body,
      // 'pdf' solo si el front lo declara; cualquier otro valor es el formulario.
      source: body.source === 'pdf' ? 'pdf' : 'form',
    }, req.user);
  }

  @Get('orders')
  list(@Req() req: { user: AuthUser }) {
    return this.orders.list(req.user);
  }

  @Get('orders/:id')
  detail(@Param('id') id: string, @Req() req: { user: AuthUser }) {
    return this.orders.detail(id, req.user);
  }
}
