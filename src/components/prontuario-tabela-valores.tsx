"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { BadgeDollarSign, History, Pencil, Plus, PowerOff } from "lucide-react";
import { apiDelete, apiGet, apiPost, apiPut } from "@/lib/api";
import { formatBRL } from "@/lib/preco-procedimento";
import { useToast } from "@/hooks/use-toast";
import { usePermissions } from "@/hooks/usePermissions";
import { ActionButton, Carregando, EstadoVazio, IconButton, Panel, StatusPill } from "@/components/kit";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";

// Tabela de Valores do paciente: valor do atendimento PARTICULAR por
// procedimento. O agendamento particular só sai com o procedimento aqui
// (ver @/lib/tabela-valores-paciente).

interface HistoricoValor {
  id: string;
  tipo_alteracao: "CRIACAO" | "ALTERACAO" | "DESATIVACAO" | "REATIVACAO" | string;
  valor_anterior: string | number | null;
  valor_novo: string | number | null;
  observacao: string | null;
  usuario_nome: string;
  createdAt: string;
}

interface LinhaValor {
  id: string;
  procedimentoId: string;
  valor: string | number;
  observacao: string | null;
  ativo: boolean;
  atualizado_por_nome: string | null;
  updatedAt: string;
  procedimento: { id: string; nome: string; codigo: string | null; ativo: boolean };
  historico: HistoricoValor[];
}

interface ProcedimentoOpcao {
  id: string;
  nome: string;
  codigo?: string | null;
}

const ROTULO_ALTERACAO: Record<string, string> = {
  CRIACAO: "Incluído",
  ALTERACAO: "Valor alterado",
  DESATIVACAO: "Desativado",
  REATIVACAO: "Reativado",
};

const num = (v: string | number | null): number | null => (v === null ? null : Number(v));

async function lerJson<T>(r: Response | null | undefined): Promise<T> {
  if (!r) throw new Error("Sem resposta do servidor");
  const d = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok) throw new Error(d.error || `Erro ${r.status}`);
  return d;
}

export function ProntuarioTabelaValores({ pacienteId }: { pacienteId: string }) {
  const { toast } = useToast();
  const { can, loading: carregandoPermissoes } = usePermissions();
  const podeEditar = !carregandoPermissoes && can("pacientes", "UPDATE");

  const [linhas, setLinhas] = useState<LinhaValor[]>([]);
  const [procedimentos, setProcedimentos] = useState<ProcedimentoOpcao[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [mostrarInativos, setMostrarInativos] = useState(false);

  // Um diálogo de edição, um de histórico, um de confirmação — controlados por estado
  const [edicao, setEdicao] = useState<{ linha: LinhaValor | null } | null>(null);
  const [procedimentoId, setProcedimentoId] = useState("");
  const [valor, setValor] = useState("");
  const [observacao, setObservacao] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [historicoDe, setHistoricoDe] = useState<LinhaValor | null>(null);
  const [desativar, setDesativar] = useState<LinhaValor | null>(null);

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const d = await lerJson<{ data: LinhaValor[] }>(
        await apiGet(`/api/pacientes/${pacienteId}/tabela-valores?inativos=1`)
      );
      setLinhas(d.data ?? []);
    } catch (e) {
      toast({ title: "Erro ao carregar a tabela de valores", description: (e as Error).message, variant: "destructive" });
    } finally {
      setCarregando(false);
    }
  }, [pacienteId, toast]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  useEffect(() => {
    apiGet("/api/procedimentos")
      .then((r) => lerJson<{ data?: ProcedimentoOpcao[] } | ProcedimentoOpcao[]>(r))
      .then((d) => setProcedimentos(Array.isArray(d) ? d : (d.data ?? [])))
      .catch(() => setProcedimentos([]));
  }, []);

  const visiveis = mostrarInativos ? linhas : linhas.filter((l) => l.ativo);
  const qtdInativos = linhas.filter((l) => !l.ativo).length;

  // Na inclusão, só procedimento que ainda não está ativo na tabela
  const opcoesInclusao = useMemo(() => {
    const ativos = new Set(linhas.filter((l) => l.ativo).map((l) => l.procedimentoId));
    return procedimentos.filter((p) => p.id && !ativos.has(p.id));
  }, [linhas, procedimentos]);

  const abrirInclusao = () => {
    setProcedimentoId("");
    setValor("");
    setObservacao("");
    setEdicao({ linha: null });
  };

  const abrirEdicao = (l: LinhaValor) => {
    setProcedimentoId(l.procedimentoId);
    setValor(String(Number(l.valor)));
    setObservacao(l.observacao ?? "");
    setEdicao({ linha: l });
  };

  const salvar = async () => {
    if (!edicao) return;
    const v = Number(valor.replace(",", "."));
    if (!edicao.linha && !procedimentoId) {
      toast({ title: "Selecione o procedimento", variant: "destructive" });
      return;
    }
    if (!Number.isFinite(v) || v < 0 || valor.trim() === "") {
      toast({ title: "Informe um valor válido", variant: "destructive" });
      return;
    }
    setSalvando(true);
    try {
      const url = `/api/pacientes/${pacienteId}/tabela-valores`;
      if (edicao.linha) {
        await lerJson(await apiPut(url, { linhaId: edicao.linha.id, valor: v, observacao }));
      } else {
        await lerJson(await apiPost(url, { procedimentoId, valor: v, observacao }));
      }
      toast({
        title: edicao.linha ? "Valor atualizado" : "Procedimento incluído",
        description: edicao.linha
          ? "Vale para os próximos agendamentos. Os já marcados mantêm o valor de quando foram marcados."
          : undefined,
      });
      setEdicao(null);
      carregar();
    } catch (e) {
      toast({ title: "Não foi possível salvar", description: (e as Error).message, variant: "destructive" });
    } finally {
      setSalvando(false);
    }
  };

  const confirmarDesativar = async () => {
    if (!desativar) return;
    try {
      await lerJson(await apiDelete(`/api/pacientes/${pacienteId}/tabela-valores?linhaId=${desativar.id}`));
      toast({ title: "Procedimento desativado na tabela" });
      carregar();
    } catch (e) {
      toast({ title: "Não foi possível desativar", description: (e as Error).message, variant: "destructive" });
    } finally {
      setDesativar(null);
    }
  };

  const nomeProcedimento = (p: { nome: string; codigo?: string | null }) => (p.codigo ? `${p.codigo} — ${p.nome}` : p.nome);

  return (
    <>
      <Panel
        icone={<BadgeDollarSign />}
        titulo="Tabela de Valores"
        subtitulo="Valor do atendimento particular por procedimento. O agendamento particular só é feito com o procedimento cadastrado aqui."
        acoes={
          podeEditar ? (
            <ActionButton size="sm" onClick={abrirInclusao}>
              <Plus />
              Adicionar procedimento
            </ActionButton>
          ) : undefined
        }
      >
        {carregando ? (
          <Carregando texto="Carregando tabela de valores..." />
        ) : visiveis.length === 0 ? (
          <EstadoVazio
            icone={<BadgeDollarSign />}
            titulo="Nenhum valor cadastrado"
            texto="Sem procedimento aqui, este paciente não pode ser agendado como particular."
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Procedimento</TableHead>
                <TableHead className="text-right">Valor</TableHead>
                <TableHead>Observação</TableHead>
                <TableHead>Atualizado</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visiveis.map((l) => (
                <TableRow key={l.id} className={!l.ativo ? "opacity-60" : ""}>
                  <TableCell>
                    <span className="font-semibold text-ink">{nomeProcedimento(l.procedimento)}</span>
                    {!l.ativo && (
                      <StatusPill tom="neutral" className="ml-2">
                        Desativado
                      </StatusPill>
                    )}
                    {l.ativo && !l.procedimento.ativo && (
                      <StatusPill tom="warning" className="ml-2">
                        Procedimento inativo
                      </StatusPill>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <span className="tabular font-semibold text-ink">{formatBRL(Number(l.valor))}</span>
                  </TableCell>
                  <TableCell className="text-ink-3">{l.observacao || "—"}</TableCell>
                  <TableCell className="text-[0.82rem] text-ink-3">
                    {format(new Date(l.updatedAt), "dd/MM/yy HH:mm", { locale: ptBR })}
                    {l.atualizado_por_nome && <span className="block text-ink-4">{l.atualizado_por_nome}</span>}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end gap-1.5">
                      <IconButton className="size-9" aria-label="Histórico de valores" onClick={() => setHistoricoDe(l)}>
                        <History />
                      </IconButton>
                      {podeEditar && l.ativo && (
                        <>
                          <IconButton className="size-9" aria-label="Editar valor" onClick={() => abrirEdicao(l)}>
                            <Pencil />
                          </IconButton>
                          <IconButton className="size-9" aria-label="Desativar" onClick={() => setDesativar(l)}>
                            <PowerOff />
                          </IconButton>
                        </>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        {qtdInativos > 0 && (
          <label className="mt-4 flex items-center gap-2 text-[0.82rem] text-ink-3">
            <Switch checked={mostrarInativos} onCheckedChange={setMostrarInativos} />
            Mostrar desativados ({qtdInativos})
          </label>
        )}
      </Panel>

      {/* Incluir / editar */}
      <Dialog open={!!edicao} onOpenChange={(o) => !o && setEdicao(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{edicao?.linha ? "Editar valor" : "Adicionar procedimento"}</DialogTitle>
            <DialogDescription>
              {edicao?.linha
                ? "O valor novo vale para os próximos agendamentos. Os já marcados e os atendimentos realizados não mudam."
                : "Se o procedimento já esteve na tabela e foi desativado, ele volta com o valor informado."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 rounded-2xl bg-surface-muted p-4">
            <div className="space-y-1.5">
              <Label>Procedimento</Label>
              {edicao?.linha ? (
                <p className="text-sm font-semibold text-ink">{nomeProcedimento(edicao.linha.procedimento)}</p>
              ) : (
                <Select value={procedimentoId} onValueChange={setProcedimentoId}>
                  <SelectTrigger>
                    <SelectValue placeholder="Selecione o procedimento" />
                  </SelectTrigger>
                  <SelectContent>
                    {opcoesInclusao.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {nomeProcedimento(p)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="valor-tabela">Valor (R$)</Label>
              <Input
                id="valor-tabela"
                type="number"
                min={0}
                step="0.01"
                placeholder="Ex: 180,00"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="obs-tabela">Observação (opcional)</Label>
              <Textarea
                id="obs-tabela"
                rows={2}
                maxLength={500}
                placeholder="Ex: valor negociado em dezembro"
                value={observacao}
                onChange={(e) => setObservacao(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <ActionButton variant="secondary" onClick={() => setEdicao(null)}>
              Cancelar
            </ActionButton>
            <ActionButton onClick={salvar} disabled={salvando}>
              {salvando ? "Salvando..." : "Salvar"}
            </ActionButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Histórico */}
      <Dialog open={!!historicoDe} onOpenChange={(o) => !o && setHistoricoDe(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Histórico de valores</DialogTitle>
            <DialogDescription>{historicoDe ? nomeProcedimento(historicoDe.procedimento) : ""}</DialogDescription>
          </DialogHeader>
          {historicoDe && historicoDe.historico.length > 0 ? (
            <ol className="space-y-3 border-l border-hairline pl-4">
              {historicoDe.historico.map((h) => {
                const antes = num(h.valor_anterior);
                const depois = num(h.valor_novo);
                return (
                  <li key={h.id} className="rounded-2xl bg-surface-muted px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-ink">{ROTULO_ALTERACAO[h.tipo_alteracao] ?? h.tipo_alteracao}</span>
                      <span className="text-[0.75rem] text-ink-3">
                        {format(new Date(h.createdAt), "dd/MM/yy HH:mm", { locale: ptBR })}
                      </span>
                    </div>
                    <p className="tabular text-ink-2">
                      {antes !== null && depois !== null
                        ? `${formatBRL(antes)} → ${formatBRL(depois)}`
                        : depois !== null
                          ? formatBRL(depois)
                          : antes !== null
                            ? `era ${formatBRL(antes)}`
                            : "—"}
                    </p>
                    {h.observacao && <p className="text-[0.8rem] text-ink-3">{h.observacao}</p>}
                    <p className="text-[0.75rem] text-ink-4">{h.usuario_nome}</p>
                  </li>
                );
              })}
            </ol>
          ) : (
            <EstadoVazio icone={<History />} titulo="Sem histórico" texto="Nenhuma alteração registrada." />
          )}
        </DialogContent>
      </Dialog>

      {/* Desativar */}
      <AlertDialog open={!!desativar} onOpenChange={(o) => !o && setDesativar(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Desativar este procedimento na tabela?</AlertDialogTitle>
            <AlertDialogDescription>
              {desativar ? nomeProcedimento(desativar.procedimento) : ""} deixa de poder ser agendado como particular
              para este paciente. Nada é apagado: agendamentos já marcados mantêm o valor, e incluir o procedimento de
              novo reativa a linha.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmarDesativar}>Desativar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
