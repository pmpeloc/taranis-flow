import { checkUpload } from './limits';

describe('checkUpload', () => {
  const ok = { size: 1000, mime: 'application/pdf', pages: 1 };
  it('acepta un PDF chico', () => expect(checkUpload(ok)).toBeNull());
  it('rechaza lo que no es PDF', () =>
    expect(checkUpload({ ...ok, mime: 'image/png' })).toMatch(/PDF/));
  it('rechaza más de 2 MB', () => {
    expect(checkUpload({ ...ok, size: 15 * 1024 * 1024 })).toMatch(/2 MB/);
    expect(checkUpload({ ...ok, size: 2 * 1024 * 1024 })).toBeNull();
  });
  it('rechaza más de 3 páginas', () => {
    expect(checkUpload({ ...ok, pages: 10 })).toMatch(/3 páginas/);
    expect(checkUpload({ ...ok, pages: 3 })).toBeNull();
  });
});
