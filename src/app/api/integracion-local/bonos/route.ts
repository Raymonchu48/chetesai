import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

// Dedicated server-to-server bridge. It is intentionally disabled until the
// operator installs a random CHETESAI_LOCAL_SYNC_TOKEN in Vercel Environment.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MODES = new Set(["personal", "grupo", "mixto", "otro"]);
const STATES = new Set(["activo", "cancelado"]);
type OnlineBono = {
  id: string; cliente_id: string; nombre: string; modalidad: string;
  sesiones_totales: number; sesiones_consumidas: number; fecha_inicio: string;
  fecha_fin: string; estado: string; updated_at: string;
};
type Payload = Pick<OnlineBono, "id" | "cliente_id" | "nombre" | "modalidad" | "sesiones_totales" | "fecha_inicio" | "fecha_fin">;
type Desired = Payload & { estado_gestion?: "activo" | "cancelado" };
type Change = Desired & { version_remota: string };
const PUBLIC_FIELDS = "id,cliente_id,nombre,modalidad,sesiones_totales,sesiones_consumidas,fecha_inicio,fecha_fin,estado,updated_at";
const noCache = { "Cache-Control": "no-store" };

function authorized(request: NextRequest): boolean {
  const expected = process.env.CHETESAI_LOCAL_SYNC_TOKEN || "";
  const header = request.headers.get("authorization") || "";
  if (expected.length < 48 || expected.length > 256 || !header.startsWith("Bearer ")) return false;
  const presented = header.slice(7);
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(presented).digest();
  return timingSafeEqual(a, b) && presented.length === expected.length;
}
function gate(request: NextRequest) {
  if (!process.env.CHETESAI_LOCAL_SYNC_TOKEN || process.env.CHETESAI_LOCAL_SYNC_TOKEN.length < 48) {
    return NextResponse.json({ ok: false, error: "Conector pendiente de configuración" }, { status: 503, headers: noCache });
  }
  if (!authorized(request)) return NextResponse.json({ ok: false, error: "No autorizado" }, { status: 401, headers: noCache });
  return null;
}
function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const d = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
function validPayload(data: unknown, update = false): data is Change {
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const v = data as Partial<Change>;
  if (!(typeof v.id === "string" && UUID.test(v.id)
    && typeof v.cliente_id === "string" && UUID.test(v.cliente_id)
    && typeof v.nombre === "string" && v.nombre.trim() === v.nombre && v.nombre.length >= 3 && v.nombre.length <= 80
    && !/[\x00-\x1f]/.test(v.nombre)
    && typeof v.modalidad === "string" && MODES.has(v.modalidad)
    && Number.isInteger(v.sesiones_totales) && (v.sesiones_totales || 0) >= 1 && (v.sesiones_totales || 0) <= 1000
    && validDate(v.fecha_inicio) && validDate(v.fecha_fin)
    && v.fecha_fin >= v.fecha_inicio
    && new Date(v.fecha_fin).getTime() - new Date(v.fecha_inicio).getTime() <= 1095 * 86400000
    && (!v.estado_gestion || STATES.has(v.estado_gestion))
    && Object.keys(v).every(key => ["id", "cliente_id", "nombre", "modalidad", "sesiones_totales", "fecha_inicio", "fecha_fin", "estado_gestion", ...(update ? ["version_remota"] : [])].includes(key)))) return false;
  return !update || (typeof v.version_remota === "string"
    && v.version_remota.length >= 20 && v.version_remota.length <= 48
    && !Number.isNaN(Date.parse(v.version_remota)));
}
function todayMadrid(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date());
}
function calculateStatus(v: Desired, consumed: number): string {
  if (v.estado_gestion === "cancelado") return "cancelado";
  const today = todayMadrid();
  if (v.fecha_inicio > today) return "programado";
  if (v.fecha_fin < today) return "vencido";
  return consumed >= v.sesiones_totales ? "agotado" : "activo";
}

const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
async function service<T>(path: string, init?: RequestInit): Promise<T> {
  if (!base || !serviceKey) throw new Error("backend-not-configured");
  const response = await fetch(`${base}/rest/v1/${path}`, {
    ...init, headers: {
      apikey: serviceKey, Authorization: `Bearer ${serviceKey}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    }, cache: "no-store",
  });
  if (!response.ok) throw new Error("backend-failed");
  const text = await response.text();
  return (text ? JSON.parse(text) : null) as T;
}
async function findBonus(id: string): Promise<OnlineBono | undefined> {
  const rows = await service<OnlineBono[]>(`bonos_cliente?id=eq.${encodeURIComponent(id)}&select=${PUBLIC_FIELDS}&limit=1`);
  return rows[0];
}
function operationalMatch(a: OnlineBono, b: Desired): boolean {
  return a.id === b.id && a.cliente_id === b.cliente_id
    && a.nombre === b.nombre && a.modalidad === b.modalidad
    && a.sesiones_totales === b.sesiones_totales
    && a.fecha_inicio === b.fecha_inicio && a.fecha_fin === b.fecha_fin;
}
function stateMatch(a: OnlineBono, b: Desired): boolean {
  return b.estado_gestion === "cancelado" ? a.estado === "cancelado" : a.estado !== "cancelado";
}
export async function GET(request: NextRequest) {
  const error = gate(request);
  if (error) return error;
  const id = request.nextUrl.searchParams.get("id") || "";
  if (!UUID.test(id)) return NextResponse.json({ ok: false, error: "ID incorrecto" }, { status: 400, headers: noCache });
  try {
    const bono = await findBonus(id);
    return bono ? NextResponse.json({ ok: true, bono }, { headers: noCache })
      : NextResponse.json({ ok: false, error: "No existe ese bono" }, { status: 404, headers: noCache });
  } catch {
    return NextResponse.json({ ok: false, error: "No se pudo consultar la sincronización" }, { status: 502, headers: noCache });
  }
}
export async function POST(request: NextRequest) {
  const error = gate(request);
  if (error) return error;
  if (!request.headers.get("content-type")?.startsWith("application/json") ||
      Number(request.headers.get("content-length") || 0) > 8192) {
    return NextResponse.json({ ok: false, error: "Formato no permitido" }, { status: 415, headers: noCache });
  }
  let payload: unknown;
  try { payload = await request.json(); } catch { payload = null; }
  if (!validPayload(payload)) return NextResponse.json({ ok: false, error: "Bono no válido" }, { status: 400, headers: noCache });
  const data = payload as Desired;
  try {
    const existing = await findBonus(data.id);
    if (existing) return operationalMatch(existing, data) && stateMatch(existing, data)
      ? NextResponse.json({ ok: true, bono: existing, duplicado: true }, { headers: noCache })
      : NextResponse.json({ ok: false, error: "Conflicto de identificador" }, { status: 409, headers: noCache });
    const clients = await service<Array<{ id: string }>>(`clientes?id=eq.${encodeURIComponent(data.cliente_id)}&select=id&limit=1`);
    if (!clients[0]) return NextResponse.json({ ok: false, error: "Cliente desconocido" }, { status: 404, headers: noCache });

    const created = await service<OnlineBono[]>("bonos_cliente?select=" + PUBLIC_FIELDS, {
      method: "POST", headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        id: data.id, cliente_id: data.cliente_id, nombre: data.nombre.trim(),
        modalidad: data.modalidad, sesiones_totales: data.sesiones_totales,
        sesiones_consumidas: 0, fecha_inicio: data.fecha_inicio, fecha_fin: data.fecha_fin,
        estado: calculateStatus(data, 0),
        precio_eur: 0, renovacion_automatica: false, notas: null, created_by: null,
      }),
    });
    const bono = created[0];
    if (!bono || bono.id !== data.id) throw new Error("no-created-bonus");
    return NextResponse.json({ ok: true, bono, duplicado: false }, { status: 201, headers: noCache });
  } catch {
    return NextResponse.json({ ok: false, error: "No se pudo completar la publicación" }, { status: 502, headers: noCache });
  }
}

export async function PATCH(request: NextRequest) {
  const error = gate(request);
  if (error) return error;
  if (!request.headers.get("content-type")?.startsWith("application/json") ||
      Number(request.headers.get("content-length") || 0) > 8192) {
    return NextResponse.json({ ok: false, error: "Formato no permitido" }, { status: 415, headers: noCache });
  }
  let payload: unknown;
  try { payload = await request.json(); } catch { payload = null; }
  if (!validPayload(payload, true))
    return NextResponse.json({ ok: false, error: "Modificación no válida" }, { status: 400, headers: noCache });
  const data = payload as Change;
  try {
    const existing = await findBonus(data.id);
    if (!existing)
      return NextResponse.json({ ok: false, error: "Bono no encontrado" }, { status: 404, headers: noCache });
    // The local bridge is not allowed to reassign clients or write consumption.
    if (existing.cliente_id !== data.cliente_id || existing.sesiones_consumidas > data.sesiones_totales)
      return NextResponse.json({ ok: false, error: "Cambio incompatible con cliente o sesiones consumidas" }, { status: 409, headers: noCache });
    if (operationalMatch(existing, data) && stateMatch(existing, data))
      return NextResponse.json({ ok: true, bono: existing, duplicado: true }, { headers: noCache });
    if (existing.updated_at !== data.version_remota)
      return NextResponse.json({ ok: false, error: "Versión online desactualizada" }, { status: 409, headers: noCache });
    // PostgREST atomically compares the revision and consumed count.
    // The service-role key remains server-only. Never patch financial fields.
    const filter = "id=eq." + encodeURIComponent(data.id)
      + "&cliente_id=eq." + encodeURIComponent(data.cliente_id)
      + "&updated_at=eq." + encodeURIComponent(data.version_remota)
      + "&sesiones_consumidas=eq." + existing.sesiones_consumidas
      + "&created_by=is.null&precio_eur=eq.0";
    const updated = await service<OnlineBono[]>("bonos_cliente?" + filter + "&select=" + PUBLIC_FIELDS, {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({
        nombre: data.nombre, modalidad: data.modalidad,
        sesiones_totales: data.sesiones_totales, fecha_inicio: data.fecha_inicio,
        fecha_fin: data.fecha_fin, estado: calculateStatus(data, existing.sesiones_consumidas),
      }),
    });
    const bono = updated[0];
    return bono ? NextResponse.json({ ok: true, bono, actualizado: true }, { headers: noCache })
      : NextResponse.json({ ok: false, error: "Conflicto: la web cambió durante la operación" }, { status: 409, headers: noCache });
  } catch {
    return NextResponse.json({ ok: false, error: "No se pudo completar la modificación" }, { status: 502, headers: noCache });
  }
}


// v0.5 "solo subida": the Windows client never requests or receives web records.
// Existing GET / POST / PATCH remain for backwards compatibility with v0.4.
// Only an acknowledgement without customer or consumption data is sent back.
type PushRequest = Desired & { base_operativa?: Desired };
type ManagedBonus = OnlineBono & { created_by: string | null; precio_eur: number };

function validPushRequest(value: unknown): value is PushRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  if (!Object.keys(obj).every(k => [
    "id", "cliente_id", "nombre", "modalidad", "sesiones_totales",
    "fecha_inicio", "fecha_fin", "estado_gestion", "base_operativa",
  ].includes(k))) return false;
  if (obj.estado_gestion !== "activo" && obj.estado_gestion !== "cancelado") return false;
  const { base_operativa, ...desired } = obj;
  if (!validPayload(desired)) return false;
  if (base_operativa !== undefined) {
    if (!validPayload(base_operativa)) return false;
    const base = base_operativa as Desired;
    if (base.estado_gestion !== "activo" && base.estado_gestion !== "cancelado") return false;
    if (base.id !== obj.id || base.cliente_id !== obj.cliente_id) return false;
  }
  return true;
}
function serverAck(result: "creado" | "actualizado" | "sin_cambios") {
  return NextResponse.json({ ok: true, resultado: result }, { headers: noCache });
}
function conflict() {
  return NextResponse.json({ ok: false, error: "Conflicto de bono; no se ha modificado la web" },
    { status: 409, headers: noCache });
}
async function findManagedBonus(id: string): Promise<ManagedBonus | undefined> {
  const rows = await service<ManagedBonus[]>(
    "bonos_cliente?id=eq." + encodeURIComponent(id) +
    "&select=" + PUBLIC_FIELDS + ",created_by,precio_eur&limit=1"
  );
  return rows[0];
}
export async function PUT(request: NextRequest) {
  const denied = gate(request);
  if (denied) return denied;
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return NextResponse.json({ ok: false, error: "Formato no permitido" }, { status: 415, headers: noCache });
  let input: unknown;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 8192)
      return NextResponse.json({ ok: false, error: "Solicitud demasiado grande" }, { status: 413, headers: noCache });
    input = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: false, error: "JSON no válido" }, { status: 400, headers: noCache });
  }
  if (!validPushRequest(input))
    return NextResponse.json({ ok: false, error: "Datos operativos no válidos" }, { status: 400, headers: noCache });
  const { base_operativa: baseline, ...data } = input as PushRequest;
  try {
    const previous = await findManagedBonus(data.id);
    if (!previous) {
      // If the web record was previously published but has since been deleted,
      // never recreate it: local baseline proves this is an update, not a creation.
      if (baseline) return conflict();
      const clients = await service<Array<{ id: string }>>(
        "clientes?id=eq." + encodeURIComponent(data.cliente_id) + "&select=id&limit=1"
      );
      if (!clients[0])
        return NextResponse.json({ ok: false, error: "Cliente desconocido" }, { status: 404, headers: noCache });
      const created = await service<OnlineBono[]>("bonos_cliente?select=id", {
        method: "POST", headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          id: data.id, cliente_id: data.cliente_id, nombre: data.nombre,
          modalidad: data.modalidad, sesiones_totales: data.sesiones_totales,
          sesiones_consumidas: 0, fecha_inicio: data.fecha_inicio,
          fecha_fin: data.fecha_fin, estado: calculateStatus(data, 0),
          precio_eur: 0, renovacion_automatica: false, notas: null, created_by: null,
        }),
      });
      return created[0]?.id === data.id ? serverAck("creado") : conflict();
    }
    // Never edit legacy financial records or bonuses created by users on the web.
    if (previous.created_by !== null || Number(previous.precio_eur) !== 0 ||
        previous.cliente_id !== data.cliente_id) return conflict();
    if (operationalMatch(previous, data) && stateMatch(previous, data))
      return serverAck("sin_cambios");
    if (!baseline || !operationalMatch(previous, baseline) || !stateMatch(previous, baseline) ||
        previous.sesiones_consumidas > data.sesiones_totales) return conflict();
    // Optimistic, atomic WHERE guard prevents overwriting concurrent consumption.
    const filter = "id=eq." + encodeURIComponent(data.id)
      + "&cliente_id=eq." + encodeURIComponent(data.cliente_id)
      + "&updated_at=eq." + encodeURIComponent(previous.updated_at)
      + "&sesiones_consumidas=eq." + previous.sesiones_consumidas
      + "&created_by=is.null&precio_eur=eq.0";
    const updated = await service<Array<{ id: string }>>(
      "bonos_cliente?" + filter + "&select=id", {
        method: "PATCH", headers: { Prefer: "return=representation" },
        body: JSON.stringify({
          nombre: data.nombre, modalidad: data.modalidad, sesiones_totales: data.sesiones_totales,
          fecha_inicio: data.fecha_inicio, fecha_fin: data.fecha_fin,
          estado: calculateStatus(data, previous.sesiones_consumidas),
        }),
      }
    );
    return updated[0]?.id === data.id ? serverAck("actualizado") : conflict();
  } catch {
    // No remote database values, headers or query strings are returned to Windows.
    return NextResponse.json({ ok: false, error: "No se pudo completar el envío" },
      { status: 502, headers: noCache });
  }
}
