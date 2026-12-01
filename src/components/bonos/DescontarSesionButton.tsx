"use client";

import { useRef, useState } from "react";
import { MinusCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

type Props = {
  bonoId: string;
  bonoNombre: string;
  clienteNombre: string;
  consumidas: number;
  totales: number;
  estado: string;
  onSuccess: () => void | Promise<void>;
};

export default function DescontarSesionButton({
  bonoId, bonoNombre, clienteNombre, consumidas, totales, estado, onSuccess,
}: Props) {
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  // Retain the same id when the connection drops, so retrying the same
  // click cannot debit the same training twice.
  const operationRef = useRef<string | null>(null);
  const remaining = Math.max(0, totales - consumidas);
  const permitted = estado === "activo" && remaining > 0;
  async function submit() {
    if (!confirmed || !permitted || sending) return;
    if (!operationRef.current) operationRef.current = crypto.randomUUID();
    setSending(true);
    setMessage("");
    try {
      const response = await fetch("/api/bonos/" + encodeURIComponent(bonoId) + "/consumos", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Chetesai-Action": "descontar-sesion",
        },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({
          operacion_id: operationRef.current,
          consumidas_antes: consumidas,
          confirmacion_sin_cita: true,
        }),
      });
      const result = await response.json() as { ok?: boolean; resultado?: string; error?: string };
      if (!response.ok || !result.ok) {
        const errorText = result.error || "No se pudo descontar la sesión";
        setMessage(errorText);
        toast.error(errorText);
        if (response.status === 409) {
          operationRef.current = null;
          setOpen(false);
          void onSuccess(); // Reload the authoritative counter before a new operation.
        }
        return;
      }
      operationRef.current = null;
      setOpen(false);
      setConfirmed(false);
      toast.success(result.resultado === "ya_registrada"
        ? "La sesión ya había sido descontada. No se ha duplicado."
        : "Sesión descontada. El cliente y Gestión Local recibirán el saldo actualizado.");
      await onSuccess();
    } catch {
      const errorText = "No se pudo confirmar la operación. Reintenta sin cerrar esta ventana; se utilizará el mismo identificador.";
      setMessage(errorText);
      toast.error("No se pudo confirmar. Reintenta la misma operación.");
    } finally { setSending(false); }
  }
  return (
    <>
      <Button
        type="button" disabled={!permitted} onClick={() => { setMessage(""); setConfirmed(false); setOpen(true); }}
        className="min-h-12 w-full touch-manipulation rounded-xl bg-[#285b3c] px-4 font-semibold text-white hover:bg-[#1c442c] sm:w-auto"
        aria-label={"Descontar una sesión del bono " + bonoNombre + " de " + clienteNombre}
      >
        <MinusCircle className="mr-2 h-5 w-5" /> Descontar 1 sesión
      </Button>
      <Dialog open={open} onOpenChange={value => { if (!sending) { setOpen(value); setConfirmed(false); setMessage(""); } }}>
        <DialogContent className="max-w-[calc(100vw-2rem)] rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Confirmar descuento de 1 sesión</DialogTitle>
            <DialogDescription>Se registrará un consumo operativo, sin modificar precios, pagos ni sesiones contratadas.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm text-[#20372a]">
            <div className="rounded-xl border bg-[#f3f9f0] p-4">
              <p className="font-bold">{clienteNombre}</p>
              <p className="mt-1">{bonoNombre}</p>
              <p className="mt-2 font-semibold">{consumidas} consumidas · {remaining} disponibles</p>
              <p className="mt-1 text-[#48644c]">Tras confirmar: {consumidas + 1} consumidas · {remaining - 1} disponibles</p>
            </div>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-950">
              <input
                type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)}
                className="mt-1 h-5 w-5 shrink-0 accent-green-800"
              />
              <span>Confirmo que este entrenamiento <strong>no se ha marcado como «Realizado» en Agenda</strong>. Si ya se descontó allí, no debo descontarlo aquí otra vez.</span>
            </label>
            {message && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-800">{message}</p>}
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" className="min-h-12" disabled={sending} onClick={() => setOpen(false)}>Cancelar</Button>
            <Button type="button" disabled={!confirmed || sending} onClick={() => void submit()}
              className="min-h-12 bg-[#285b3c] font-semibold text-white hover:bg-[#1c442c]">
              {sending ? "Registrando..." : "Confirmar descuento"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
