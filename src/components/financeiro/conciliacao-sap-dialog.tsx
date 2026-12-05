"use client";

import { useEffect, useState } from "react";
import { FileSpreadsheet, RefreshCw } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { ActionButton, Carregando, EstadoVazio, StatusPill } from "@/components/kit";
import { DiagnosticoSapView } from "@/components/sap/diagnostico-sap";
import { apiPost } from "@/lib/api";
import { rotuloStatusSap } from "@/lib/sap/status-sap";
import type { ResultadoConciliacao } from "@/lib/sap/conciliacao-sap";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  tipo: "PV" | "PC";
  ids: string[];
  /** chamado ao fechar (a tabela recarrega com os status novos) */
  onConcluido: () => void;
}

interface Resposta {
  success: boolean;
  error?: string;
  mensagem?: string;
  erroLogin?: string;
  resultados?: ResultadoConciliacao[];
}

/** Gerar Conciliação: consulta o status no SAP e mostra o que mudou. */
export function ConciliacaoSapDialog({ open, onOpenChange, tipo, ids, onConcluido }: Props) {
  const [resposta, setResposta] = useState<Resposta | null>(null);

  useEffect(() => {
    if (!open) return;
    let ativo = true;
    setResposta(null);
    apiPost("/api/financeiro/sap/conciliar", { tipo, ids })
      .then((r) => r.json())
      .then((d: Resposta) => ativo && setResposta(d))
      .catch(() => ativo && setResposta({ success: false, error: "Não foi possível consultar o SAP" }));
    return () => {
      ativo = false;
    };
  }, [open, tipo, ids]);

  const fechar = () => {
    onConcluido();
    onOpenChange(false);
  };
  const resultados = resposta?.resultados ?? [];
  const consultados = resultados.filter((r) => r.ok).length;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && resposta && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-5 text-brand" />
            Conciliação — {tipo === "PV" ? "Pedidos de Venda" : "Pedidos de Compra"}
          </DialogTitle>
          <DialogDescription>
            Status consultado no SAP para os pedidos dos {ids.length} atendimento(s) selecionado(s). &quot;Fechado&quot; no SAP aparece como Pago.
          </DialogDescription>
        </DialogHeader>

        {!resposta ? (
          <Carregando texto="Consultando o SAP..." className="py-10" />
        ) : !resposta.success ? (
          <p className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">{resposta.error}</p>
        ) : resposta.erroLogin ? (
          <p className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">{resposta.erroLogin} Nada foi consultado.</p>
        ) : resultados.length === 0 ? (
          <EstadoVazio icone={<RefreshCw />} titulo="Nada a conciliar" texto={resposta.mensagem} />
        ) : (
          <div className="space-y-3">
            <p className="text-[0.8rem] text-ink-3">
              {consultados} de {resultados.length} pedido(s) consultado(s).
            </p>
            {resultados.map((r) => {
              const s = rotuloStatusSap({ estado: "ENVIADO", statusSap: r.statusSap, cancelado: r.cancelado });
              return (
                <div key={r.documentoId} className="space-y-2 rounded-2xl bg-surface-muted p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-ink">
                        docNum <span className="tabular">{r.docNum}</span> · {r.parceiro}
                      </p>
                      <p className="text-[0.78rem] text-ink-3">
                        {r.referencia} · {r.atendimentos} {r.atendimentos === 1 ? "atendimento" : "atendimentos"}
                      </p>
                    </div>
                    <span className="flex items-center gap-2">
                      {r.ok && r.mudou && <StatusPill tom="info">Atualizado</StatusPill>}
                      <StatusPill tom={r.ok ? s.tom : "neutral"} ponto>{r.ok ? s.rotulo : "Não consultado"}</StatusPill>
                    </span>
                  </div>
                  <p className={r.ok ? "text-[0.8rem] text-ink-2" : "text-[0.8rem] text-danger-ink"}>{r.mensagem}</p>
                  {r.diagnostico && (
                    <details>
                      <summary className="cursor-pointer text-[0.8rem] font-medium text-brand">Diagnóstico</summary>
                      <div className="mt-2"><DiagnosticoSapView diagnostico={r.diagnostico} /></div>
                    </details>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <DialogFooter>
          <ActionButton variant="secondary" onClick={fechar} disabled={!resposta}>Fechar</ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
