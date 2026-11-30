import { NextResponse } from "next/server";

// Chetesaí Online is read-only for financial administration.
// New grants, cancellations, renewals, payments and reports live on the
// operator's encrypted Windows installation; only the private sync bridge
// creates operational bonuses. Never re-enable writes on this route.
const noStore = { "Cache-Control": "no-store" };
function localOnly() {
  return NextResponse.json(
    { ok: false, error: "Gestión económica y asignación de bonos disponibles únicamente en Chetesaí Gestión Local" },
    { status: 403, headers: noStore }
  );
}
export async function PATCH() { return localOnly(); }
export async function DELETE() { return localOnly(); }
