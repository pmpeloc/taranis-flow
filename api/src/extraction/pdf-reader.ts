import Anthropic from '@anthropic-ai/sdk';
import { Injectable } from '@nestjs/common';

// Costura con el modelo: los tests inyectan un doble; en producción lo implementa Anthropic.
export interface PdfReader {
  isAvailable(): boolean;
  // Devuelve el texto crudo del modelo (se espera un JSON).
  read(pdfBase64: string, catalogHint: string): Promise<string>;
}
export const PDF_READER = 'PDF_READER';

export const MODEL = 'claude-haiku-5-5';

export function buildPrompt(catalogHint: string): string {
  return [
    'Leé esta propuesta comercial y devolvé SOLO un JSON, sin texto alrededor, con esta forma:',
    '{"looksLikeProposal": boolean,',
    ' "client": {"value": string|null, "confidence": "high"|"low"},',
    ' "cnpj": {"value": string|null, "confidence": "high"|"low"},',
    ' "items": [{"code": {"value": string|null, "confidence": ...}, "qty": {"value": number|null, "confidence": ...}, "unitPrice": {"value": number|null, "confidence": ...}, "description": string|null}],',
    ' "paymentTerms": {"value": "30"|"30/60/90"|"card"|null, "confidence": ...}}',
    'Reglas: looksLikeProposal es false si el documento no es una propuesta o pedido comercial.',
    'Usá el código tal como figura en el documento; si no hay código, elegí el del catálogo cuya descripción coincida.',
    '"description" es el texto de la línea tal como aparece. Marcá "low" ante cualquier duda de lectura.',
    'Precios en USD, como número. No inventes datos que no estén en el documento.',
    'Catálogo (código | nombre):',
    catalogHint,
  ].join('\n');
}

@Injectable()
export class AnthropicPdfReader implements PdfReader {
  isAvailable(): boolean {
    return Boolean(process.env.ANTHROPIC_API_KEY);
  }

  async read(pdfBase64: string, catalogHint: string): Promise<string> {
    // La clave se lee recién acá: solo vive en el servidor.
    const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const res = await client.messages.create({
      model: MODEL,
      max_tokens: 2000,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'document',
              source: { type: 'base64', media_type: 'application/pdf', data: pdfBase64 },
            },
            { type: 'text', text: buildPrompt(catalogHint) },
          ],
        },
      ],
    });
    return res.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  }
}
