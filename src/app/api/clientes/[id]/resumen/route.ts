import { NextRequest, NextResponse } from "next/server";
import { supabaseRest } from "../../../../../../lib/supabase-rest";
import { professionalBonusScope, canConsultClient, UUID_RE, accessErrorResult } from "@/lib/professional-bonus-access";

type Row = Record<string, unknown>;

function statusFor(error: unknown) {
  const message = error instanceof Error ? error.message : "Error al cargar el espacio del cliente";
  return { message, status: message.includes("no encontrado") ? 404 : 500 };
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!UUID_RE.test(id)) return NextResponse.json({ ok: false, error: "Cliente no válido" }, { status: 400 });
    const scope = await professionalBonusScope();
    if (!canConsultClient(scope, id)) {
      return NextResponse.json({ ok: false, error: "Cliente no asignado" }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    const encoded = encodeURIComponent(id);
    const today = new Date().toISOString().slice(0, 10);
    const sevenDaysAgo = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);

    const [clients, nutritionPlans, routineAssignments, measurements, habits, habitRecords, sessions, bonuses] = await Promise.all([
      supabaseRest<Row[]>(`clientes?id=eq.${encoded}&select=*&limit=1`),
      supabaseRest<Row[]>(`planes_nutricionales?cliente_id=eq.${encoded}&estado=in.(activo,borrador)&select=id,nombre,estado,objetivo,calorias_objetivo,proteinas_g,carbohidratos_g,grasas_g,agua_ml,fecha_inicio,fecha_fin,updated_at&order=created_at.desc,id.desc`),
      supabaseRest<Row[]>(`cliente_rutinas?cliente_id=eq.${encoded}&estado=eq.activa&select=id,rutina_id,fecha_inicio,fecha_fin,estado,progreso,notas,rutinas(id,nombre,objetivo,nivel,dias_semana,duracion_semanas,duracion_sesion_minutos)&order=updated_at.desc&limit=1`),
      supabaseRest<Row[]>(`mediciones_corporales?cliente_id=eq.${encoded}&select=id,fecha,peso_kg,grasa_corporal_pct,masa_muscular_kg,cintura_cm,notas_profesional&order=fecha.desc&limit=12`),
      supabaseRest<Row[]>(`habitos_cliente?cliente_id=eq.${encoded}&activo=eq.true&select=id,nombre,categoria,tipo_registro,objetivo_valor,unidad&order=created_at.asc`),
      supabaseRest<Row[]>(`registros_habitos?cliente_id=eq.${encoded}&fecha=gte.${sevenDaysAgo}&select=id,habito_id,fecha,completado,valor&order=fecha.desc`),
      supabaseRest<Row[]>(`sesiones_agenda?cliente_id=eq.${encoded}&select=id,titulo,inicio_at,duracion_minutos,tipo_sesion,estado,modalidad,ubicacion&order=inicio_at.desc&limit=20`),
      supabaseRest<Row[]>(`bonos_cliente?cliente_id=eq.${encoded}&select=id,nombre,modalidad,sesiones_totales,sesiones_consumidas,fecha_inicio,fecha_fin,estado,renovacion_automatica&order=fecha_inicio.desc&limit=30`),
    ]);

    const client = clients[0];
    if (!client) throw new Error("Cliente no encontrado");

    const completedRecords = habitRecords.filter((record) => record.completado === true).length;
    const possibleRecords = habits.length * 7;
    const adherence = possibleRecords ? Math.min(100, Math.round((completedRecords / possibleRecords) * 100)) : 0;
    const upcomingSessions = sessions
      .filter((session) => String(session.inicio_at || "") >= `${today}T00:00:00` && session.estado !== "cancelada")
      .sort((a, b) => String(a.inicio_at).localeCompare(String(b.inicio_at)));

    return NextResponse.json({
      ok: true,
      data: {
        cliente: { ...client, _id: client.id },
        plan_nutricional: nutritionPlans.find((plan) => plan.estado === "activo") || null,
        planes_nutricionales: nutritionPlans,
        rutina_activa: routineAssignments[0] || null,
        mediciones: measurements,
        habitos: habits,
        registros_habitos: habitRecords,
        adherencia_7_dias: adherence,
        sesiones: sessions,
        proximas_sesiones: upcomingSessions.slice(0, 5),
        bonos: bonuses,
      },
    });
  } catch (error) {
    const access = accessErrorResult(error);
    const result = statusFor(error);
    return NextResponse.json({ ok: false, error: access.status !== 500 ? access.message : result.message }, { status: access.status !== 500 ? access.status : result.status, headers: { "Cache-Control": "no-store" } });
  }
}
