"use client";

import { AlertTriangle, Clock, History } from "lucide-react";
import { format } from "date-fns";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { IconButton, PersonAvatar, StatusPill } from "@/components/kit";
import { formatBRL } from "@/lib/preco-procedimento";
import { ROTULO_STATUS_FINANCEIRO, TOM_STATUS_FINANCEIRO } from "@/lib/financeiro/status-financeiro";
import { rotuloStatusSap, type PedidoSapResumo } from "@/lib/sap/status-sap";
import type { AtendimentoFinanceiro } from "@/types/financeiro";

export type AbaFinanceiro = "atendimentos" | "profissionais";

const fmtMin = (min: number) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? (m ? `${h}h ${m}min` : `${h}h`) : `${m}min`;
};

const Vazio = () => <span className="text-ink-4">—</span>;

interface Props {
  aba: AbaFinanceiro;
  linhas: AtendimentoFinanceiro[];
  selecionados: { has(id: string): boolean };
  onAlternar: (linha: AtendimentoFinanceiro) => void;
  onAlternarPagina: (marcar: boolean) => void;
  onHistorico: (linha: AtendimentoFinanceiro) => void;
  /** pedido "Verificar no SAP" clicado — abre a confirmação manual */
  onVerificar?: (pedido: PedidoSapResumo) => void;
}

export function TabelaFinanceiro({ aba, linhas, selecionados, onAlternar, onAlternarPagina, onHistorico, onVerificar }: Props) {
  const repasse = aba === "profissionais";
  const marcadosNaPagina = linhas.filter((l) => selecionados.has(l.id)).length;
  const estadoPagina: boolean | "indeterminate" =
    linhas.length > 0 && marcadosNaPagina === linhas.length ? true : marcadosNaPagina > 0 ? "indeterminate" : false;

  return (
    <TooltipProvider>
      <div className="overflow-x-auto">
        <Table className="min-w-[1500px] text-[0.8rem]">
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox
                  checked={estadoPagina}
                  onCheckedChange={(v) => onAlternarPagina(v === true)}
                  aria-label="Selecionar todos desta página"
                  disabled={linhas.length === 0}
                />
              </TableHead>
              <TableHead>Data</TableHead>
              <TableHead>Horário</TableHead>
              <TableHead>Duração</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Paciente</TableHead>
              <TableHead>Profissional</TableHead>
              <TableHead>Procedimento</TableHead>
              <TableHead>Convênio</TableHead>
              <TableHead className="text-right">Valor cobrado</TableHead>
              {repasse && <TableHead className="text-right">Valor repasse</TableHead>}
              <TableHead>Sala</TableHead>
              <TableHead>Filial</TableHead>
              <TableHead>{repasse ? "Pedido de compra" : "Pedido de venda"}</TableHead>
              <TableHead>{repasse ? "Status PC" : "Status PV"}</TableHead>
              <TableHead className="w-12"><span className="sr-only">Histórico</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.map((l) => {
              const marcado = selecionados.has(l.id);
              const pedido = repasse ? l.sap_pc : l.sap_pv;
              const statusSap = pedido ? rotuloStatusSap(pedido) : null;
              return (
                <TableRow key={l.id} data-state={marcado ? "selected" : undefined}>
                  <TableCell>
                    <Checkbox
                      checked={marcado}
                      onCheckedChange={() => onAlternar(l)}
                      aria-label={`Selecionar atendimento de ${l.paciente.nome} em ${format(new Date(l.data_hora), "dd/MM/yyyy")}`}
                    />
                  </TableCell>
                  <TableCell className="tabular font-medium text-ink">{format(new Date(l.data_hora), "dd/MM/yyyy")}</TableCell>
                  <TableCell className="tabular">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3 text-ink-4" />
                      {format(new Date(l.data_hora), "HH:mm")}–{format(new Date(l.horario_fim), "HH:mm")}
                    </span>
                  </TableCell>
                  <TableCell className="tabular">{fmtMin(l.duracao_minutos)}</TableCell>
                  <TableCell>
                    <button
                      type="button"
                      onClick={() => onHistorico(l)}
                      className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring"
                      title="Ver histórico do status"
                    >
                      <StatusPill tom={TOM_STATUS_FINANCEIRO[l.status_financeiro]} ponto>
                        {ROTULO_STATUS_FINANCEIRO[l.status_financeiro]}
                      </StatusPill>
                    </button>
                  </TableCell>
                  <TableCell>
                    <div className="flex min-w-[9rem] items-center gap-2.5">
                      <PersonAvatar nome={l.paciente.nome} tamanho={32} />
                      <span className="font-semibold text-ink">{l.paciente.nome}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="min-w-[8rem]">
                      <span className="inline-flex items-center gap-1 text-ink">
                        {l.profissional.nome}
                        {repasse && !l.profissional.temCodigoSap && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <AlertTriangle className="size-3.5 text-warning-ink" aria-label="Sem código de fornecedor no SAP" />
                            </TooltipTrigger>
                            <TooltipContent>Sem código de fornecedor no SAP (cadastro do profissional)</TooltipContent>
                          </Tooltip>
                        )}
                      </span>
                      {l.profissional.especialidade && (
                        <span className="block text-[0.72rem] text-ink-3">{l.profissional.especialidade}</span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    {l.procedimento ? (
                      <div className="min-w-[8rem]">
                        <span className="text-ink">{l.procedimento.nome}</span>
                        {l.procedimento.codigo && (
                          <span className="block font-mono text-[0.72rem] text-ink-3">{l.procedimento.codigo}</span>
                        )}
                      </div>
                    ) : <Vazio />}
                  </TableCell>
                  <TableCell>
                    {l.convenio ? (
                      <span className="font-medium text-brand">{l.convenio.nome}</span>
                    ) : (
                      <span className="text-ink-3">Particular</span>
                    )}
                  </TableCell>
                  <TableCell className="tabular text-right font-semibold text-ink">
                    {l.valor_cobrado !== null ? formatBRL(l.valor_cobrado) : <Vazio />}
                  </TableCell>
                  {repasse && (
                    <TableCell className="tabular text-right">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="cursor-help font-semibold text-ink">
                            {l.valor_repasse !== null ? formatBRL(l.valor_repasse) : <Vazio />}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>{l.regra_repasse}</TooltipContent>
                      </Tooltip>
                    </TableCell>
                  )}
                  <TableCell>{l.sala ?? <Vazio />}</TableCell>
                  <TableCell>{l.filial ?? <Vazio />}</TableCell>
                  <TableCell>
                    {pedido ? (
                      <div className="min-w-[6rem]">
                        <span className="tabular font-semibold text-ink">{pedido.docNum ?? "—"}</span>
                        <span className="block text-[0.72rem] text-ink-3">{pedido.referencia}</span>
                      </div>
                    ) : <Vazio />}
                  </TableCell>
                  <TableCell>
                    {pedido && statusSap ? (
                      statusSap.verificar && onVerificar ? (
                        <button
                          type="button"
                          onClick={() => onVerificar(pedido)}
                          className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring"
                          title="O SAP não confirmou este pedido — clique para resolver"
                        >
                          <StatusPill tom={statusSap.tom} ponto>{statusSap.rotulo}</StatusPill>
                        </button>
                      ) : (
                        <StatusPill tom={statusSap.tom} ponto>{statusSap.rotulo}</StatusPill>
                      )
                    ) : repasse ? <Vazio /> : (
                      // Sem Pedido de Venda enviado: o faturamento ainda está por fazer
                      <StatusPill tom="danger" ponto>Em aberto</StatusPill>
                    )}
                  </TableCell>
                  <TableCell>
                    <IconButton
                      className="size-9"
                      onClick={() => onHistorico(l)}
                      aria-label={`Histórico do status de ${l.paciente.nome}`}
                    >
                      <History />
                    </IconButton>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </TooltipProvider>
  );
}
