"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import LogoutButton from "@/components/LogoutButton";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { CheckCircle2, ChevronDown, History, TicketCheck, WalletCards } from "lucide-react";
import { toast } from "sonner";

type Bono = {
  id: string;
  nombre: string;
  modalidad: string;
  sesiones_totales: number;
  sesiones_consumidas: number;
  fecha_inicio: string;
  fecha_fin: string;
  estado: string;
  renovacion_automatica: boolean;
};
type PortalData = {
  cliente: { id: string; nombre: string; email: string | null };
  bonos: Bono[];
};

const membershipStateLabels: Record<string, string> = {
  programado: "Programado",
  activo: "Activo",
  agotado: "Agotado",
  vencido: "Vencido",
  cancelado: "Cancelado",
};
const membershipStateClasses: Record<string, string> = {
  programado: "bg-violet-100 text-violet-800",
  activo: "bg-emerald-100 text-emerald-800",
  agotado: "bg-blue-100 text-blue-800",
  vencido: "bg-red-100 text-red-800",
  cancelado: "bg-slate-200 text-slate-700",
};
export default function ClientPaymentsPage() {
  const [data, setData] = useState<PortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [showHistory, setShowHistory] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/portal/pagos");
      const result = (await response.json()) as { ok: boolean; data?: PortalData; error?: string };
      if (!response.ok || !result.ok || !result.data) throw new Error(result.error || "No se pudieron cargar tus bonos");
      setData(result.data);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al cargar tus bonos");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const activeBonuses = useMemo(() => (data?.bonos || []).filter((item) => item.estado === "activo"), [data]);
  const historicalBonuses = useMemo(() => (data?.bonos || []).filter((item) => item.estado !== "activo"), [data]);
  const availableSessions = activeBonuses.reduce(
    (sum, item) => sum + Math.max(0, item.sesiones_totales - item.sesiones_consumidas),
    0
  );
  return (
    <main className="client-premium-page client-page-payments min-h-screen bg-[#f7f4ee] px-5 py-10 text-[#29312e]">
      <div className="mx-auto max-w-6xl">
        <header className="client-page-hero mb-8 flex flex-col gap-5 rounded-3xl border border-[#e7dfd3] bg-[#fffdf9] p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-bold tracking-[0.22em] text-[#c9653b]">CHETESAÍ FITNESS+</p>
            <h1 className="mt-2 flex items-center gap-3 text-3xl font-bold tracking-tight">
              <WalletCards className="h-8 w-8 text-[#46624f]" /> Mis bonos
            </h1>
            <p className="mt-2 text-sm text-[#707872]">
              {data?.cliente?.nombre ? `Hola, ${data.cliente.nombre}. Aquí puedes consultar las sesiones de tus bonos.` : "Tus bonos y sesiones disponibles."}
            </p>
          </div>
          <div className="w-full max-w-52 rounded-xl border border-[#e7dfd3] bg-white p-1 text-[#46624f] sm:w-52"><LogoutButton /></div>
        </header>

        {loading ? <p className="py-16 text-center text-[#707872]">Cargando tus bonos...</p> : !data ? null : <>
          <section className="mb-8 grid gap-4 sm:grid-cols-2">
            <Metric label="Bonos activos" value={String(activeBonuses.length)} icon={<TicketCheck className="h-5 w-5" />} />
            <Metric label="Sesiones disponibles" value={String(availableSessions)} icon={<CheckCircle2 className="h-5 w-5" />} />
          </section>

          <section className="mb-7" aria-labelledby="bonos-activos-titulo">
            <div className="mb-4">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#46624f]">Tus planes actuales</p>
              <h2 id="bonos-activos-titulo" className="mt-1 text-2xl font-bold">Bonos activos y sesiones</h2>
            </div>
            {activeBonuses.length === 0
              ? <Empty text="Ahora mismo no tienes ningún bono activo. Si tienes bonos anteriores, puedes consultarlos en el historial." />
              : <div className="grid gap-4 lg:grid-cols-2">{activeBonuses.map((bonus) => (
                  <BonusCard key={bonus.id} bonus={bonus} />
                ))}</div>}
          </section>

          <section className="mb-10" aria-label="Historial de bonos">
            <button type="button"
              aria-expanded={showHistory}
              aria-controls="historial-bonos-contenido"
              onClick={() => setShowHistory((previous) => !previous)}
              className="flex min-h-12 w-full touch-manipulation items-center justify-between gap-3 rounded-2xl border border-[#cadbc7] bg-[#f7fbf3] px-5 py-4 text-left font-semibold text-[#294b36] shadow-sm transition-colors hover:bg-[#eff7e9] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#46624f]">
              <span className="flex items-center gap-3"><History className="h-5 w-5 shrink-0" />
                Historial de bonos <span className="rounded-full bg-[#e1eddb] px-2 py-0.5 text-xs">{historicalBonuses.length}</span>
              </span>
              <ChevronDown className={"h-5 w-5 shrink-0 transition-transform " + (showHistory ? "rotate-180" : "")} />
            </button>
            {showHistory && (
              <div id="historial-bonos-contenido" className="mt-4">
                {historicalBonuses.length === 0
                  ? <Empty text="Todavía no tienes bonos anteriores." />
                  : <>
                      <p className="mb-4 text-sm text-[#66726b]">Bonos cancelados, agotados, vencidos y otros periodos. No forman parte de tus sesiones disponibles actuales.</p>
                      <div className="grid gap-4 lg:grid-cols-2">{historicalBonuses.map((bonus) => (
                        <BonusCard key={bonus.id} bonus={bonus} historical />
                      ))}</div>
                    </>}
              </div>
            )}
          </section>


        </>}
      </div>
    </main>
  );
}


function BonusCard({ bonus, historical = false }: { bonus: Bono; historical?: boolean }) {
  const remaining = Math.max(0, bonus.sesiones_totales - bonus.sesiones_consumidas);
  const percent = bonus.sesiones_totales > 0
    ? Math.min(100, Math.round((bonus.sesiones_consumidas / bonus.sesiones_totales) * 100))
    : 0;
  return (
    <Card className={historical ? "border-[#dce4d9] bg-[#fcfdfb]" : undefined}>
      <CardContent className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xl font-bold">{bonus.nombre}</h3>
              <Badge className={membershipStateClasses[bonus.estado] || "bg-slate-100 text-slate-700"}>
                {membershipStateLabels[bonus.estado] || bonus.estado}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-[#707872]">{bonus.modalidad}</p>
          </div>
          {historical
            ? <p className="text-right text-sm font-semibold text-[#46624f]">{bonus.sesiones_consumidas} de {bonus.sesiones_totales}<span className="block text-xs font-normal text-[#707872]">sesiones usadas</span></p>
            : <p className="text-2xl font-bold text-[#46624f]">{remaining}<span className="text-sm font-medium text-[#707872]"> / {bonus.sesiones_totales}</span></p>}
        </div>
        <div className="mt-5 h-3 overflow-hidden rounded-full bg-[#e8ece8]">
          <div className="h-full rounded-full bg-[#46624f]" style={{ width: percent + "%" }} />
        </div>
        <div className="mt-2 flex justify-between gap-3 text-xs text-[#707872]">
          <span>{bonus.sesiones_consumidas} consumidas</span>
          <span>{historical ? remaining + " sin utilizar" : remaining + " disponibles"}</span>
        </div>
        <p className="mt-4 text-sm text-[#707872]">
          {bonus.estado === "programado" ? "Próximo periodo" : "Vigencia"}: {formatDate(bonus.fecha_inicio)} – {formatDate(bonus.fecha_fin)}
          {bonus.renovacion_automatica ? " · Renovación automática" : ""}
        </p>
      </CardContent>
    </Card>
  );
}

function Metric({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return <Card className="client-metric-card"><CardContent className="flex items-center gap-4 p-5"><div className="grid h-11 w-11 place-items-center rounded-xl bg-[#edf3ed] text-[#46624f]">{icon}</div><div><p className="text-sm text-[#707872]">{label}</p><p className="mt-1 text-2xl font-bold text-[#46624f]">{value}</p></div></CardContent></Card>;
}
function Empty({ text }: { text: string }) { return <Card><CardContent className="py-12 text-center text-[#707872]">{text}</CardContent></Card>; }
function formatDate(value: string | null) { return value ? new Date(`${value}T00:00:00`).toLocaleDateString("es-ES") : "—"; }
