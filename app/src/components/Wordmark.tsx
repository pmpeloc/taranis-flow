// Marca de la demo: el nombre de la empresa en negro y el producto en gris.
export function Wordmark({ size = "md" }: { size?: "md" | "lg" }) {
  return (
    <span className={`inline-flex items-baseline gap-1.5 tracking-[-0.01em] ${size === "lg" ? "text-xl" : "text-base"}`}>
      <span className="inline-block h-[0.7em] w-[0.7em] translate-y-[0.02em] rounded-[2px] bg-ink" aria-hidden />
      <span className="font-semibold text-ink">Taranis Black</span>
      <span className="text-muted">Flow</span>
    </span>
  );
}
