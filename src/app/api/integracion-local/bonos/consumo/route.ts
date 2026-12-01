import { createHash, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";

// Windows -> Vercel only. Exactly one manual session per idempotency UUID.
// The response never includes personal data, counters, balances or history.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const noCache = { "Cache-Control": "no-store" };

type RequestBody = { operacion_id: string; bono_id: string; consumidas_antes: number };

function accepted(request: NextRequest): boolean {
  const expected = process.env.CHETESAI_LOCAL_SYNC_TOKEN || "";
  const authorization = request.headers.get("authorization") || "";
  if (expected.length < 48 || expected.length > 256 || !authorization.startsWith("Bearer ")) return false;
  const supplied = authorization.slice(7);
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(supplied).digest();
  return supplied.length === expected.length && timingSafeEqual(a, b);
}

function validate(v: unknown): v is RequestBody {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const b = v as Partial<RequestBody>;
  return Object.keys(v).length === 3
    && Object.keys(v).every(k => ["operacion_id", "bono_id", "consumidas_antes"].includes(k))
    && typeof b.operacion_id === "string" && UUID.test(b.operacion_id)
    && typeof b.bono_id === "string" && UUID.test(b.bono_id)
    && Number.isInteger(b.consumidas_antes)
    && (b.consumidas_antes ?? -1) >= 0
    && (b.consumidas_antes ?? -1) <= 999;
}
function failure(status: number, error: string) {
  return NextResponse.json({ ok: false, error }, { status, headers: noCache });
}

export async function POST(request: NextRequest) {
  const token = process.env.CHETESAI_LOCAL_SYNC_TOKEN;
  if (!token || token.length < 48 || token.length > 256) return failure(503, "Conector no configurado");
  if (!accepted(request)) return failure(401, "No autorizado");
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return failure(415, "Tipo de contenido no permitido");

  let body: unknown;
  try {
    const raw = await request.text();
    if (Buffer.byteLength(raw, "utf8") > 2048) return failure(413, "Solicitud demasiado grande");
    body = JSON.parse(raw);
  } catch {
    return failure(400, "JSON no válido");
  }
  if (!validate(body)) return failure(400, "Operación no válida");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !url.startsWith("https://") || !serviceKey) return failure(503, "Servicio no configurado");

  try {
    const response = await fetch(url + "/rest/v1/rpc/registrar_consumo_manual_local", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "apikey": serviceKey,
        "Authorization": "Bearer " + serviceKey,
        "Cache-Control": "no-store",
      },
      body: JSON.stringify({
        p_operacion_id: body.operacion_id,
        p_bono_id: body.bono_id,
        p_consumidas_antes: body.consumidas_antes,
      }),
      cache: "no-store",
    });
    if (!response.ok) {
      // Only public error categories. Never forward DB rows, SQL errors or totals.
      const detail = await response.text();
      if (["saldo_desactualizado", "bono_no_consumible", "bono_no_local", "id_conflict"].some(marker => detail.includes(marker)))
        return failure(409, "Saldo cambiado, bono no apto o operación duplicada; no se ha descontado");
      if (detail.includes("bonus_not_found")) return failure(404, "Bono no encontrado");
      return failure(502, "No se pudo registrar la sesión");
    }
    const result: unknown = await response.json();
    if (result !== "registrada" && result !== "ya_registrada") return failure(502, "Confirmación desconocida");
    return NextResponse.json({ ok: true, resultado: result }, { headers: noCache });
  } catch {
    return failure(502, "Servicio de consumo no disponible");
  }
}
