import { createHash } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { SAMPLE_RESULTS } from './sample-results';

describe('PDF de muestra', () => {
  it.each(SAMPLE_RESULTS)('el sha256 hardcodeado de $file coincide con el archivo commiteado', (s) => {
    const bytes = readFileSync(join(__dirname, '..', '..', '..', 'app', 'public', 'demo', s.file));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(s.sha256);
  });
});
