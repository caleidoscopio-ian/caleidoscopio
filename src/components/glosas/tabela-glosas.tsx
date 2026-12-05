"use client";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { ChevronLeft, ChevronRight, Eye, FileX2, Trash2 } from "lucide-react";
import { EstadoVazio, IconButton, PersonAvatar, StatusPill, type TomStatus } from "@/components/kit";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { CATEGORIA_GLOSA_LABEL, STATUS_GLOSA_LABEL } from "@/types/glosa";
import { formatBRL } from "@/lib/preco-procedimento";
import type { Glosa, StatusGlosa } from "@/types/glosa";

function fmtDt(iso: string | null): string {
  if (!iso) return "—";
  return format(new Date(iso), "dd/MM/yyyy", { locale: ptBR });
}

const TOM_STATUS: Record<StatusGlosa, TomStatus> = {
  PENDENTE: "warning",
  EM_RECURSO: "info",
  RECUPERADA: "success",
  PARCIAL: "violet",
  NEGADA: "danger",
  ACATADA: "neutral",
};

/**
 * Prazo de recurso — só importa enquanto a glosa está Pendente: depois de
 * recorrer (ou acatar), o prazo deixou de ser risco.
 */
function PrazoRecurso({ g }: { g: Glosa }) {
  if (g.status !== "PENDENTE" || g.dias_para_prazo === null) return <span className="text-ink-4">—</span>;
  const d = g.dias_para_prazo;
  const data = g.prazo_recurso ? fmtDt(g.prazo_recurso) : "";
  if (d < 0) return <StatusPill tom="danger" ponto title={`Venceu em ${data}`}>Vencida há {-d} {-d === 1 ? "dia" : "dias"}</StatusPill>;
  if (d === 0) return <StatusPill tom="danger" ponto title={data}>Vence hoje</StatusPill>;
  if (d <= 7) return <StatusPill tom="warning" ponto title={data}>Vence em {d} {d === 1 ? "dia" : "dias"}</StatusPill>;
  return <span className="tabular text-ink-3" title={data}>{d} dias</span>;
}

interface TabelaGlosasProps {
  glosas: Glosa[];
  total: number;
  page: number;
  pageSize: number;
  onPage: (p: number) => void;
  onDetalhe: (g: Glosa) => void;
  onExcluir: (id: string) => void;
}

export function TabelaGlosas({ glosas, total, page, pageSize, onPage, onDetalhe, onExcluir }: TabelaGlosasProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  if (glosas.length === 0) {
    return (
      <div className="py-8">
        <EstadoVazio
          icone={<FileX2 />}
          titulo="Nenhuma glosa encontrada"
          texto="Ajuste o período, a situação ou os status nos filtros acima."
        />
      </div>
    );
  }

  return (
    <TooltipProvider>
      <div className="space-y-3">
        <div className="overflow-x-auto">
          <Table className="min-w-[1240px] text-[0.82rem]">
            <TableHeader>
              <TableRow>
                <TableHead>Data glosa</TableHead>
                <TableHead>Paciente</TableHead>
                <TableHead>Atendimento</TableHead>
                <TableHead>Convênio</TableHead>
                <TableHead>Categoria</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Prazo recurso</TableHead>
                <TableHead className="text-right">Cobrado</TableHead>
                <TableHead className="text-right">Glosado</TableHead>
                <TableHead className="text-right">Recuperado</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {glosas.map((g) => {
                const saldoPendente = g.valor_recuperado === null && g.status !== "ACATADA" && g.status !== "NEGADA";
                return (
                  <TableRow key={g.id}>
                    <TableCell>
                      <span className="tabular font-medium text-ink">{fmtDt(g.data_glosa)}</span>
                    </TableCell>
                    <TableCell>
                      <div className="flex min-w-[12rem] items-center gap-2.5">
                        <PersonAvatar nome={g.paciente.nome} tamanho={34} />
                        <div className="min-w-0 space-y-1">
                          <span className={cn("block truncate font-semibold", g.paciente_identificado ? "text-ink" : "text-ink-3")}>
                            {g.paciente.nome}
                          </span>
                          {g.sem_vinculo && <StatusPill tom="violet">Sem atendimento</StatusPill>}
                        </div>
                      </div>
                    </TableCell>
                    {/* Atendimento: data + profissional + procedimento numa coluna só */}
                    <TableCell>
                      <div className="min-w-[10rem] space-y-0.5">
                        <span className="tabular block text-ink">{fmtDt(g.data_atendimento)}</span>
                        <span className="block truncate text-xs text-ink-3">
                          {[g.profissional?.nome, g.procedimento?.nome].filter(Boolean).join(" · ") || "—"}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      {g.convenio ? <StatusPill tom="info">{g.convenio.nome}</StatusPill> : <StatusPill tom="neutral">Particular</StatusPill>}
                    </TableCell>
                    <TableCell>
                      <StatusPill tom="neutral">{CATEGORIA_GLOSA_LABEL[g.categoria]}</StatusPill>
                    </TableCell>
                    <TableCell>
                      <StatusPill tom={TOM_STATUS[g.status] ?? "neutral"} ponto>
                        {STATUS_GLOSA_LABEL[g.status]}
                      </StatusPill>
                    </TableCell>
                    <TableCell><PrazoRecurso g={g} /></TableCell>
                    <TableCell className="tabular text-right text-ink-2">{formatBRL(g.valor_cobrado)}</TableCell>
                    <TableCell className="tabular text-right font-semibold text-danger-ink">{formatBRL(g.valor_glosado)}</TableCell>
                    <TableCell className="tabular text-right">
                      {g.valor_recuperado !== null ? (
                        <span className="font-semibold text-success-ink">{formatBRL(g.valor_recuperado)}</span>
                      ) : saldoPendente ? (
                        <span className="text-ink-4">—</span>
                      ) : (
                        <span className="text-ink-3">R$ 0,00</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <IconButton className="size-9" onClick={() => onDetalhe(g)} aria-label="Ver detalhes e recurso">
                              <Eye className="size-4" />
                            </IconButton>
                          </TooltipTrigger>
                          <TooltipContent>Ver detalhes / recurso</TooltipContent>
                        </Tooltip>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <IconButton className="size-9 text-danger-ink" onClick={() => onExcluir(g.id)} aria-label="Excluir glosa">
                              <Trash2 className="size-4" />
                            </IconButton>
                          </TooltipTrigger>
                          <TooltipContent>Excluir glosa</TooltipContent>
                        </Tooltip>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        {/* Paginação no rodapé — "1 a 50 de 120" à esquerda, ‹ 1 / 3 › à direita */}
        <div className="flex items-center justify-between gap-3 px-1">
          <p className="tabular text-[0.8rem] text-ink-3">
            {(page - 1) * pageSize + 1} a {Math.min(page * pageSize, total)} de {total}
          </p>
          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <IconButton aria-label="Página anterior" className="size-9" disabled={page <= 1} onClick={() => onPage(page - 1)}>
                <ChevronLeft className="size-4" />
              </IconButton>
              <span className="tabular min-w-[3rem] text-center text-[0.8rem] text-ink-2">{page} / {totalPages}</span>
              <IconButton aria-label="Próxima página" className="size-9" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
                <ChevronRight className="size-4" />
              </IconButton>
            </div>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}
