import "server-only";
import { cookies } from "next/headers";

const URL_BASE = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export class ProfessionalAccessError extends Error {
  constructor(message: string, public readonly status = 403) { super(message); }
}
export type ProfessionalScope = {
  userId: string; role: "administrador" | "profesional"; clientIds: string[];
};
export async function financeService<T>(path: string, init?: RequestInit): Promise<T> {
  if (!URL_BASE || !SERVICE) throw new ProfessionalAccessError("Servicio no configurado", 503);
  const response = await fetch(`${URL_BASE}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: SERVICE, Authorization: `Bearer ${SERVICE}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
    cache: "no-store",
  });
  if (!response.ok) throw new Error("No se pudieron consultar los bonos");
  const raw = await response.text();
  return (raw ? JSON.parse(raw) : null) as T;
}
export async function professionalBonusScope(): Promise<ProfessionalScope> {
  if (!URL_BASE || !ANON || !SERVICE) throw new ProfessionalAccessError("Servicio no configurado", 503);
  const token = (await cookies()).get("chetesai_access_token")?.value;
  if (!token) throw new ProfessionalAccessError("No autenticado", 401);
  const auth = await fetch(`${URL_BASE}/auth/v1/user`, {
    headers: { apikey: ANON, Authorization: `Bearer ${token}` }, cache: "no-store",
  });
  if (!auth.ok) throw new ProfessionalAccessError("Sesión no válida", 401);
  const user = await auth.json() as { id?: string };
  if (!user.id || !UUID_RE.test(user.id)) throw new ProfessionalAccessError("Sesión no válida", 401);
  const rows = await financeService<Array<{ role: string; activo: boolean }>>(
    `profiles?id=eq.${encodeURIComponent(user.id)}&select=role,activo&limit=1`
  );
  const profile = rows[0];
  if (!profile || profile.activo !== true || !["administrador", "profesional"].includes(profile.role)) {
    throw new ProfessionalAccessError("No autorizado", 403);
  }
  if (profile.role === "administrador") {
    return { userId: user.id, role: "administrador", clientIds: [] };
  }
  const assignmentRows = await financeService<Array<{ cliente_id: string }>>(
    `profesional_clientes?profesional_id=eq.${encodeURIComponent(user.id)}&activo=eq.true&select=cliente_id`
  );
  return {
    userId: user.id, role: "profesional",
    clientIds: assignmentRows.map(row => row.cliente_id).filter(id => UUID_RE.test(id)),
  };
}
export function canConsultClient(scope: ProfessionalScope, clientId: string): boolean {
  return scope.role === "administrador" || scope.clientIds.includes(clientId);
}
export function accessErrorResult(error: unknown) {
  if (error instanceof ProfessionalAccessError) return { status: error.status, message: error.message };
  return { status: 500, message: "No se pudo consultar la información autorizada" };
}
