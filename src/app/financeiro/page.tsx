"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  BadgeDollarSign,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  FileCheck2,
  FileSpreadsheet,
  FileX2,
  FlaskConical,
  HandCoins,
  History,
  ListChecks,
  Loader2,
  ReceiptText,
  Send,
  Stethoscope,
  Users,
  Wallet,
} from "lucide-react";
import type { StatusFinanceiro } from "@prisma/client";
import ProtectedRoute from "@/components/ProtectedRoute";
import { MainLayout } from "@/components/main-layout";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  ActionButton,
  Carregando,
  EstadoVazio,
  IconButton,
  PageHeader,
  Panel,
  Segmented,
  StatCard,
  type TomKpi,
} from "@/components/kit";
import { FiltrosFinanceiroBarra, intervaloDoPeriodo } from "@/components/financeiro/filtros-financeiro";
import { TabelaFinanceiro, type AbaFinanceiro } from "@/components/financeiro/tabela-financeiro";
import { AlterarStatusDialog } from "@/components/financeiro/alterar-status-dialog";
import { HistoricoStatusDialog } from "@/components/financeiro/historico-status-dialog";
import { EnvioSapDialog } from "@/components/financeiro/envio-sap-dialog";
import { ConciliacaoSapDialog } from "@/components/financeiro/conciliacao-sap-dialog";
import { ResolverPedidoDialog } from "@/components/financeiro/resolver-pedido-dialog";
import { HistoricoEnviosDialog } from "@/components/financeiro/historico-envios-dialog";
import type { PedidoSapResumo } from "@/lib/sap/status-sap";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import { useToast } from "@/hooks/use-toast";
import { apiGet, apiPost } from "@/lib/api";
import { formatBRL } from "@/lib/preco-procedimento";
import { cn } from "@/lib/utils";
import { ROTULO_STATUS_FINANCEIRO, STATUS_FINANCEIRO } from "@/lib/financeiro/status-financeiro";
import type {
  AtendimentoFinanceiro,
  FiltrosFinanceiro,
  RespostaFinanceiro,
  ResumoFinanceiro,
  ResumoRepasse,
} from "@/types/financeiro";

const PAGE_SIZE = 50;

const ICONE_STATUS: Record<StatusFinanceiro, React.ReactNode> = {
  EM_ABERTO: <ListChecks />,
  DS: <Send />,
  CONCILIADO: <FileCheck2 />,
  GLOSADO: <FileX2 />,
  FINALIZADO: <Wallet />,
};
const TOM_CARTAO: Record<StatusFinanceiro, TomKpi> = {
  EM_ABERTO: "blue",
  DS: "lavender",
  CONCILIADO: "mint",
  GLOSADO: "peach",
  FINALIZADO: "blue",
};


function filtrosIniciais(): FiltrosFinanceiro {
  return {
    ...intervaloDoPeriodo("30d"),
    busca: "",
    profissionalId: null,
    convenioId: null,
    procedimentoId: null,
    filialId: null,
    status: [],
  };
}

function paraParams(f: FiltrosFinanceiro): URLSearchParams {
  const inicio = new Date(f.dataInicio);
  inicio.setHours(0, 0, 0, 0);
  const fim = new Date(f.dataFim);
  fim.setHours(23, 59, 59, 999);
  const p = new URLSearchParams({ dataInicio: inicio.toISOString(), dataFim: fim.toISOString() });
  if (f.busca) p.set("busca", f.busca);
  if (f.profissionalId) p.set("profissionalId", f.profissionalId);
  if (f.convenioId) p.set("convenioId", f.convenioId);
  if (f.procedimentoId) p.set("procedimentoId", f.procedimentoId);
  if (f.filialId) p.set("filialId", f.filialId);
  if (f.status.length) p.set("status", f.status.join(","));
  return p;
}


function FinanceiroConteudo() {
  const { user } = useAuth();
  const { can } = usePermissions();
  const { toast } = useToast();
  const podeAlterar = can("relatorios", "UPDATE");
  const podeTestarSap = can("configuracoes", "UPDATE");

  const [aba, setAba] = useState<AbaFinanceiro>("atendimentos");
  const [filtros, setFiltros] = useState<FiltrosFinanceiro>(filtrosIniciais);
  const [page, setPage] = useState(1);
  const [linhas, setLinhas] = useState<AtendimentoFinanceiro[]>([]);
  const [total, setTotal] = useState(0);
  const [resumo, setResumo] = useState<ResumoFinanceiro | null>(null);
  const [resumoRepasse, setResumoRepasse] = useState<ResumoRepasse | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);

  // Seleção: id → status (para o modal dizer o que muda)
  const [selecao, setSelecao] = useState<Map<string, StatusFinanceiro>>(new Map());
  const [selecionandoTodos, setSelecionandoTodos] = useState(false);
  const [dialogStatus, setDialogStatus] = useState(false);
  const [historicoDe, setHistoricoDe] = useState<AtendimentoFinanceiro | null>(null);
  // "Foto" da seleção no clique: o modal depende dos ids, e um array novo a cada
  // render faria a prévia ser pedida de novo sem parar
  const [acaoSap, setAcaoSap] = useState<{ modo: "teste" | "real" | "conciliar"; tipo: "PV" | "PC"; ids: string[] } | null>(null);
  const [resolverPedido, setResolverPedido] = useState<PedidoSapResumo | null>(null);
  const [historicoEnvios, setHistoricoEnvios] = useState(false);
  const abrirAcaoSap = (modo: "teste" | "real" | "conciliar") =>
    setAcaoSap({ modo, tipo: repasse ? "PC" : "PV", ids: [...selecao.keys()] });
  const aposAcaoSap = () => {
    setSelecao(new Map());
    buscar();
  };

  const [profissionais, setProfissionais] = useState<{ id: string; nome: string }[]>([]);
  const [convenios, setConvenios] = useState<{ id: string; nome: string }[]>([]);
  const [procedimentos, setProcedimentos] = useState<{ id: string; nome: string; codigo: string | null }[]>([]);

  // Listas dos filtros
  useEffect(() => {
    if (!user) return;
    Promise.all([
      apiGet("/api/terapeutas?atende=true").then((r) => r.json()),
      apiGet("/api/convenios").then((r) => r.json()),
      apiGet("/api/procedimentos?ativo=true&limit=200").then((r) => r.json()),
    ])
      .then(([profs, convs, procs]) => {
        if (Array.isArray(profs)) setProfissionais(profs.map((p: { id: string; name: string }) => ({ id: p.id, nome: p.name })));
        const listaConv: { id: string; razao_social: string; nome_fantasia: string | null }[] = Array.isArray(convs)
          ? convs
          : (convs?.data ?? []);
        setConvenios(listaConv.map((c) => ({ id: c.id, nome: c.nome_fantasia || c.razao_social })));
        if (procs?.data)
          setProcedimentos(
            (procs.data as { id: string; nome: string; codigo: string | null }[]).map((p) => ({
              id: p.id, nome: p.nome, codigo: p.codigo ?? null,
            }))
          );
      })
      .catch(() => toast({ title: "Não foi possível carregar as listas dos filtros", variant: "destructive" }));
  }, [user, toast]);

  const buscar = useCallback(async () => {
    if (!user) return;
    setCarregando(true);
    setErro(null);
    try {
      const p = paraParams(filtros);
      p.set("page", String(page));
      p.set("pageSize", String(PAGE_SIZE));
      const res = await apiGet(`/api/financeiro/atendimentos?${p}`);
      const d: RespostaFinanceiro = await res.json();
      if (!res.ok || !d.success) throw new Error(d.error || "Erro ao carregar os atendimentos");
      setLinhas(d.data);
      setTotal(d.total);
      setResumo(d.resumo);
      setResumoRepasse(d.resumoRepasse);
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Erro ao carregar os atendimentos");
      setLinhas([]);
      setTotal(0);
    } finally {
      setCarregando(false);
    }
  }, [user, filtros, page]);

  useEffect(() => {
    buscar();
  }, [buscar]);

  const mudarFiltros = (f: FiltrosFinanceiro) => {
    setFiltros(f);
    setPage(1);
    setSelecao(new Map());
  };

  const trocarAba = (a: AbaFinanceiro) => {
    setAba(a);
    setSelecao(new Map());
  };

  const alternarStatusFiltro = (s: StatusFinanceiro) =>
    mudarFiltros({ ...filtros, status: filtros.status.length === 1 && filtros.status[0] === s ? [] : [s] });

  // ── seleção
  const alternar = (l: AtendimentoFinanceiro) =>
    setSelecao((atual) => {
      const nova = new Map(atual);
      if (nova.has(l.id)) nova.delete(l.id);
      else nova.set(l.id, l.status_financeiro);
      return nova;
    });

  const alternarPagina = (marcar: boolean) =>
    setSelecao((atual) => {
      const nova = new Map(atual);
      for (const l of linhas) {
        if (marcar) nova.set(l.id, l.status_financeiro);
        else nova.delete(l.id);
      }
      return nova;
    });

  const selecionarTodosDoFiltro = async () => {
    setSelecionandoTodos(true);
    try {
      const p = paraParams(filtros);
      p.set("somenteIds", "1");
      const res = await apiGet(`/api/financeiro/atendimentos?${p}`);
      const d: { success: boolean; itens?: { id: string; status_financeiro: StatusFinanceiro }[]; error?: string } = await res.json();
      if (!res.ok || !d.success || !d.itens) throw new Error(d.error || "Não foi possível selecionar");
      setSelecao(new Map(d.itens.map((i) => [i.id, i.status_financeiro])));
    } catch (e) {
      toast({ title: "Erro ao selecionar", description: e instanceof Error ? e.message : "", variant: "destructive" });
    } finally {
      setSelecionandoTodos(false);
    }
  };

  const porStatusSelecao = useMemo(() => {
    const r: Partial<Record<StatusFinanceiro, number>> = {};
    for (const s of selecao.values()) r[s] = (r[s] ?? 0) + 1;
    return r;
  }, [selecao]);

  const paginaToda = linhas.length > 0 && linhas.every((l) => selecao.has(l.id));

  const confirmarStatus = async (status: StatusFinanceiro, observacao: string) => {
    try {
      const res = await apiPost("/api/financeiro/status", {
        ids: [...selecao.keys()],
        status,
        observacao: observacao.trim() || undefined,
      });
      const d: { success: boolean; alterados?: number; jaNoStatus?: number; ignorados?: number; error?: string } = await res.json();
      if (!res.ok || !d.success) throw new Error(d.error || "Não foi possível alterar o status");
      const extras = [
        d.jaNoStatus ? `${d.jaNoStatus} já estava(m) nesse status` : "",
        d.ignorados ? `${d.ignorados} não encontrado(s) ou não finalizado(s)` : "",
      ].filter(Boolean).join(" · ");
      toast({
        title: `${d.alterados ?? 0} ${d.alterados === 1 ? "atendimento alterado" : "atendimentos alterados"} para ${ROTULO_STATUS_FINANCEIRO[status]}`,
        description: extras || undefined,
      });
      setDialogStatus(false);
      setSelecao(new Map());
      buscar();
    } catch (e) {
      toast({ title: "Erro ao alterar status", description: e instanceof Error ? e.message : "", variant: "destructive" });
    }
  };

  const totalPaginas = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const repasse = aba === "profissionais";

  return (
    <TooltipProvider>
      <div className="space-y-7">
        <PageHeader
          icone={<ArrowLeftRight />}
          titulo="Financeiro"
          subtitulo="Faturamento dos atendimentos (convênios e particulares) e repasse aos profissionais, com envio ao SAP."
          acoes={
            <ActionButton variant="secondary" size="sm" onClick={() => setHistoricoEnvios(true)}>
              <History />
              Histórico de envios
            </ActionButton>
          }
        />

        <Segmented<AbaFinanceiro>
          opcoes={[
            { valor: "atendimentos", rotulo: "Atendimentos", icone: <Stethoscope /> },
            { valor: "profissionais", rotulo: "Profissionais", icone: <Users /> },
          ]}
          valor={aba}
          onChange={trocarAba}
        />

        {/* Indicadores */}
        {resumo && resumoRepasse && (
          repasse ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[1.25fr_1fr_1fr_1fr]">
              <StatCard tom="blue" size="sm" rotulo="Atendimentos" valor={resumoRepasse.atendimentos} icone={<ReceiptText />}
                hint={`${resumoRepasse.profissionais} ${resumoRepasse.profissionais === 1 ? "profissional" : "profissionais"}`} />
              <StatCard tom="lavender" size="sm" rotulo="Valor cobrado" valor={formatBRL(resumoRepasse.valor_cobrado)} icone={<CircleDollarSign />} />
              <StatCard tom="mint" size="sm" rotulo="Repasse" valor={formatBRL(resumoRepasse.valor_repasse)} icone={<HandCoins />} />
              <StatCard tom="peach" size="sm" rotulo="Sem repasse calculado" valor={resumoRepasse.semRepasse} icone={<AlertTriangle />}
                hint="Sem regra de repasse, ou regra percentual sem valor cobrado" />
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {STATUS_FINANCEIRO.map((s) => {
                const ativo = filtros.status.length === 1 && filtros.status[0] === s;
                return (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={ativo}
                    onClick={() => alternarStatusFiltro(s)}
                    title={ativo ? "Mostrar todos os status" : `Mostrar só ${ROTULO_STATUS_FINANCEIRO[s]}`}
                    className={cn(
                      "rounded-3xl text-left transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-ring",
                      ativo && "ring-2 ring-brand"
                    )}
                  >
                    <StatCard
                      tom={TOM_CARTAO[s]}
                      size="sm"
                      rotulo={ROTULO_STATUS_FINANCEIRO[s]}
                      valor={resumo.porStatus[s].quantidade}
                      hint={formatBRL(resumo.porStatus[s].valor)}
                      icone={ICONE_STATUS[s]}
                      className="h-full"
                    />
                  </button>
                );
              })}
            </div>
          )
        )}

        {/* Avisos que pedem correção de cadastro */}
        {resumo && resumo.semValor > 0 && !repasse && (
          <p className="text-[0.8rem] text-ink-3">
            {resumo.semValor} {resumo.semValor === 1 ? "atendimento está" : "atendimentos estão"} sem valor cobrado e
            {resumo.semValor === 1 ? " fica" : " ficam"} fora das somas (“—”, não zero). Confira a tabela do convênio ou o valor particular.
          </p>
        )}
        {repasse && resumoRepasse && resumoRepasse.profissionaisSemCodigoSap > 0 && (
          <p className="flex items-start gap-2 rounded-2xl bg-warning-soft px-4 py-3 text-[0.8rem] text-warning-ink">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {resumoRepasse.profissionaisSemCodigoSap} de {resumoRepasse.profissionais} profissionais deste filtro estão sem código de
            fornecedor no SAP. Sem ele não é possível gerar o Pedido de Compra — cadastre em Profissionais.
          </p>
        )}

        <Panel
          icone={repasse ? <BadgeDollarSign /> : <ReceiptText />}
          titulo={repasse ? "Repasse aos profissionais" : "Atendimentos finalizados"}
          subtitulo={carregando ? "Carregando..." : `${total} ${total === 1 ? "atendimento" : "atendimentos"} no filtro`}
          rodape={
            total > 0 ? (
              <>
                <span>
                  {(page - 1) * PAGE_SIZE + 1} a {Math.min(page * PAGE_SIZE, total)} de {total}
                </span>
                <span className="flex items-center gap-2">
                  <IconButton className="size-9" aria-label="Página anterior" disabled={page <= 1} onClick={() => setPage(page - 1)}>
                    <ChevronLeft />
                  </IconButton>
                  <span className="tabular text-ink-2">{page} / {totalPaginas}</span>
                  <IconButton className="size-9" aria-label="Próxima página" disabled={page >= totalPaginas} onClick={() => setPage(page + 1)}>
                    <ChevronRight />
                  </IconButton>
                </span>
              </>
            ) : undefined
          }
        >
          <div className="space-y-5">
            <FiltrosFinanceiroBarra
              valor={filtros}
              onChange={mudarFiltros}
              profissionais={profissionais}
              convenios={convenios}
              procedimentos={procedimentos}
            />

            {/* Barra de seleção e ações em lote */}
            <div className="flex flex-col gap-3 rounded-2xl bg-surface-muted px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8rem] text-ink-2">
                {selecao.size === 0 ? (
                  <span className="text-ink-3">Selecione atendimentos para as ações em lote.</span>
                ) : (
                  <>
                    <span className="font-semibold text-ink">
                      {selecao.size} {selecao.size === 1 ? "selecionado" : "selecionados"}
                    </span>
                    {paginaToda && selecao.size < total && (
                      <button
                        type="button"
                        className="font-medium text-brand hover:underline disabled:opacity-50"
                        onClick={selecionarTodosDoFiltro}
                        disabled={selecionandoTodos}
                      >
                        {selecionandoTodos ? "Selecionando..." : `Selecionar todos os ${total} do filtro`}
                      </button>
                    )}
                    <button type="button" className="text-ink-3 hover:text-ink hover:underline" onClick={() => setSelecao(new Map())}>
                      Limpar seleção
                    </button>
                  </>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {podeTestarSap && (
                  <ActionButton
                    size="sm"
                    variant="secondary"
                    disabled={selecao.size === 0 || selecao.size > 50}
                    title={selecao.size > 50 ? "No teste, no máximo 50 atendimentos" : "Prévia e envio de teste em homologação"}
                    onClick={() => abrirAcaoSap("teste")}
                  >
                    <FlaskConical />
                    Enviar teste ao SAP
                  </ActionButton>
                )}
                {!repasse && podeAlterar && (
                  <ActionButton size="sm" variant="secondary" onClick={() => setDialogStatus(true)} disabled={selecao.size === 0}>
                    <ListChecks />
                    Alterar status
                  </ActionButton>
                )}
                {podeAlterar && (
                  <>
                    <ActionButton
                      size="sm"
                      variant="secondary"
                      onClick={() => abrirAcaoSap("conciliar")}
                      disabled={selecao.size === 0}
                      title="Consulta no SAP o status dos pedidos dos atendimentos selecionados"
                    >
                      <FileSpreadsheet />
                      Gerar Conciliação
                    </ActionButton>
                    <ActionButton
                      size="sm"
                      onClick={() => abrirAcaoSap("real")}
                      disabled={selecao.size === 0 || selecao.size > 300}
                      title={selecao.size > 300 ? "No máximo 300 atendimentos por envio" : undefined}
                    >
                      {repasse ? <HandCoins /> : <ReceiptText />}
                      {repasse ? "Gerar Repasse" : "Gerar Pedido de Venda"}
                    </ActionButton>
                  </>
                )}
              </div>
            </div>

            {erro ? (
              <p className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">{erro}</p>
            ) : carregando && linhas.length === 0 ? (
              <Carregando texto="Carregando atendimentos..." className="py-12" />
            ) : linhas.length === 0 ? (
              <EstadoVazio
                icone={<ReceiptText />}
                titulo="Nenhum atendimento finalizado"
                texto="Ajuste o período ou os filtros. Só aparecem atendimentos com status Atendido na agenda."
              />
            ) : (
              <div className={cn("relative", carregando && "opacity-60")}>
                {carregando && <Loader2 className="absolute top-3 right-3 size-4 animate-spin text-ink-3" aria-hidden />}
                <TabelaFinanceiro
                  aba={aba}
                  linhas={linhas}
                  selecionados={selecao}
                  onAlternar={alternar}
                  onAlternarPagina={alternarPagina}
                  onHistorico={setHistoricoDe}
                  onVerificar={podeAlterar ? setResolverPedido : undefined}
                />
              </div>
            )}
          </div>
        </Panel>
      </div>

      <AlterarStatusDialog
        open={dialogStatus}
        onOpenChange={setDialogStatus}
        quantidade={selecao.size}
        porStatus={porStatusSelecao}
        onConfirmar={confirmarStatus}
      />
      <HistoricoStatusDialog atendimento={historicoDe} onClose={() => setHistoricoDe(null)} />
      {acaoSap && acaoSap.modo !== "conciliar" && (
        <EnvioSapDialog
          modo={acaoSap.modo}
          open
          onOpenChange={(o) => !o && setAcaoSap(null)}
          tipo={acaoSap.tipo}
          ids={acaoSap.ids}
          onEnviado={aposAcaoSap}
        />
      )}
      {acaoSap?.modo === "conciliar" && (
        <ConciliacaoSapDialog
          open
          onOpenChange={(o) => !o && setAcaoSap(null)}
          tipo={acaoSap.tipo}
          ids={acaoSap.ids}
          onConcluido={aposAcaoSap}
        />
      )}
      <ResolverPedidoDialog pedido={resolverPedido} onClose={() => setResolverPedido(null)} onResolvido={buscar} />
      <HistoricoEnviosDialog open={historicoEnvios} onOpenChange={setHistoricoEnvios} />
    </TooltipProvider>
  );
}

export default function FinanceiroPage() {
  return (
    <ProtectedRoute requiredPermission={{ resource: "relatorios", action: "VIEW" }}>
      <MainLayout>
        <FinanceiroConteudo />
      </MainLayout>
    </ProtectedRoute>
  );
}
