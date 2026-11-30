import { NextRequest, NextResponse } from "next/server";
import {
  professionalBonusScope, financeService, canConsultClient,
  accessErrorResult, UUID_RE,
} from "@/lib/professional-bonus-access";

const noStore = { "Cache-Control": "no-store" };
type OperationalBonus = {
  id: string; cliente_id: string; nombre: string; modalidad: string;
  sesiones_totales: number; sesiones_consumidas: number;
  fecha_inicio: string; fecha_fin: string; estado: string;
  renovacion_automatica: boolean;
  clientes: { id: string; nombre: string } | null;
};
export async function GET(request: NextRequest) {
  try {
    const scope = await professionalBonusScope();
    const requestedClient = request.nextUrl.searchParams.get("cliente_id");
    if (requestedClient && !UUID_RE.test(requestedClient)) {
      return NextResponse.json({ ok: false, error: "Cliente no válido" }, { status: 400, headers: noStore });
    }
    if (requestedClient && !canConsultClient(scope, requestedClient)) {
      return NextResponse.json({ ok: false, error: "Cliente no asignado" }, { status: 403, headers: noStore });
    }
    const ids = requestedClient ? [requestedClient] : scope.clientIds;
    if (scope.role === "profesional" && ids.length === 0) {
      return NextResponse.json({ ok: true, data: { bonos: [] } }, { headers: noStore });
    }
    const filter = requestedClient
      ? `&cliente_id=eq.${encodeURIComponent(requestedClient)}`
      : scope.role === "profesional"
        ? `&cliente_id=in.(${ids.join(",")})`
        : "";
    const rows = await financeService<OperationalBonus[]>(
      "bonos_cliente?select=id,cliente_id,nombre,modalidad,sesiones_totales,sesiones_consumidas," +
      "fecha_inicio,fecha_fin,estado,renovacion_automatica,clientes(id,nombre)" +
      `&order=fecha_inicio.desc,created_at.desc${filter}`
    );
    return NextResponse.json({ ok: true, data: { bonos: rows } }, { headers: noStore });
  } catch (error) {
    const { status, message } = accessErrorResult(error);
    return NextResponse.json({ ok: false, error: message }, { status, headers: noStore });
  }
}
export async function POST() {
  // All assignments, pricing and financial management are local-only.
  return NextResponse.json({ ok: false, error: "Los bonos se asignan desde Chetesaí Gestión Local" },
    { status: 403, headers: noStore });
}
