"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Check, Loader2 } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ActionButton } from "@/components/kit";
import { apiPost } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { PedidoSapResumo } from "@/lib/sap/status-sap";

interface Props {
  pedido: PedidoSapResumo | null;
  onClose: () => void;
  onResolvido: () => void;
}

/**
 * Pedido "Verificar no SAP": o envio ficou sem resposta e o pedido PODE ter
 * sido criado. Alguém procura a referência no SAP e diz o que aconteceu —
 * nunca o sistema reenvia sozinho.
 */
export function ResolverPedidoDialog({ pedido, onClose, onResolvido }: Props) {
  const [criado, setCriado] = useState<boolean | null>(null);
  const [docNum, setDocNum] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    setCriado(null);
    setDocNum("");
    setErro(null);
  }, [pedido]);

  const confirmar = async () => {
    if (!pedido || criado === null) return;
    setSalvando(true);
    setErro(null);
    try {
      const r = await apiPost(`/api/financeiro/sap/documentos/${pedido.documentoId}/resolver`, criado ? { criado: true, docNum: Number(docNum) } : { criado: false });
      const d: { success: boolean; error?: string } = await r.json();
      if (!d.success) throw new Error(d.error ?? "Não foi possível salvar");
      onResolvido();
      onClose();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível salvar");
    } finally {
      setSalvando(false);
    }
  };

  const Opcao = ({ valor, titulo, texto }: { valor: boolean; titulo: string; texto: string }) => (
    <button
      type="button"
      role="radio"
      aria-checked={criado === valor}
      onClick={() => setCriado(valor)}
      className={cn(
        "flex w-full items-start gap-3 rounded-2xl border px-4 py-3 text-left transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring",
        criado === valor ? "border-brand bg-brand-soft" : "border-hairline bg-surface-muted hover:border-rim"
      )}
    >
      <span
        className={cn(
          "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border",
          criado === valor ? "border-brand bg-brand text-white" : "border-rim bg-surface"
        )}
        aria-hidden
      >
        {criado === valor && <Check className="size-3" />}
      </span>
      <span>
        <span className="block text-sm font-semibold text-ink">{titulo}</span>
        <span className="block text-[0.8rem] text-ink-3">{texto}</span>
      </span>
    </button>
  );

  return (
    <Dialog open={pedido !== null} onOpenChange={(o) => !o && !salvando && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Confirmar pedido no SAP</DialogTitle>
          <DialogDescription>
            O envio de <strong>{pedido?.referencia}</strong> ficou sem resposta do SAP. Procure essa referência no campo
            Observações (comments) dos pedidos no SAP e diga o que encontrou.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div role="radiogroup" aria-label="Resultado da verificação" className="space-y-2">
            <Opcao valor={true} titulo="O pedido existe no SAP" texto="Informe o docNum. Os atendimentos ficam ligados a ele." />
            <Opcao valor={false} titulo="O pedido NÃO existe no SAP" texto="Os atendimentos ficam liberados para enviar de novo." />
          </div>
          {criado === true && (
            <div className="space-y-1.5">
              <Label htmlFor="docnum-resolver">docNum no SAP</Label>
              <Input
                id="docnum-resolver"
                inputMode="numeric"
                className="w-40"
                value={docNum}
                onChange={(e) => setDocNum(e.target.value.replace(/\D/g, ""))}
                placeholder="Ex.: 2185"
              />
            </div>
          )}
          {criado === false && (
            <p className="flex items-start gap-2 rounded-2xl bg-warning-soft px-4 py-3 text-[0.8rem] text-warning-ink">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              Confirme mesmo no SAP: se o pedido existir e você liberar, o próximo envio cria um pedido duplicado.
            </p>
          )}
          {erro && <p className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">{erro}</p>}
        </div>

        <DialogFooter>
          <ActionButton variant="secondary" onClick={onClose} disabled={salvando}>Cancelar</ActionButton>
          <ActionButton onClick={confirmar} disabled={criado === null || (criado && !docNum) || salvando}>
            {salvando && <Loader2 className="animate-spin" />}
            Confirmar
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
