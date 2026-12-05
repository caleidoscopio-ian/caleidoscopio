"use client";

import { useEffect, useState } from "react";
import { ArrowRight, History } from "lucide-react";
import { format } from "date-fns";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Carregando, EstadoVazio, StatusPill } from "@/components/kit";
import { apiGet } from "@/lib/api";
import {
  ROTULO_ORIGEM_STATUS,
  ROTULO_STATUS_FINANCEIRO,
  TOM_STATUS_FINANCEIRO,
} from "@/lib/financeiro/status-financeiro";
import type { AtendimentoFinanceiro, ItemHistoricoFinanceiro } from "@/types/financeiro";

interface Props {
  atendimento: AtendimentoFinanceiro | null;
  onClose: () => void;
}

export function HistoricoStatusDialog({ atendimento, onClose }: Props) {
  const [itens, setItens] = useState<ItemHistoricoFinanceiro[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!atendimento) return;
    let ativo = true;
    setItens(null);
    setErro(null);
    apiGet(`/api/financeiro/atendimentos/${atendimento.id}/historico`)
      .then((r) => r.json())
      .then((d: { success: boolean; data?: ItemHistoricoFinanceiro[]; error?: string }) => {
        if (!ativo) return;
        if (d.success && d.data) setItens(d.data);
        else setErro(d.error ?? "Não foi possível carregar o histórico");
      })
      .catch(() => ativo && setErro("Não foi possível carregar o histórico"));
    return () => {
      ativo = false;
    };
  }, [atendimento]);

  return (
    <Dialog open={atendimento !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Histórico do status</DialogTitle>
          {atendimento && (
            <DialogDescription>
              {atendimento.paciente.nome} · {format(new Date(atendimento.data_hora), "dd/MM/yyyy HH:mm")} · hoje{" "}
              <StatusPill tom={TOM_STATUS_FINANCEIRO[atendimento.status_financeiro]} ponto className="align-middle">
                {ROTULO_STATUS_FINANCEIRO[atendimento.status_financeiro]}
              </StatusPill>
            </DialogDescription>
          )}
        </DialogHeader>

        {erro ? (
          <p className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">{erro}</p>
        ) : itens === null ? (
          <Carregando texto="Carregando histórico..." className="py-8" />
        ) : itens.length === 0 ? (
          <EstadoVazio
            icone={<History />}
            titulo="Nenhuma mudança registrada"
            texto="O atendimento está no status inicial desde que foi finalizado."
          />
        ) : (
          <ol className="relative max-h-[26rem] space-y-3 overflow-y-auto pl-6 before:absolute before:top-2 before:bottom-2 before:left-[0.4rem] before:w-px before:bg-hairline">
            {itens.map((h) => (
              <li key={h.id} className="relative">
                <span className="absolute top-3 -left-[1.3rem] size-3 rounded-full border-2 border-surface bg-brand" aria-hidden />
                <div className="rounded-2xl bg-surface-muted px-4 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusPill tom={TOM_STATUS_FINANCEIRO[h.status_anterior]}>{ROTULO_STATUS_FINANCEIRO[h.status_anterior]}</StatusPill>
                    <ArrowRight className="size-3.5 text-ink-4" aria-label="para" />
                    <StatusPill tom={TOM_STATUS_FINANCEIRO[h.status_novo]} ponto>{ROTULO_STATUS_FINANCEIRO[h.status_novo]}</StatusPill>
                  </div>
                  <p className="mt-1.5 text-[0.75rem] text-ink-3">
                    {format(new Date(h.createdAt), "dd/MM/yyyy HH:mm")} · {ROTULO_ORIGEM_STATUS[h.origem]}
                    {h.usuario_nome && ` · ${h.usuario_nome}`}
                  </p>
                  {h.observacao && <p className="mt-1 text-[0.8rem] text-ink-2">{h.observacao}</p>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}
