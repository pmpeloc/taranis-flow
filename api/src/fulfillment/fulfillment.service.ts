import { Injectable } from '@nestjs/common';
import { dataClient } from '../common/supabase';

// STUB (Task 6): solo marca el pedido como aprobado. La Task 7 lo reemplaza por la facturación real.
@Injectable()
export class FulfillmentService {
  async invoice(orderId: string): Promise<void> {
    const { error } = await dataClient().from('orders').update({ status: 'approved' }).eq('id', orderId);
    if (error) throw new Error(error.message);
  }
}
