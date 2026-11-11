import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'crypto';
import { PDFDocument } from 'pdf-lib';
import { EpochService } from '../common/epoch.service';
import { dataClient } from '../common/supabase';
import { GovernanceService } from '../governance/governance.service';
import { ExtractedOrder } from './extraction.types';
import { DAILY_QUOTA, GLOBAL_DAILY_QUOTA, GLOBAL_KEY, checkUpload } from './limits';
import { markMismatches } from './mismatch';
import { EMPTY_RESULT, parseModelOutput } from './normalize';
import { PDF_READER } from './pdf-reader';
import type { PdfReader } from './pdf-reader';

export type { ExtractedOrder, Field } from './extraction.types';

export const NOT_PROPOSAL_MESSAGE =
  'No parece una propuesta comercial; cargá el pedido con el formulario';
export const QUOTA_MESSAGE = 'Llegaste al límite diario de lecturas de PDF de la demo';
export const GLOBAL_QUOTA_MESSAGE = 'La lectura de PDF de la demo alcanzó su límite diario';
export const UNAVAILABLE_MESSAGE = 'La lectura de PDF no está disponible';

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

@Injectable()
export class ExtractionService {
  private readonly logger = new Logger(ExtractionService.name);

  constructor(
    private readonly epoch: EpochService,
    private readonly governance: GovernanceService,
    @Inject(PDF_READER) private readonly reader: PdfReader,
  ) {}

  // Cuenta las páginas; un PDF cifrado o dañado no se puede leer y no llega a la API.
  private async pageCount(buffer: Buffer): Promise<number> {
    try {
      return (await PDFDocument.load(buffer)).getPageCount();
    } catch {
      throw new BadRequestException('El PDF está protegido o dañado y no se puede leer');
    }
  }

  async extract(buffer: Buffer, ip: string): Promise<ExtractedOrder> {
    // 1) Validación del archivo: tipo y tamaño antes de abrirlo; las páginas, una vez abierto.
    const isPdf = buffer.subarray(0, 5).toString('latin1') === '%PDF-';
    const mime = isPdf ? 'application/pdf' : 'application/octet-stream';
    const early = checkUpload({ size: buffer.length, mime, pages: 0 });
    if (early) throw new BadRequestException(early);
    const pages = await this.pageCount(buffer);
    const error = checkUpload({ size: buffer.length, mime, pages });
    if (error) throw new BadRequestException(error);

    const db = dataClient();
    const epoch = await this.epoch.current();
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    const [products, clients] = await Promise.all([
      db.from('products').select('code, name, variant, unit_price').eq('epoch', epoch),
      db.from('clients').select('name, cnpj').eq('epoch', epoch),
    ]);
    const catalog = (check(products) as any[]) ?? [];
    const clientRows = (check(clients) as any[]) ?? [];
    const mark = (r: ExtractedOrder) =>
      r.looksLikeProposal ? markMismatches(r, catalog, clientRows) : r;

    // 2) Caché por contenido: no llama a la API ni gasta cupo.
    const cached = check(
      await db
        .from('extraction_cache')
        .select('result')
        .eq('sha256', sha256)
        .eq('epoch', epoch)
        .maybeSingle(),
    ) as { result: ExtractedOrder } | null;
    if (cached) return mark(cached.result);

    // 3) Módulo apagado por gobernanza, o sin clave de la API.
    if (!(await this.governance.isEnabled('pdf_extraction'))) {
      throw new ServiceUnavailableException('La lectura de PDF está desactivada por gobernanza');
    }
    if (!this.reader.isAvailable()) throw new ServiceUnavailableException(UNAVAILABLE_MESSAGE);

    // 4) Cupo diario por IP: solo cuentan las llamadas reales a la API.
    const day = new Date().toISOString().slice(0, 10);
    const countOf = async (key: string) =>
      ((check(
        await db
          .from('usage')
          .select('count')
          .eq('ip', key)
          .eq('day', day)
          .eq('epoch', epoch)
          .maybeSingle(),
      ) as { count: number } | null)?.count ?? 0);
    const used = await countOf(ip);
    if (used >= DAILY_QUOTA) {
      throw new HttpException(QUOTA_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
    }
    const globalUsed = await countOf(GLOBAL_KEY);
    if (globalUsed >= GLOBAL_DAILY_QUOTA) {
      throw new HttpException(GLOBAL_QUOTA_MESSAGE, HttpStatus.TOO_MANY_REQUESTS);
    }
    check(await db.from('usage').upsert({ ip, day, count: used + 1, epoch }));
    check(await db.from('usage').upsert({ ip: GLOBAL_KEY, day, count: globalUsed + 1, epoch }));

    // 5) Lectura con el modelo.
    const hint = catalog.map((p) => `${p.code} | ${p.name}`).join('\n');
    let text: string;
    try {
      text = await this.reader.read(buffer.toString('base64'), hint);
    } catch (e) {
      this.logger.error(`Falló la lectura del PDF: ${(e as Error).message}`);
      throw new ServiceUnavailableException(UNAVAILABLE_MESSAGE);
    }
    const parsed = parseModelOutput(text);
    if (!parsed) {
      // Salida inválida: ruta segura, sin romper ni cachear.
      this.logger.warn('El modelo devolvió una salida que no es JSON válido');
      return { ...EMPTY_RESULT };
    }
    check(await db.from('extraction_cache').upsert({ sha256, result: parsed, epoch }));

    // 6) Marcas contra el catálogo.
    return mark(parsed);
  }
}
