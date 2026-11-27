// Pie: deja claro que es un prototipo con datos sintéticos y enlaza al informe del challenge.
export function Footer() {
  return (
    <footer className="mx-auto flex w-full max-w-[1200px] flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-muted sm:px-8">
      <a
        className="underline decoration-control underline-offset-4 hover:text-ink"
        href="https://docs.google.com/document/d/15J4mLng5qFd0oEkv2TDyyXN7guSCJk6K5mBLehfpXlc/edit"
        target="_blank"
        rel="noopener"
      >
        Prototipo con datos sintéticos — Challenge ONE G11
      </a>
      <span>Taranis Black es una empresa ficticia del challenge.</span>
    </footer>
  );
}
