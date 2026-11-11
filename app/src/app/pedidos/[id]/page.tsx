import { Suspense } from "react";
import { OrderDetail } from "./OrderDetail";

async function Content({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <OrderDetail id={id} />;
}

export default function PedidoDetailPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<p className="p-6 text-slate-500">Cargando…</p>}>
      <Content params={params} />
    </Suspense>
  );
}
