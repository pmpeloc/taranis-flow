import { Injectable } from '@nestjs/common';
import { dataClient } from './supabase';

@Injectable()
export class EpochService {
  // Época vigente de la demo: el mayor epoch registrado en la auditoría (0 si está vacía).
  async current(): Promise<number> {
    const { data, error } = await dataClient()
      .from('audit_log')
      .select('epoch')
      .order('epoch', { ascending: false })
      .limit(1);
    if (error) throw new Error(error.message);
    return data?.[0]?.epoch ?? 0;
  }
}
