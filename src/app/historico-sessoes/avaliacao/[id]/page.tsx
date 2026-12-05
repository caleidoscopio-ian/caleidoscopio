"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import {
  BarChart3,
  ClipboardCheck,
  FileDown,
  LayoutGrid,
  ListChecks,
  Loader2,
  MessageSquareText,
  Radar as IconeRadar,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import ProtectedRoute from "@/components/ProtectedRoute";
import { MainLayout } from "@/components/main-layout";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ActionButton,
  CampoInfo,
  Carregando,
  EstadoVazio,
  GradeCampos,
  PageHeader,
  Panel,
  PersonAvatar,
  Segmented,
  StatCard,
  StatusPill,
  type TomStatus,
} from "@/components/kit";
import { TODOS, opcoesNivel, usaDimensao } from "@/lib/filtro-tarefas-avaliacao";
import {
  NA,
  corDaFaixa,
  desempenhoPorAtividade,
  distribuicao,
  faixasDaEscala,
  formatarPercentual,
  resumoDaSessao,
  type PontuacaoEscala,
  type TarefaResultado,
} from "@/lib/resultado-avaliacao";

const carregandoGrafico = () => <Skeleton className="h-[320px] w-full rounded-2xl" />;
const GraficoDistribuicaoPorAtividade = dynamic(
  () => import("@/components/avaliacoes/resultado/graficos-resultado").then((m) => m.GraficoDistribuicaoPorAtividade),
  { ssr: false, loading: carregandoGrafico }
);
const RadarAtividades = dynamic(
  () => import("@/components/avaliacoes/resultado/graficos-resultado").then((m) => m.RadarAtividades),
  { ssr: false, loading: carregandoGrafico }
);

interface SessaoResultado {
  id: string;
  status: string;
  iniciada_em: string;
  finalizada_em?: string | null;
  observacoes_gerais?: string | null;
  paciente: { id: string; nome: string };
  profissional: { id: string; nome: string };
  avaliacao: {
    id: string;
    nome: string;
    tipo: string;
    tarefas: TarefaResultado[];
    pontuacoes: PontuacaoEscala[];
  };
  respostas: { id: string; tarefaId: string; pontuacao: number | null; observacao: string | null }[];
}

type Aba = "geral" | "nivel" | "atividade";

const STATUS: Record<string, { rotulo: string; tom: TomStatus }> = {
  EM_ANDAMENTO: { rotulo: "Em andamento", tom: "warning" },
  FINALIZADA: { rotulo: "Finalizada", tom: "success" },
  CANCELADA: { rotulo: "Cancelada", tom: "danger" },
};

const TIPO_AVALIACAO: Record<string, string> = {
  AQUISICAO_HABILIDADES: "Aquisição de Habilidades",
  REDUCAO_COMPORTAMENTOS: "Redução de Comportamentos",
};

const formatarDataHora = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

function duracao(inicio: string, fim?: string | null) {
  if (!fim) return null;
  const minutos = Math.round((new Date(fim).getTime() - new Date(inicio).getTime()) / 60000);
  if (minutos < 60) return `${minutos} min`;
  const horas = Math.floor(minutos / 60);
  // Sessão aberta num dia e finalizada dias depois: "19998 min" não diz nada
  if (horas >= 24) return `${Math.floor(horas / 24)} dia(s)`;
  return `${horas}h${String(minutos % 60).padStart(2, "0")}`;
}

function ResultadoAvaliacaoConteudo() {
  const params = useParams();
  const sessaoId = params.id as string;
  const { user } = useAuth();

  const [sessao, setSessao] = useState<SessaoResultado | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<Aba>("geral");
  const [nivel, setNivel] = useState<string>(TODOS);
  const [exportando, setExportando] = useState(false);

  useEffect(() => {
    if (!user) return;
    const carregar = async () => {
      try {
        setCarregando(true);
        setErro(null);
        const res = await fetch(`/api/sessoes-avaliacao?id=${encodeURIComponent(sessaoId)}`, {
          headers: { "X-User-Data": btoa(JSON.stringify(user)), "X-Auth-Token": user.token },
        });
        const result = await res.json();
        if (!res.ok || !result.success) {
          setErro(result.error || "Não foi possível carregar a avaliação");
          return;
        }
        const dados = result.data as SessaoResultado;
        setSessao(dados);
        // Abre no primeiro nível — é como a avaliação é aplicada
        const niveis = opcoesNivel(dados.avaliacao.tarefas);
        setNivel(usaDimensao(niveis) ? niveis[0].valor : TODOS);
      } catch {
        setErro("Não foi possível carregar a avaliação. Verifique a conexão.");
      } finally {
        setCarregando(false);
      }
    };
    carregar();
  }, [sessaoId, user]);

  const tarefas = useMemo(() => sessao?.avaliacao.tarefas ?? [], [sessao]);
  const respostas = useMemo(() => sessao?.respostas ?? [], [sessao]);
  const faixas = useMemo(
    () => faixasDaEscala(sessao?.avaliacao.pontuacoes ?? [], respostas),
    [sessao, respostas]
  );
  const resumo = useMemo(() => resumoDaSessao(tarefas, respostas), [tarefas, respostas]);
  const distrib = useMemo(() => distribuicao(tarefas, respostas, faixas), [tarefas, respostas, faixas]);
  const niveis = useMemo(() => opcoesNivel(tarefas), [tarefas]);
  const temNiveis = usaDimensao(niveis);
  const atividades = useMemo(
    () => desempenhoPorAtividade(tarefas, respostas, faixas, nivel),
    [tarefas, respostas, faixas, nivel]
  );
  const comResposta = atividades.filter((a) => a.respondidas > 0);
  const semResposta = atividades.length - comResposta.length;
  const rotuloNivel = nivel === TODOS ? "Todos os níveis" : (niveis.find((n) => n.valor === nivel)?.rotulo ?? "");

  const breadcrumbs = [
    { label: "Dashboard", href: "/dashboard" },
    { label: "Histórico de Sessões", href: "/historico-sessoes" },
    { label: "Resultado da Avaliação" },
  ];

  const exportar = async () => {
    if (!sessao) return;
    try {
      setExportando(true);
      const { exportarResultadoAvaliacaoPDF } = await import("@/lib/exportar-resultado-avaliacao");
      const secoes = temNiveis
        ? niveis.map((n) => ({
            rotulo: n.rotulo,
            atividades: desempenhoPorAtividade(tarefas, respostas, faixas, n.valor),
          }))
        : [{ rotulo: "Desempenho por atividade", atividades: desempenhoPorAtividade(tarefas, respostas, faixas) }];
      const dur = duracao(sessao.iniciada_em, sessao.finalizada_em);
      await exportarResultadoAvaliacaoPDF({
        clinica: user?.tenant?.name,
        avaliacao: sessao.avaliacao.nome,
        paciente: sessao.paciente.nome,
        profissional: sessao.profissional.nome,
        dataHora: `${formatarDataHora(sessao.iniciada_em)}${dur ? ` (${dur})` : ""}`,
        status: STATUS[sessao.status]?.rotulo ?? sessao.status,
        resumo,
        faixas,
        distribuicao: distrib,
        niveis: secoes,
        observacoes: sessao.observacoes_gerais,
      });
    } finally {
      setExportando(false);
    }
  };

  if (carregando) {
    return (
      <MainLayout breadcrumbs={breadcrumbs}>
        <Carregando texto="Carregando resultado..." className="py-24" />
      </MainLayout>
    );
  }

  if (erro || !sessao) {
    return (
      <MainLayout breadcrumbs={breadcrumbs}>
        <div className="py-16">
          <EstadoVazio
            icone={<ClipboardCheck />}
            titulo="Avaliação não encontrada"
            texto={erro ?? "Esta sessão de avaliação não existe ou não pertence a esta clínica."}
          />
        </div>
      </MainLayout>
    );
  }

  const status = STATUS[sessao.status] ?? { rotulo: sessao.status, tom: "neutral" as TomStatus };
  const dur = duracao(sessao.iniciada_em, sessao.finalizada_em);

  const seletorNivel = temNiveis && (
    <Select value={nivel} onValueChange={setNivel}>
      <SelectTrigger
        aria-label="Nível"
        className="h-9 w-[13rem] rounded-full border-hairline bg-surface-muted text-[0.8rem]"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {niveis.map((n) => (
          <SelectItem key={n.valor} value={n.valor}>
            {n.rotulo}
          </SelectItem>
        ))}
        <SelectItem value={TODOS}>Todos os níveis</SelectItem>
      </SelectContent>
    </Select>
  );

  const notaSemResposta = semResposta > 0 && (
    <p className="text-xs text-ink-3">
      {semResposta} {semResposta === 1 ? "atividade sem resposta" : "atividades sem resposta"}
      {nivel !== TODOS ? " neste nível" : ""} {semResposta === 1 ? "não aparece" : "não aparecem"} no gráfico —
      sem resposta não é zero.
    </p>
  );

  return (
    <MainLayout breadcrumbs={breadcrumbs}>
      <div className="space-y-7">
        <PageHeader
          voltar={{ href: "/historico-sessoes" }}
          icone={<BarChart3 />}
          titulo={
            <span className="inline-flex flex-wrap items-center gap-3">
              Detalhes da Avaliação
              <StatusPill tom="violet">{sessao.avaliacao.nome}</StatusPill>
            </span>
          }
          subtitulo="Gráficos, indicadores consolidados e resultados por nível e atividade"
          acoes={
            <ActionButton onClick={exportar} disabled={exportando}>
              {exportando ? <Loader2 className="animate-spin" /> : <FileDown />}
              Exportar PDF
            </ActionButton>
          }
        />

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Segmented<Aba>
            opcoes={[
              { valor: "geral", rotulo: "Geral", icone: <LayoutGrid /> },
              { valor: "nivel", rotulo: "Por Nível", icone: <BarChart3 /> },
              { valor: "atividade", rotulo: "Por Atividade", icone: <IconeRadar /> },
            ]}
            valor={aba}
            onChange={setAba}
          />
          <span className="inline-flex items-center gap-2 text-sm text-ink-2">
            <PersonAvatar nome={sessao.paciente.nome} tamanho={28} />
            {sessao.paciente.nome}
          </span>
        </div>

        {aba === "geral" && (
          <>
            <Panel icone={<ClipboardCheck />} titulo="Identificação">
              <GradeCampos>
                <CampoInfo
                  rotulo="Paciente"
                  valor={
                    <span className="inline-flex items-center gap-2">
                      <PersonAvatar nome={sessao.paciente.nome} tamanho={24} />
                      {sessao.paciente.nome}
                    </span>
                  }
                />
                <CampoInfo rotulo="Terapeuta" valor={sessao.profissional.nome} />
                <CampoInfo rotulo="Avaliação" valor={sessao.avaliacao.nome} />
                <CampoInfo
                  rotulo="Tipo"
                  valor={<StatusPill tom="violet">{TIPO_AVALIACAO[sessao.avaliacao.tipo] ?? "Avaliação"}</StatusPill>}
                />
                <CampoInfo
                  rotulo="Status"
                  valor={
                    <StatusPill tom={status.tom} ponto>
                      {status.rotulo}
                    </StatusPill>
                  }
                />
                <CampoInfo
                  rotulo="Data e duração"
                  valor={
                    <span className="tabular">
                      {formatarDataHora(sessao.iniciada_em)}
                      {dur && <span className="text-ink-3"> · {dur}</span>}
                    </span>
                  }
                />
              </GradeCampos>
            </Panel>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[1.25fr_1fr_1fr_1fr]">
              <StatCard tom="blue" size="hero" rotulo="Média geral" valor={formatarPercentual(resumo.media)} hint="das tarefas pontuadas" />
              <StatCard tom="lavender" rotulo="Respondidas" valor={resumo.respondidas} hint={`de ${resumo.total} tarefas`} />
              <StatCard tom="mint" rotulo="N/A" valor={resumo.naoAplicavel} hint="não se aplica" />
              <StatCard tom="peach" rotulo="Sem resposta" valor={resumo.semResposta} hint="fora da média" />
            </div>

            <Panel icone={<BarChart3 />} titulo="Distribuição das pontuações" subtitulo={`Sobre as ${resumo.respondidas} tarefas respondidas`}>
              {resumo.respondidas === 0 ? (
                <EstadoVazio icone={<BarChart3 />} titulo="Nenhuma resposta" texto="Esta sessão não tem tarefas pontuadas." />
              ) : (
                <ul className="viz-escala space-y-3">
                  {distrib.map((d) => (
                    <li key={d.faixa.valor} className="grid grid-cols-[9rem_1fr_5.5rem] items-center gap-3 text-sm">
                      <span className="truncate text-ink-2">{d.faixa.rotulo}</span>
                      <span className="h-2.5 overflow-hidden rounded-full bg-surface-sunken">
                        <span
                          className="block h-full rounded-full"
                          style={{ width: `${d.percentual}%`, backgroundColor: corDaFaixa(d.faixa, faixas) }}
                        />
                      </span>
                      <span className="tabular text-right text-xs text-ink-3">
                        {d.quantidade} ({formatarPercentual(d.percentual, 0)})
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <RespostasPorTarefa sessao={sessao} />

            {sessao.observacoes_gerais && (
              <Panel icone={<MessageSquareText />} titulo="Observações gerais">
                <p className="text-sm whitespace-pre-line text-ink-2">{sessao.observacoes_gerais}</p>
              </Panel>
            )}
          </>
        )}

        {aba === "nivel" && (
          <Panel
            icone={<BarChart3 />}
            titulo={`Desempenho por nível — ${rotuloNivel}`}
            subtitulo="Distribuição percentual das pontuações por atividade"
            acoes={seletorNivel}
          >
            {comResposta.length === 0 ? (
              <EstadoVazio
                icone={<BarChart3 />}
                titulo="Nenhuma resposta"
                texto={nivel !== TODOS ? "Nenhuma tarefa deste nível foi pontuada." : "Nenhuma tarefa foi pontuada."}
              />
            ) : (
              <div className="space-y-6">
                <div className="space-y-2">
                  <GraficoDistribuicaoPorAtividade linhas={comResposta} faixas={faixas} />
                  {notaSemResposta}
                </div>

                <div className="space-y-3">
                  <p className="text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase">
                    Detalhamento por atividade
                  </p>
                  <ul className="viz-escala grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {atividades.map((a) => (
                      <li key={a.chave} className="rounded-2xl bg-surface-muted p-4">
                        <div className="flex items-start justify-between gap-3">
                          <p className="text-[0.8rem] font-semibold text-ink uppercase">{a.rotulo}</p>
                          <span className="tabular shrink-0 text-sm font-semibold text-ink">
                            {formatarPercentual(a.media)}
                          </span>
                        </div>
                        <p className="tabular mt-0.5 text-xs text-ink-3">
                          {a.respondidas} de {a.totalTarefas} respondidas
                        </p>
                        {a.respondidas > 0 && (
                          <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {faixas
                              .filter((f) => (a.quantidades[f.valor] ?? 0) > 0)
                              .map((f) => (
                                <span
                                  key={f.valor}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 text-[0.72rem] text-ink-2"
                                >
                                  <span
                                    className="size-2 rounded-sm"
                                    style={{ backgroundColor: corDaFaixa(f, faixas) }}
                                    aria-hidden
                                  />
                                  {f.valor === NA ? "N/A" : f.rotulo.replace(/ \(.*\)$/, "")}
                                  <span className="tabular font-semibold text-ink">
                                    {formatarPercentual(a.percentuais[f.valor], 0)}
                                  </span>
                                </span>
                              ))}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </Panel>
        )}

        {aba === "atividade" && (
          <Panel
            icone={<IconeRadar />}
            titulo="Desempenho por atividade"
            subtitulo={`Média das pontuações por atividade — ${rotuloNivel}`}
            acoes={seletorNivel}
          >
            {comResposta.length === 0 ? (
              <EstadoVazio
                icone={<IconeRadar />}
                titulo="Nenhuma resposta"
                texto={nivel !== TODOS ? "Nenhuma tarefa deste nível foi pontuada." : "Nenhuma tarefa foi pontuada."}
              />
            ) : (
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
                <div className="space-y-2">
                  {comResposta.length >= 3 ? (
                    <RadarAtividades linhas={comResposta} />
                  ) : (
                    <p className="rounded-2xl bg-surface-muted p-4 text-sm text-ink-3">
                      O radar precisa de pelo menos 3 atividades com resposta. Veja a pontuação na lista ao lado.
                    </p>
                  )}
                  {notaSemResposta}
                </div>

                <div className="rounded-[1.25rem] border border-hairline bg-surface p-4">
                  <p className="mb-3 text-sm font-semibold text-ink">
                    Pontuação por atividade ({atividades.length})
                  </p>
                  <ul className="viz-escala scrollbar-none max-h-[22rem] space-y-1 overflow-y-auto pr-1">
                    {atividades.map((a) => (
                      <li
                        key={a.chave}
                        className="grid grid-cols-[minmax(0,1fr)_5rem_3.25rem] items-center gap-3 border-b border-hairline py-2.5 last:border-none"
                      >
                        <span className="truncate text-[0.8rem] text-ink-2 uppercase" title={a.rotulo}>
                          {a.rotulo}
                        </span>
                        <span className="h-2 overflow-hidden rounded-full bg-surface-sunken">
                          {a.media !== null && (
                            <span
                              className="block h-full rounded-full bg-[var(--viz-ordinal-4)]"
                              style={{ width: `${a.media}%` }}
                            />
                          )}
                        </span>
                        <span className="tabular text-right text-xs font-semibold text-ink">
                          {formatarPercentual(a.media, 0)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </Panel>
        )}
      </div>
    </MainLayout>
  );
}

/** Lista de respostas por tarefa, recolhida: são até 150 linhas. */
function RespostasPorTarefa({ sessao }: { sessao: SessaoResultado }) {
  const porTarefa = new Map(sessao.respostas.map((r) => [r.tarefaId, r]));
  const respondidas = sessao.avaliacao.tarefas.filter((t) => {
    const r = porTarefa.get(t.id);
    return r && (r.pontuacao !== null || r.observacao);
  });
  if (respondidas.length === 0) return null;

  return (
    <Panel icone={<ListChecks />} titulo="Respostas por tarefa" subtitulo={`${respondidas.length} tarefas com resposta`}>
      <details className="group">
        <summary className="cursor-pointer text-sm font-medium text-brand select-none">
          <span className="group-open:hidden">Mostrar respostas</span>
          <span className="hidden group-open:inline">Ocultar respostas</span>
        </summary>
        <ol className="mt-4 space-y-1">
          {respondidas.map((t) => {
            const r = porTarefa.get(t.id)!;
            return (
              <li key={t.id} className="grid grid-cols-[auto_1fr] gap-3 border-b border-hairline py-3 last:border-none">
                <span className="tabular grid size-7 place-items-center rounded-full bg-surface-muted text-xs font-semibold text-ink-2">
                  {t.ordem ?? "–"}
                </span>
                <div className="min-w-0 space-y-1.5">
                  <p className="text-sm text-ink">{t.pergunta}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {t.nivel && <StatusPill tom="neutral">{t.nivel.descricao}</StatusPill>}
                    {t.habilidade && <StatusPill tom="neutral">{t.habilidade.habilidade}</StatusPill>}
                    <StatusPill tom={r.pontuacao === null ? "neutral" : r.pontuacao === NA ? "warning" : "info"}>
                      {r.pontuacao === null ? "Não pontuada" : r.pontuacao === NA ? "N/A" : `${r.pontuacao}%`}
                    </StatusPill>
                  </div>
                  {r.observacao && <p className="text-xs text-ink-3">Obs: {r.observacao}</p>}
                </div>
              </li>
            );
          })}
        </ol>
      </details>
    </Panel>
  );
}

export default function ResultadoAvaliacaoPage() {
  return (
    <ProtectedRoute requiredPermission={{ resource: "sessoes", action: "VIEW" }}>
      <ResultadoAvaliacaoConteudo />
    </ProtectedRoute>
  );
}
