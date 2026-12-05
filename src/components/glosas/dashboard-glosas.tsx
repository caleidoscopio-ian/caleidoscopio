"use client";

import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RTooltip,
  ResponsiveContainer, LineChart, Line, Cell, PieChart, Pie,
} from "recharts";
import {
  TrendingDown, DollarSign, RefreshCw, AlertCircle, CheckCircle2, Clock,
  Layers, BarChartHorizontal, ChartPie, LineChart as IconeLinha,
} from "lucide-react";
import { formatBRL } from "@/lib/preco-procedimento";
import { CATEGORIA_GLOSA_LABEL, STATUS_GLOSA_LABEL } from "@/types/glosa";
import type { CategoriaGlosa, GlosaDashboard, StatusGlosa } from "@/types/glosa";
import { EstadoVazio, Panel, StatCard, StatusPill, type TomStatus } from "@/components/kit";

interface DashboardGlosasProps {
  dashboard: GlosaDashboard;
}

/**
 * Cor da categoria: paleta categórica validada (`--viz-serie-*`, em
 * `.viz-relatorio`), em ordem FIXA pela categoria — a cor segue a entidade,
 * não a posição no ranking. São 8 categorias e 6 slots: as duas últimas
 * dobram no cinza neutro ("dobrar em Outros", regra da paleta).
 */
const COR_CATEGORIA: Record<CategoriaGlosa, string> = {
  ADMINISTRATIVA: "var(--viz-serie-1)",
  TECNICA:        "var(--viz-serie-2)",
  LINEAR:         "var(--viz-serie-3)",
  DUPLICIDADE:    "var(--viz-serie-4)",
  TABELA:         "var(--viz-serie-5)",
  PRAZO:          "var(--viz-serie-6)",
  DOCUMENTACAO:   "var(--ink-4)",
  OUTROS:         "var(--ink-4)",
};

/** Status é ESTADO, não série: usa a paleta de status do tema (com rótulo ao lado). */
const COR_STATUS: Record<StatusGlosa, string> = {
  PENDENTE:   "var(--warning)",
  EM_RECURSO: "var(--info)",
  RECUPERADA: "var(--success)",
  PARCIAL:    "var(--violet)",
  NEGADA:     "var(--danger)",
  ACATADA:    "var(--ink-4)",
};

const TOM_STATUS: Record<StatusGlosa, TomStatus> = {
  PENDENTE:   "warning",
  EM_RECURSO: "info",
  RECUPERADA: "success",
  PARCIAL:    "violet",
  NEGADA:     "danger",
  ACATADA:    "neutral",
};

/** Eixo em reais compacto: "850", "1,2 mil". O antigo `(v/1000).toFixed(0)k` dava "0k" para tudo abaixo de 500. */
function reaisCompacto(v: number): string {
  if (Math.abs(v) >= 1000) return `${(v / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
}

const EIXO = { fontSize: 11, fill: "var(--viz-eixo)" };

function Dica({ titulo, linhas }: { titulo?: string; linhas: { rotulo: string; valor: string; cor?: string }[] }) {
  return (
    <div className="rounded-xl border border-hairline bg-surface px-3 py-2 text-xs shadow-card">
      {titulo && <p className="mb-1 font-semibold text-ink">{titulo}</p>}
      {linhas.map((l) => (
        <div key={l.rotulo} className="flex items-center gap-1.5">
          {l.cor && <span className="size-2 rounded-full" style={{ backgroundColor: l.cor }} aria-hidden />}
          <span className="text-ink-3">{l.rotulo}:</span>
          <span className="tabular font-medium text-ink">{l.valor}</span>
        </div>
      ))}
    </div>
  );
}

/** Barra horizontal fina com ponta arredondada — o desenho do v2. */
function BarrasHorizontais({
  dados,
  cor,
  rotuloValor,
}: {
  dados: { rotulo: string; valor: number; cor?: string }[];
  cor?: string;
  rotuloValor: string;
}) {
  const altura = Math.max(160, dados.length * 44 + 40);
  return (
    <div className="viz-relatorio w-full" style={{ height: altura }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={dados} layout="vertical" margin={{ top: 4, right: 16, left: 4, bottom: 0 }} barCategoryGap="34%">
          <CartesianGrid horizontal={false} stroke="var(--viz-grade)" strokeDasharray="3 4" />
          <XAxis type="number" tickFormatter={reaisCompacto} tick={EIXO} tickLine={false} axisLine={false} />
          <YAxis type="category" dataKey="rotulo" width={110} tick={EIXO} tickLine={false} axisLine={false} />
          <RTooltip
            cursor={{ fill: "var(--viz-grade)", fillOpacity: 0.4 }}
            content={({ active, payload }) => {
              const d = payload?.[0]?.payload as { rotulo: string; valor: number } | undefined;
              if (!active || !d) return null;
              return <Dica titulo={d.rotulo} linhas={[{ rotulo: rotuloValor, valor: formatBRL(d.valor) }]} />;
            }}
          />
          <Bar dataKey="valor" maxBarSize={16} radius={[0, 8, 8, 0]} isAnimationActive={false}>
            {dados.map((d) => (
              <Cell key={d.rotulo} fill={d.cor ?? cor} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function DashboardGlosas({ dashboard }: DashboardGlosasProps) {
  const { resumo, por_categoria, por_convenio, por_status, evolucao_mensal } = dashboard;
  const pctRecup = Math.round(resumo.taxa_recuperacao * 100);
  const pctGlosa = Math.round(resumo.taxa_glosa * 100);

  const dadosCategoria = [...por_categoria]
    .sort((a, b) => b.valor - a.valor)
    .map((c) => ({
      rotulo: CATEGORIA_GLOSA_LABEL[c.categoria as CategoriaGlosa] ?? c.categoria,
      valor: c.valor,
      cor: COR_CATEGORIA[c.categoria as CategoriaGlosa] ?? "var(--ink-4)",
    }));
  const dadosConvenio = por_convenio.slice(0, 8).map((c) => ({ rotulo: c.nome, valor: c.valor }));
  const totalStatus = por_status.reduce((a, s) => a + s.total, 0);

  return (
    <div className="space-y-6">
      {/* KPI cards */}
      <div className="anim-escalonada grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6">
        <StatCard
          tom="blue"
          size="sm"
          icone={<TrendingDown />}
          rotulo="Total de Glosas"
          valor={<span className="text-danger-ink">{resumo.total_glosas}</span>}
          hint={<>{resumo.pendentes} pendentes</>}
        />
        <StatCard
          tom="lavender"
          size="sm"
          icone={<DollarSign />}
          rotulo="Valor Glosado"
          valor={<span className="text-danger-ink">{formatBRL(resumo.valor_glosado_total)}</span>}
          hint={pctGlosa > 0 ? `${pctGlosa}% do faturado` : "no período"}
        />
        <StatCard
          tom="mint"
          size="sm"
          icone={<CheckCircle2 />}
          rotulo="Recuperado"
          valor={<span className="text-success-ink">{formatBRL(resumo.valor_recuperado_total)}</span>}
          hint="via recurso"
        />
        <StatCard
          tom="peach"
          size="sm"
          icone={<Clock />}
          rotulo="Em Recurso"
          valor={<span className="text-brand">{formatBRL(resumo.valor_em_recurso)}</span>}
          hint="aguardando resposta"
        />
        <StatCard
          tom="blue"
          size="sm"
          icone={<RefreshCw />}
          rotulo="Taxa Recuperação"
          valor={
            <span className={pctRecup >= 70 ? "text-success-ink" : pctRecup >= 40 ? "text-warning-ink" : "text-danger-ink"}>
              {pctRecup}%
            </span>
          }
          hint="do valor recorrido"
        />
        <StatCard
          tom="lavender"
          size="sm"
          icone={<AlertCircle />}
          rotulo="Taxa de Glosa"
          valor={
            <span className={pctGlosa <= 5 ? "text-success-ink" : pctGlosa <= 15 ? "text-warning-ink" : "text-danger-ink"}>
              {pctGlosa}%
            </span>
          }
          hint="do faturado"
        />
      </div>

      {/* Gráficos */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel icone={<Layers />} titulo="Glosas por Categoria">
          {dadosCategoria.length === 0 ? (
            <EstadoVazio icone={<Layers />} titulo="Sem dados no período" />
          ) : (
            <BarrasHorizontais dados={dadosCategoria} rotuloValor="Valor glosado" />
          )}
        </Panel>

        <Panel icone={<BarChartHorizontal />} titulo="Glosas por Convênio">
          {dadosConvenio.length === 0 ? (
            <EstadoVazio icone={<BarChartHorizontal />} titulo="Sem dados no período" />
          ) : (
            // Série única (valor glosado): uma cor só, sem legenda
            <BarrasHorizontais dados={dadosConvenio} cor="var(--danger)" rotuloValor="Valor glosado" />
          )}
        </Panel>

        <Panel icone={<ChartPie />} titulo="Status das Glosas">
          {por_status.length === 0 ? (
            <EstadoVazio icone={<ChartPie />} titulo="Sem dados no período" />
          ) : (
            <div className="grid items-center gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
              <div className="viz-relatorio h-[200px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={por_status}
                      dataKey="total"
                      nameKey="status"
                      innerRadius="58%"
                      outerRadius="90%"
                      // vão de 2px na cor da superfície entre as fatias
                      stroke="var(--viz-superficie)"
                      strokeWidth={2}
                      isAnimationActive={false}
                    >
                      {por_status.map((e) => (
                        <Cell key={e.status} fill={COR_STATUS[e.status as StatusGlosa] ?? "var(--ink-4)"} />
                      ))}
                    </Pie>
                    <RTooltip
                      content={({ active, payload }) => {
                        const d = payload?.[0]?.payload as { status: StatusGlosa; total: number } | undefined;
                        if (!active || !d) return null;
                        return (
                          <Dica
                            linhas={[{
                              rotulo: STATUS_GLOSA_LABEL[d.status] ?? d.status,
                              valor: `${d.total} (${totalStatus ? Math.round((d.total / totalStatus) * 100) : 0}%)`,
                              cor: COR_STATUS[d.status],
                            }]}
                          />
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              {/* Legenda é a lista: status com rótulo, nunca só a cor */}
              <ul className="space-y-2">
                {por_status.map((e) => (
                  <li key={e.status} className="flex items-center justify-between gap-3 rounded-full bg-surface-muted py-2 pr-4 pl-2">
                    <StatusPill tom={TOM_STATUS[e.status as StatusGlosa] ?? "neutral"} ponto>
                      {STATUS_GLOSA_LABEL[e.status as StatusGlosa] ?? e.status}
                    </StatusPill>
                    <span className="tabular text-sm font-semibold text-ink">{e.total}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Panel>

        <Panel icone={<IconeLinha />} titulo="Evolução Mensal (últimos 6 meses)">
          <div className="viz-relatorio h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={evolucao_mensal} margin={{ top: 8, right: 16, left: 4, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--viz-grade)" strokeDasharray="3 4" />
                <XAxis dataKey="mes" tick={EIXO} tickLine={false} axisLine={false} />
                <YAxis tickFormatter={reaisCompacto} tick={EIXO} tickLine={false} axisLine={false} width={56} />
                <RTooltip
                  cursor={{ stroke: "var(--viz-grade)" }}
                  content={({ active, payload, label }) => {
                    if (!active || !payload?.length) return null;
                    return (
                      <Dica
                        titulo={String(label ?? "")}
                        linhas={payload.map((p) => ({
                          rotulo: p.dataKey === "glosado" ? "Glosado" : "Recuperado",
                          valor: formatBRL(Number(p.value ?? 0)),
                          cor: p.dataKey === "glosado" ? "var(--danger)" : "var(--success)",
                        }))}
                      />
                    );
                  }}
                />
                <Line type="monotone" dataKey="glosado" stroke="var(--danger)" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--viz-superficie)" }} isAnimationActive={false} />
                <Line type="monotone" dataKey="recuperado" stroke="var(--success)" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--viz-superficie)" }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 flex items-center gap-5 text-xs text-ink-2">
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-danger" aria-hidden />Glosado</span>
            <span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-success" aria-hidden />Recuperado</span>
          </div>
        </Panel>
      </div>
    </div>
  );
}
