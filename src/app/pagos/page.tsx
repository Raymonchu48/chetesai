"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import AppSidebar from "@/components/AppSidebar";
import DescontarSesionButton from "@/components/bonos/DescontarSesionButton";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CircleHelp, RefreshCw, Search, ShieldCheck, TicketCheck, Users } from "lucide-react";
import { toast } from "sonner";

type Bonus = {
  id: string;
  cliente_id: string;
  nombre: string;
  modalidad: string;
  sesiones_totales: number;
  sesiones_consumidas: number;
  fecha_inicio: string;
  fecha_fin: string;
  estado: string;
  renovacion_automatica: boolean;
  clientes: { id: string; nombre: string } | null;
};
const statuses: Record<string, string> = {
  programado: "Programado", activo: "Activo", agotado: "Agotado",
  vencido: "Vencido", cancelado: "Cancelado",
};
const statusStyles: Record<string, string> = {
  activo: "bg-emerald-100 text-emerald-800",
  programado: "bg-violet-100 text-violet-800",
  agotado: "bg-blue-100 text-blue-800",
  vencido: "bg-amber-100 text-amber-900",
  cancelado: "bg-slate-200 text-slate-800",
};
function date(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("es-ES");
}
export default function ProfessionalBonuses() {
  const [bonos, setBonos] = useState<Bonus[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/bonos", { cache: "no-store" });
      const result = await response.json() as { ok: boolean; data?: { bonos: Bonus[] }; error?: string };
      if (!response.ok || !result.ok || !result.data) throw new Error(result.error || "No se pudieron cargar los bonos");
      setBonos(result.data.bonos || []);
    } catch (error) {
      setBonos([]);
      toast.error(error instanceof Error ? error.message : "Error al consultar bonos");
    } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const shown = useMemo(() => bonos.filter(b =>
    `${b.clientes?.nombre || ""} ${b.nombre} ${b.modalidad} ${b.estado}`
      .toLocaleLowerCase("es").includes(filter.toLocaleLowerCase("es"))
  ), [bonos, filter]);
  const active = bonos.filter(b => b.estado === "activo");
  const available = active.reduce((sum, b) => sum + Math.max(0, b.sesiones_totales - b.sesiones_consumidas), 0);
  const uniqueClients = new Set(bonos.map(b => b.cliente_id)).size;

  return (
    <AppSidebar>
      <div className="mx-auto max-w-7xl space-y-6 p-4 pb-20 md:p-8">
        <header className="relative overflow-hidden rounded-[30px] border border-[#93bb81]/50 bg-[radial-gradient(ellipse_at_100%_0%,#496b3b,#192e23_65%)] p-6 text-[#f6ffec] shadow-[0_23px_45px_-12px_rgba(27,53,32,0.36)] sm:p-8">
          <div className="relative z-10 flex flex-wrap items-start justify-between gap-5">
            <div className="max-w-3xl">
              <p className="text-xs font-bold uppercase tracking-[0.19em] text-[#cfff96]">Chetesaí Fitness+ · Área profesional</p>
              <h1 className="mt-3 flex items-center gap-3 text-3xl font-bold sm:text-4xl"><TicketCheck className="h-8 w-8 text-[#d3ff9f]" /> Bonos de mis clientes</h1>
              <p className="mt-3 text-sm leading-6 text-[#e2f1de]">Consulta las sesiones de tus clientes y descuenta una sesión después de un entrenamiento no registrado en Agenda. La gestión económica permanece exclusivamente en tu ordenador.</p>
            </div>
            <div className="inline-flex items-center gap-2 rounded-2xl border border-[#c7f5a8]/40 bg-white/10 px-4 py-3 text-sm font-semibold text-[#f8fff0]"><ShieldCheck className="h-5 w-5" /> Consumos autorizados</div>
          </div>
        </header>

        <div className="grid gap-4 sm:grid-cols-3">
          <Metric icon={<Users className="h-5 w-5" />} label="Clientes con bonos" value={uniqueClients} />
          <Metric icon={<TicketCheck className="h-5 w-5" />} label="Bonos activos" value={active.length} />
          <Metric icon={<CircleHelp className="h-5 w-5" />} label="Sesiones disponibles" value={available} />
        </div>

        <section className="rounded-3xl border border-[#d1e1ca] bg-[#fbfdf8] p-5 shadow-[0_15px_24px_-13px_rgba(18,42,24,0.21)]">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-bold text-[#1d3224]">Bonos sincronizados</h2>
              <p className="mt-1 text-sm text-[#4c6550]">Las altas, renovaciones, precios y cobros se gestionan exclusivamente desde Chetesaí Gestión Local.</p>
            </div>
            <Button type="button" variant="outline" className="min-h-11" onClick={() => void load()} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Actualizar</Button>
          </div>
          <label className="mt-5 flex min-h-11 items-center gap-3 rounded-xl border border-[#c7dac3] bg-white px-4">
            <Search className="h-5 w-5 text-[#45634d]" />
            <span className="sr-only">Buscar cliente o bono</span>
            <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Buscar por cliente, bono o estado" className="min-w-0 flex-1 bg-transparent py-3 text-sm text-[#1b3224] outline-none" />
          </label>
        </section>

        {loading ? <p role="status" className="py-12 text-center text-[#4b5c51]">Consultando bonos autorizados...</p>
          : shown.length === 0
            ? <div className="rounded-3xl border border-[#cbd9c8] bg-white px-6 py-14 text-center text-[#455f4b]">{filter ? "No hay resultados para esa búsqueda." : "No hay bonos asignados a tus clientes. El administrador debe vincular primero los clientes a su profesional."}</div>
            : <div className="grid gap-4 lg:grid-cols-2">{shown.map((bono) => {
              const remaining = Math.max(0, bono.sesiones_totales - bono.sesiones_consumidas);
              const fraction = Math.min(100, Math.round((bono.sesiones_consumidas / Math.max(1, bono.sesiones_totales)) * 100));
              return <Card key={bono.id} className="overflow-hidden border-[#aacba2] bg-[#fafff7] shadow-[0_17px_28px_-13px_rgba(20,46,26,0.35)]"><CardContent className="p-5 sm:p-6">
                <div className="flex flex-wrap justify-between gap-4">
                  <div className="min-w-0"><p className="text-xs font-semibold uppercase tracking-wide text-[#476c43]">{bono.clientes?.nombre || "Cliente asignado"}</p><h3 className="mt-2 text-xl font-bold text-[#20372a]">{bono.nombre}</h3><p className="mt-1 text-sm text-[#4c6353]">{bono.modalidad}</p></div>
                  <Badge className={statusStyles[bono.estado] || "bg-slate-100 text-slate-800"}>{statuses[bono.estado] || bono.estado}</Badge>
                </div>
                <div className="mt-5 flex items-baseline justify-between"><p className="text-xs text-[#4f6755]">Sesiones disponibles</p><p className="text-2xl font-bold text-[#244b33]">{remaining}<span className="text-sm font-normal text-[#587260]"> / {bono.sesiones_totales}</span></p></div>
                <div className="mt-2 h-3 overflow-hidden rounded-full bg-[#dce7d7]"><div className="h-full rounded-full bg-[#41684b]" style={{ width: `${fraction}%` }} /></div>
                <p className="mt-2 text-xs text-[#526c58]">{bono.sesiones_consumidas} consumidas · {remaining} disponibles</p>
                <p className="mt-4 text-sm text-[#47634b]">Vigencia: {date(bono.fecha_inicio)} – {date(bono.fecha_fin)}</p>
                <div className="mt-4"><DescontarSesionButton bonoId={bono.id} bonoNombre={bono.nombre} clienteNombre={bono.clientes?.nombre || "Cliente asignado"} consumidas={bono.sesiones_consumidas} totales={bono.sesiones_totales} estado={bono.estado} onSuccess={load} /></div>
                <Link className="mt-5 inline-flex min-h-11 items-center font-semibold text-[#255633] underline-offset-4 hover:underline" href={`/clientes/${encodeURIComponent(bono.cliente_id)}`}>Consultar cliente</Link>
              </CardContent></Card>;
            })}</div>}
      </div>
    </AppSidebar>
  );
}
function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: number }) {
  return <Card className="rounded-[25px] border-[#c0d7b8] bg-[#f4fbf0] shadow-[0_15px_24px_-11px_rgba(24,56,29,0.25)]"><CardContent className="flex items-center gap-4 p-5"><div className="grid h-12 w-12 place-items-center rounded-2xl bg-[#ddefcb] text-[#24543a]">{icon}</div><div><p className="text-sm text-[#506550]">{label}</p><p className="mt-1 text-2xl font-bold text-[#244b31]">{value}</p></div></CardContent></Card>;
}
