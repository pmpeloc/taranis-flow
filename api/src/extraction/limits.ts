// Límites de la lectura de PDF: la demo solo acepta propuestas chicas.
export const MAX_PDF_BYTES = 2 * 1024 * 1024;
export const MAX_PDF_PAGES = 3;
export const DAILY_QUOTA = 10;
// Tope global diario de llamadas reales a la API (todas las IP juntas): respaldo del cupo por IP,
// para que el gasto en Anthropic tenga un techo aunque alguien falsee su IP.
export const GLOBAL_DAILY_QUOTA = 200;
export const GLOBAL_KEY = 'global';

// Devuelve el mensaje de error para el vendedor, o null si el archivo es aceptable.
export function checkUpload(file: { size: number; mime: string; pages: number }): string | null {
  if (file.mime !== 'application/pdf') return 'El archivo tiene que ser un PDF';
  if (file.size > MAX_PDF_BYTES) return 'El PDF supera el máximo de 2 MB';
  if (file.pages > MAX_PDF_PAGES) return 'El PDF supera el máximo de 3 páginas';
  return null;
}
