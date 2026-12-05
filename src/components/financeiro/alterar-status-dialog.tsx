"use client";

import { useEffect, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import type { StatusFinanceiro } from "@prisma/client";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ActionButton, StatusPill } from "@/components/kit";
import { cn } from "@/lib/utils";
import {
  DESCRICAO_STATUS_FINANCEIRO,
  ROTULO_STATUS_FINANCEIRO,
  STATUS_FINANCEIRO,
  TOM_STATUS_FINANCEIRO,
} from "@/lib/financeiro/status-financeiro";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  quantidade: number;
  /** quantos dos selecionados já estão em cada status — para dizer o que muda */
  porStatus: Partial<Record<StatusFinanceiro, number>>;
  onConfirmar: (status: StatusFinanceiro, observacao: string) => Promise<void>;
}

export function AlterarStatusDialog({ open, onOpenChange, quantidade, porStatus, onConfirmar }: Props) {
  const [status, setStatus] = useState<StatusFinanceiro | null>(null);
  const [observacao, setObservacao] = useState("");
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    if (open) {
      setStatus(null);
      setObservacao("");
    }
  }, [open]);

  const jaNoStatus = status ? (porStatus[status] ?? 0) : 0;
  const mudam = quantidade - jaNoStatus;

  const confirmar = async () => {
    if (!status) return;
    setSalvando(true);
    try {
      await onConfirmar(status, observacao);
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !salvando && onOpenChange(o)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Alterar status</DialogTitle>
          <DialogDescription>
            {quantidade} {quantidade === 1 ? "atendimento selecionado" : "atendimentos selecionados"}. Fica registrado quem alterou e quando.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div role="radiogroup" aria-label="Novo status" className="space-y-2">
            {STATUS_FINANCEIRO.map((s) => {
              const ativo = status === s;
              return (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={ativo}
                  onClick={() => setStatus(s)}
                  className={cn(
                    "flex w-full items-start gap-3 rounded-2xl border px-4 py-3 text-left transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring",
                    ativo ? "border-brand bg-brand-soft" : "border-hairline bg-surface-muted hover:border-rim"
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border",
                      ativo ? "border-brand bg-brand text-white" : "border-rim bg-surface"
                    )}
                    aria-hidden
                  >
                    {ativo && <Check className="size-3" />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <StatusPill tom={TOM_STATUS_FINANCEIRO[s]} ponto>{ROTULO_STATUS_FINANCEIRO[s]}</StatusPill>
                      {(porStatus[s] ?? 0) > 0 && (
                        <span className="text-[0.72rem] text-ink-3">{porStatus[s]} já neste status</span>
                      )}
                    </span>
                    <span className="mt-1 block text-[0.8rem] text-ink-3">{DESCRICAO_STATUS_FINANCEIRO[s]}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="obs-status">Observação (opcional)</Label>
            <Textarea
              id="obs-status"
              value={observacao}
              onChange={(e) => setObservacao(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder="Ex.: DS enviado em 29/11, lote 12"
            />
          </div>

          {status && (
            <p className="rounded-2xl bg-surface-muted px-4 py-3 text-[0.8rem] text-ink-2">
              {mudam > 0
                ? `${mudam} ${mudam === 1 ? "atendimento vai" : "atendimentos vão"} para ${ROTULO_STATUS_FINANCEIRO[status]}.`
                : `Todos já estão em ${ROTULO_STATUS_FINANCEIRO[status]}.`}
              {jaNoStatus > 0 && mudam > 0 && ` ${jaNoStatus} já ${jaNoStatus === 1 ? "está" : "estão"} nele e não mudam.`}
            </p>
          )}
        </div>

        <DialogFooter>
          <ActionButton variant="secondary" onClick={() => onOpenChange(false)} disabled={salvando}>
            Cancelar
          </ActionButton>
          <ActionButton onClick={confirmar} disabled={!status || mudam === 0 || salvando}>
            {salvando && <Loader2 className="animate-spin" />}
            {status ? `Alterar para ${ROTULO_STATUS_FINANCEIRO[status]}` : "Escolha o status"}
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
