import { NextRequest, NextResponse } from "next/server";
import {
  professionalBonusScope, financeService, canConsultClient,
  accessErrorResult, UUID_RE,
} from "@/lib/professional-bonus-access";

// Only operational consumption is allowed here. No assignments, payments,
// pricing, total-session adjustments or financial administration.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const noCache = { "Cache-Control": "private, no-store, max-age=0" };

type Body = { operacion_id: string; consumidas_antes: number; confirmacion_sin_cita: true };
type BonoRow = { id: string; cliente_id: string };

function fail(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status, headers: noCache });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Cross-site forms and requests cannot invoke this cookie-authenticated action.
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  if (origin !== new URL(request.url).origin || (fetchSite && fetchSite !== "same-origin") ||
      request.headers.get("x-chetesai-action") !== "descontar-sesion") {
    return fail(403, "Origen de la petición no autorizado");
  }
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return fail(415, "Formato no permitido");

  try {
    const scope = await professionalBonusScope();
    const { id } = await params;
    if (!UUID_RE.test(id)) return fail(400, "Identificador de bono no válido");

    let payload: unknown;
    try {
      const raw = await request.text();
      if (Buffer.byteLength(raw, "utf8") > 2048) return fail(413, "Solicitud demasiado grande");
      payload = JSON.parse(raw);
    } catch { return fail(400, "Petición JSON no válida"); }

    if (!payload || typeof payload !== "object" || Array.isArray(payload))
      return fail(400, "Solicitud no válida");
    const body = payload as Partial<Body>;
    if (Object.keys(body).length !== 3 ||
        !Object.keys(body).every(key => ["operacion_id", "consumidas_antes", "confirmacion_sin_cita"].includes(key)) ||
        typeof body.operacion_id !== "string" || !UUID_RE.test(body.operacion_id) ||
        !Number.isInteger(body.consumidas_antes) ||
        (body.consumidas_antes ?? -1) < 0 || (body.consumidas_antes ?? -1) > 999 ||
        body.confirmacion_sin_cita !== true) return fail(400, "Confirma una única sesión no registrada en Agenda");

    const bonos = await financeService<BonoRow[]>(
      "bonos_cliente?id=eq." + encodeURIComponent(id) + "&select=id,cliente_id&limit=1"
    );
    const bono = bonos[0];
    if (!bono) return fail(404, "Bono no encontrado");
    if (!canConsultClient(scope, bono.cliente_id))
      return fail(403, "No puedes descontar sesiones de un cliente no asignado");

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url?.startsWith("https://") || !key) return fail(503, "Servicio de consumo no configurado");

    const upstream = await fetch(url + "/rest/v1/rpc/registrar_consumo_manual_profesional", {
      method: "POST",
      headers: {
        apikey: key, Authorization: "Bearer " + key,
        Accept: "application/json", "Content-Type": "application/json",
      },
      body: JSON.stringify({
        p_operacion_id: body.operacion_id,
        p_bono_id: id,
        p_consumidas_antes: body.consumidas_antes,
        p_profesional_id: scope.userId,
      }),
      cache: "no-store",
    });
    if (!upstream.ok) {
      // Never return database content, SQL, prices, roles, IDs or PII to the browser.
      const raw = await upstream.text();
      if (raw.includes("professional_not_authorized")) return fail(403, "Cliente no asignado o profesional inactivo");
      if (raw.includes("bonus_not_found")) return fail(404, "Bono no encontrado");
      if (raw.includes("saldo_desactualizado")) return fail(409, "El saldo ha cambiado. Actualiza la pantalla antes de intentarlo");
      if (["bono_no_consumible", "bono_not_local", "id_conflict"].some(marker => raw.includes(marker)))
        return fail(409, "No se puede descontar este bono; revisa su estado o comprueba el historial");
      return fail(502, "No se pudo registrar la sesión");
    }
    const result: unknown = await upstream.json();
    if (result !== "registrada" && result !== "ya_registrada")
      return fail(502, "La confirmación de consumo es inesperada");
    return NextResponse.json({ ok: true, resultado: result }, { headers: noCache });
  } catch (error) {
    const { status, message } = accessErrorResult(error);
    return fail(status, message === "No se pudo consultar la información autorizada"
      ? "No se pudo completar el descuento" : message);
  }
}
