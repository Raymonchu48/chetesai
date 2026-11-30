import { NextResponse } from "next/server";
import { professionalBonusScope, financeService, accessErrorResult } from "@/lib/professional-bonus-access";

type Client = { id: string; nombre: string; estado: string };
type Session = {
  id: string; cliente_id: string; titulo: string; inicio_at: string;
  duracion_minutos: number; tipo_sesion: string; estado: string; modalidad: string;
  clientes: { id: string; nombre: string } | null;
};
type RequestRow = {
  id: string; nombre: string; estado: string; created_at: string;
  fecha_preferida: string | null; franja_horaria: string | null;
};
type Bonus = {
  id: string; cliente_id: string; nombre: string; estado: string;
  sesiones_totales: number; sesiones_consumidas: number; fecha_fin: string;
  created_at: string; clientes: { id: string; nombre: string } | null;
};
type Alert = { id: string; tipo: "coaching" | "solicitud" | "agenda" | "bono";
  nivel: "critico" | "aviso" | "info"; titulo: string; detalle: string; href: string };
type Activity = { id: string; tipo: "sesion" | "solicitud" | "bono";
  titulo: string; detalle: string; fecha: string; href: string };

function todayMadrid() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid",
    year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function dateMadrid(value: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid",
    year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
}
function daysLater(day: string, count: number) {
  const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}
function daysBetween(from: string, to: string) {
  return Math.round((new Date(`${to}T12:00:00Z`).getTime() -
    new Date(`${from}T12:00:00Z`).getTime()) / 86400000);
}
export async function GET() {
  try {
    const scope = await professionalBonusScope();
    const today = todayMadrid();
    const weekEnd = daysLater(today, 7);
    const filter = scope.role === "profesional" ? `in.(${scope.clientIds.join(",")})` : "";
    const hasClients = scope.role === "administrador" || scope.clientIds.length > 0;
    const [clients, sessions, bonuses, nutritionPlans, routines] = hasClients
      ? await Promise.all([
          financeService<Client[]>(`clientes?select=id,nombre,estado&order=created_at.desc&limit=5000${filter ? `&id=${filter}` : ""}`),
          financeService<Session[]>(`sesiones_agenda?select=id,cliente_id,titulo,inicio_at,duracion_minutos,tipo_sesion,estado,modalidad,clientes(id,nombre)&order=inicio_at.asc&limit=5000${filter ? `&cliente_id=${filter}` : ""}`),
          financeService<Bonus[]>(`bonos_cliente?select=id,cliente_id,nombre,estado,sesiones_totales,sesiones_consumidas,fecha_fin,created_at,clientes(id,nombre)&order=created_at.desc&limit=5000${filter ? `&cliente_id=${filter}` : ""}`),
          financeService<Array<{ cliente_id: string }>>(`planes_nutricionales?estado=eq.activo&select=cliente_id&limit=5000${filter ? `&cliente_id=${filter}` : ""}`),
          financeService<Array<{ cliente_id: string }>>(`cliente_rutinas?estado=eq.activa&select=cliente_id&limit=5000${filter ? `&cliente_id=${filter}` : ""}`),
        ])
      : [[], [], [], [], []] as [Client[], Session[], Bonus[], Array<{ cliente_id: string }>, Array<{ cliente_id: string }>];
    const requests = scope.role === "administrador"
      ? await financeService<RequestRow[]>("solicitudes_reserva?select=id,nombre,estado,created_at,fecha_preferida,franja_horaria&order=created_at.desc&limit=2000")
      : [];
    const activeClients = clients.filter(c => c.estado === "activo");
    const clientsWithNutrition = new Set(nutritionPlans.map(p => p.cliente_id));
    const clientsWithRoutine = new Set(routines.map(p => p.cliente_id));
    const withoutNutrition = activeClients.filter(c => !clientsWithNutrition.has(c.id));
    const withoutRoutine = activeClients.filter(c => !clientsWithRoutine.has(c.id));
    const newRequests = requests.filter(r => r.estado === "nueva");
    const pendingSessions = sessions.filter(s => s.estado === "pendiente");
    const sessionsToday = sessions.filter(s => dateMadrid(s.inicio_at) === today && s.estado !== "cancelada");
    const weekSessions = sessions.filter(s => {
      const d = dateMadrid(s.inicio_at);
      return d >= today && d <= weekEnd && s.estado !== "cancelada";
    });
    const activeBonuses = bonuses.filter(b => b.estado === "activo");
    const availableSessions = activeBonuses.reduce((acc,b) => acc + Math.max(0,b.sesiones_totales-b.sesiones_consumidas),0);
    const alerts: Alert[] = [];
    for (const client of withoutNutrition.slice(0,3)) alerts.push({
      id: `coaching-nutricion-${client.id}`, tipo: "coaching", nivel: "aviso",
      titulo: "Cliente sin plan nutricional", detalle: `${client.nombre} · configura su planificación`,
      href: `/clientes/${client.id}`,
    });
    for (const client of withoutRoutine.slice(0,3)) alerts.push({
      id: `coaching-rutina-${client.id}`, tipo: "coaching", nivel: "aviso",
      titulo: "Cliente sin rutina activa", detalle: `${client.nombre} · asigna su entrenamiento`,
      href: `/clientes/${client.id}`,
    });
    for (const request of newRequests.slice(0,4)) alerts.push({
      id: `solicitud-${request.id}`, tipo: "solicitud", nivel: "aviso",
      titulo: "Nueva solicitud de valoración",
      detalle: `${request.nombre} · ${request.fecha_preferida || "fecha por concretar"}${request.franja_horaria ? ` · ${request.franja_horaria}` : ""}`,
      href: "/sesiones",
    });
    for (const session of pendingSessions.slice(0,4)) alerts.push({
      id: `agenda-${session.id}`, tipo: "agenda", nivel: "aviso",
      titulo: "Cita pendiente de confirmar",
      detalle: `${session.clientes?.nombre || "Cliente"} · ${session.titulo}`, href: "/sesiones",
    });
    for (const bonus of activeBonuses) {
      const remaining = Math.max(0,bonus.sesiones_totales-bonus.sesiones_consumidas);
      const days = daysBetween(today,bonus.fecha_fin);
      if (remaining <= 2 || (days >= 0 && days <= 7)) alerts.push({
        id: `bono-${bonus.id}`, tipo: "bono",
        nivel: remaining===0 || days<=2 ? "critico" : "aviso",
        titulo: remaining <= 2 ? (remaining===0 ? "Bono agotado" : `Bono con ${remaining} sesiones`) :
          (days===0 ? "Bono vence hoy" : `Bono vence en ${days} días`),
        detalle: `${bonus.clientes?.nombre || "Cliente"} · ${bonus.nombre}`, href: "/pagos",
      });
    }
    const priority = { critico: 0, aviso: 1, info: 2 };
    alerts.sort((a,b) => priority[a.nivel]-priority[b.nivel]);
    const upcoming = weekSessions.filter(s => new Date(s.inicio_at).getTime()>=Date.now())
      .sort((a,b)=>a.inicio_at.localeCompare(b.inicio_at)).slice(0,6)
      .map(s=>({ id:s.id,titulo:s.titulo,cliente:s.clientes?.nombre || "Cliente",inicio_at:s.inicio_at,
        duracion_minutos:s.duracion_minutos,estado:s.estado,modalidad:s.modalidad }));
    const activity: Activity[] = [
      ...sessions.filter(s=>s.estado==="realizada").map(s=>({
        id:`sesion-${s.id}`,tipo:"sesion" as const,titulo:"Sesión realizada",
        detalle:`${s.clientes?.nombre || "Cliente"} · ${s.titulo}`,fecha:s.inicio_at,href:"/sesiones"
      })),
      ...requests.map(r=>({id:`solicitud-${r.id}`,tipo:"solicitud" as const,
        titulo:"Solicitud recibida",detalle:r.nombre,fecha:r.created_at,href:"/sesiones"})),
      ...bonuses.map(b=>({id:`bono-${b.id}`,tipo:"bono" as const,
        titulo:b.estado==="programado" ? "Bono programado" : "Bono sincronizado",
        detalle:`${b.clientes?.nombre || "Cliente"} · ${b.nombre}`,fecha:b.created_at,href:"/pagos"})),
    ].sort((a,b)=>b.fecha.localeCompare(a.fecha)).slice(0,8);
    return NextResponse.json({ok:true,data:{
      fecha:today,
      resumen:{
        clientes_total:clients.length,clientes_activos:activeClients.length,
        clientes_potenciales:clients.filter(c=>c.estado==="prueba").length,
        clientes_sin_nutricion:withoutNutrition.length,clientes_sin_rutina:withoutRoutine.length,
        sesiones_hoy:sessionsToday.length,proximos_siete_dias:weekSessions.length,
        citas_pendientes:pendingSessions.length,solicitudes_nuevas:newRequests.length,
        bonos_activos:activeBonuses.length,sesiones_disponibles:availableSessions,
        alertas_activas:alerts.length,
      },
      proximas_sesiones:upcoming,alertas:alerts.slice(0,10),actividad:activity,
    }},{headers:{"Cache-Control":"no-store"}});
  } catch(error) {
    const {status,message}=accessErrorResult(error);
    return NextResponse.json({ok:false,error:message},{status,headers:{"Cache-Control":"no-store"}});
  }
}
