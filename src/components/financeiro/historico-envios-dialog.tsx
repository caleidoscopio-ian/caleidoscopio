"use client";

import { useCallback, useEffect, useState } from "react";
import { History } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { ActionButton, Carregando, EstadoVazio, Segmented, StatusPill } from "@/components/kit";
import { apiGet } from "@/lib/api";
import { formatBRL } from "@/lib/preco-procedimento";
import { rotuloStatusSap } from "@/lib/sap/status-sap";
import type { DocumentoSapHistorico } from "@/types/financeiro";

type Filtro = "todos" | "PV" | "PC" | "ERRO" | "INCERTO";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}

const fmt = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/**
 * Evidência permanente dos envios ao SAP: cada pedido com o que aconteceu,
 * o motivo do erro, quem enviou e quais atendimentos foram nele. Atendimento
 * "liberado" é o que saiu do pedido (erro, cancelamento) e pode ser reenviado.
 */
export function HistoricoEnviosDialog({ open, onOpenChange }: Props) {
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [docs, setDocs] = useState<DocumentoSapHistorico[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async (f: Filtro, pg: number) => {
    setCarregando(true);
    setErro(null);
    try {
      const p = new URLSearchParams({ page: String(pg) });
      if (f === "PV" || f === "PC") p.set("tipo", f);
      if (f === "ERRO" || f === "INCERTO") p.set("estado", f);
      const r = await apiGet(`/api/financeiro/sap/documentos?${p}`);
      const d: { success: boolean; data?: DocumentoSapHistorico[]; total?: number; error?: string } = await r.json();
      if (!d.success || !d.data) throw new Error(d.error ?? "Não foi possível carregar o histórico");
      setDocs((atual) => (pg === 1 ? d.data! : [...atual, ...d.data!]));
      setTotal(d.total ?? 0);
      setPage(pg);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível carregar o histórico");
    } finally {
      setCarregando(false);
    }
  }, []);

  useEffect(() => {
    if (open) carregar(filtro, 1);
  }, [open, filtro, carregar]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="size-5 text-brand" />
            Histórico de envios ao SAP
          </DialogTitle>
          <DialogDescription>Cada pedido enviado, o que o SAP respondeu e quais atendimentos foram nele.</DialogDescription>
        </DialogHeader>

        <Segmented<Filtro>
          opcoes={[
            { valor: "todos", rotulo: "Todos" },
            { valor: "PV", rotulo: "Pedidos de Venda" },
            { valor: "PC", rotulo: "Pedidos de Compra" },
            { valor: "ERRO", rotulo: "Com erro" },
            { valor: "INCERTO", rotulo: "A verificar" },
          ]}
          valor={filtro}
          onChange={setFiltro}
        />

        {erro && <p className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">{erro}</p>}

        {carregando && docs.length === 0 ? (
          <Carregando texto="Carregando envios..." className="py-10" />
        ) : docs.length === 0 && !erro ? (
          <EstadoVazio icone={<History />} titulo="Nenhum envio" texto="Os pedidos enviados ao SAP aparecem aqui." />
        ) : (
          <div className="space-y-3">
            {docs.map((d) => {
              const s = rotuloStatusSap({ estado: d.estado, statusSap: d.statusSap, cancelado: d.cancelado });
              return (
                <div key={d.id} className="space-y-2 rounded-2xl bg-surface-muted p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                        {d.referencia}
                        <StatusPill tom="neutral">{d.tipo === "PV" ? "Pedido de Venda" : "Pedido de Compra"}</StatusPill>
                        {d.ambiente === "HOMOLOGACAO" && <StatusPill tom="violet">Homologação</StatusPill>}
                      </p>
                      <p className="text-[0.78rem] text-ink-3">
                        {d.parceiro} · cardCode {d.cardCode} · enviado {fmt(d.enviadoEm)}
                        {d.enviadoPor && ` por ${d.enviadoPor}`}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className="flex items-center gap-2">
                        {d.docNum !== null && <span className="tabular text-sm font-semibold text-ink">docNum {d.docNum}</span>}
                        <StatusPill tom={s.tom} ponto>{s.rotulo}</StatusPill>
                      </span>
                      <span className="tabular text-sm font-semibold text-ink">{formatBRL(d.total)}</span>
                    </div>
                  </div>
                  {d.erro && (
                    <p className={d.estado === "ERRO" ? "text-[0.8rem] text-danger-ink" : "text-[0.8rem] text-ink-2"}>{d.erro}</p>
                  )}
                  {d.statusConsultadoEm && (
                    <p className="text-[0.72rem] text-ink-4">Status consultado no SAP em {fmt(d.statusConsultadoEm)}</p>
                  )}
                  <details>
                    <summary className="cursor-pointer text-[0.8rem] font-medium text-brand">
                      {d.itens.length} {d.itens.length === 1 ? "atendimento" : "atendimentos"}
                    </summary>
                    <ul className="mt-2 divide-y divide-hairline rounded-xl bg-surface px-3 text-[0.78rem]">
                      {d.itens.map((i, idx) => (
                        <li key={idx} className="flex items-center justify-between gap-3 py-1.5">
                          <span className="text-ink-2">
                            {i.descricao}
                            {!i.ativo && <span className="ml-2 text-ink-4">(liberado)</span>}
                          </span>
                          <span className="tabular font-medium text-ink">{formatBRL(i.valor)}</span>
                        </li>
                      ))}
                    </ul>
                  </details>
                </div>
              );
            })}
            {docs.length < total && (
              <div className="flex justify-center">
                <ActionButton size="sm" variant="secondary" onClick={() => carregar(filtro, page + 1)} disabled={carregando}>
                  Carregar mais ({total - docs.length})
                </ActionButton>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
