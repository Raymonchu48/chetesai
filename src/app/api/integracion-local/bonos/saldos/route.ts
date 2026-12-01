import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

// Read-only and minimal: the caller supplies the IDs it has locally; the API
// returns ONLY {id, sesiones_consumidas}. No names, payment details, profiles,
// notes, dates or session records are ever returned to the Windows application.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_IDS = 50;
const DERIVE_LABEL = "chetesai-bonos-consumo-lectura-v1";
const noCache = { "Cache-Control": "private, no-store, max-age=0" };

const error = (status: number, message: string) =>
  NextResponse.json({ ok: false, error: message }, { status, headers: noCache });

function canRead(request: NextRequest): boolean {
  const writeSecret = process.env.CHETESAI_LOCAL_SYNC_TOKEN || "";
  const auth = request.headers.get("authorization") || "";
  if (writeSecret.length < 48 || writeSecret.length > 256 || !auth.startsWith("Bearer ")) return false;
  const readOnlyKey = createHmac("sha256", writeSecret).update(DERIVE_LABEL).digest("hex");
  const supplied = auth.slice(7);
  const known = createHash("sha256").update(readOnlyKey).digest();
  const received = createHash("sha256").update(supplied).digest();
  return supplied.length === readOnlyKey.length && timingSafeEqual(known, received);
}

export async function POST(request: NextRequest) {
  const writeSecret = process.env.CHETESAI_LOCAL_SYNC_TOKEN || "";
  if (writeSecret.length < 48 || writeSecret.length > 256)
    return error(503, "Lectura de sesiones no configurada");
  if (!canRead(request)) return error(401, "Credencial de lectura no autorizada");
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return error(415, "Formato no permitido");

  let input: unknown;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 4096) return error(413, "Solicitud demasiado grande");
    input = JSON.parse(raw);
  } catch {
    return error(400, "JSON no válido");
  }
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.keys(input).length !== 1 || !Object.hasOwn(input, "ids")) {
    return error(400, "Petición no válida");
  }
  const ids = (input as { ids: unknown }).ids;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > MAX_IDS ||
      !ids.every(id => typeof id === "string" && UUID.test(id)) ||
      new Set(ids).size !== ids.length) {
    return error(400, "Identificadores no válidos");
  }

  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base?.startsWith("https://") || !serviceKey)
    return error(503, "Servicio no configurado");

  try {
    const filter = new URLSearchParams({
      select: "id,sesiones_consumidas",
      id: "in.(" + ids.join(",") + ")",
      created_by: "is.null",
      precio_eur: "eq.0",
    });
    const upstream = await fetch(base + "/rest/v1/bonos_cliente?" + filter.toString(), {
      headers: {
        apikey: serviceKey,
        Authorization: "Bearer " + serviceKey,
        Accept: "application/json",
      },
      cache: "no-store",
    });
    if (!upstream.ok) return error(502, "No se pudieron consultar los contadores");
    const rows: unknown = await upstream.json();
    if (!Array.isArray(rows) || rows.length > ids.length)
      return error(502, "Respuesta de datos inesperada");
    const requested = new Set(ids);
    const saldos: Array<{ id: string; sesiones_consumidas: number }> = [];
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row)) return error(502, "Respuesta de datos inesperada");
      const item = row as Record<string, unknown>;
      if (typeof item.id !== "string" || !requested.has(item.id)
          || !Number.isInteger(item.sesiones_consumidas)
          || (item.sesiones_consumidas as number) < 0
          || (item.sesiones_consumidas as number) > 1000)
        return error(502, "Respuesta de datos inesperada");
      saldos.push({ id: item.id, sesiones_consumidas: item.sesiones_consumidas as number });
    }
    return NextResponse.json({ ok: true, saldos }, { headers: noCache });
  } catch {
    return error(502, "Servicio de contadores no disponible");
  }
}
