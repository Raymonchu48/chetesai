import AppSidebar from "@/components/AppSidebar";
import { ShieldCheck } from "lucide-react";

export default function FinancialReportsLocalNotice() {
  return <AppSidebar><div className="mx-auto max-w-3xl p-6 md:p-10">
    <section className="rounded-3xl border border-[#bdd7b0] bg-[#f7fcf4] p-8 shadow-[0_20px_40px_-16px_rgba(27,56,30,0.3)]">
      <ShieldCheck className="h-10 w-10 text-[#2e6040]" />
      <h1 className="mt-4 text-3xl font-bold text-[#1f392a]">Informes financieros privados</h1>
      <p className="mt-4 leading-7 text-[#46624f]">Los informes económicos, los precios y la facturación se gestionan únicamente en Chetesaí Gestión Local, en el ordenador del administrador.</p>
      <p className="mt-3 text-sm text-[#4c6551]">Esta web no permite consultar ni descargar informes financieros.</p>
    </section>
  </div></AppSidebar>;
}
