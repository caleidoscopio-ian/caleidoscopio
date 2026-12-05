"use client";

/**
 * Gráficos do resultado da avaliação (AVA-03). Entram por `next/dynamic`: o
 * recharts pesa ~130 kB e só serve a quem abre as abas Por Nível / Por
 * Atividade. Cores da escala em `.viz-escala` (globals.css) — rampa ordinal
 * validada, não as séries categóricas.
 */

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  corDaFaixa,
  formatarPercentual,
  type DesempenhoAtividade,
  type FaixaEscala,
} from "@/lib/resultado-avaliacao";

const chaveFaixa = (valor: number) => `f${valor}`;

function encurtar(texto: string, max: number) {
  return texto.length > max ? `${texto.slice(0, max - 1)}…` : texto;
}

function Dica({
  titulo,
  linhas,
}: {
  titulo: string;
  linhas: { rotulo: string; valor: string; cor?: string }[];
}) {
  return (
    <div className="rounded-xl border border-hairline bg-surface px-3 py-2 text-xs shadow-card">
      <p className="font-semibold text-ink">{titulo}</p>
      <div className="mt-1 space-y-0.5">
        {linhas.map((l) => (
          <div key={l.rotulo} className="flex items-center gap-1.5">
            {l.cor && <span className="size-2 shrink-0 rounded-sm" style={{ backgroundColor: l.cor }} aria-hidden />}
            <span className="text-ink-3">{l.rotulo}:</span>
            <span className="tabular font-medium text-ink">{l.valor}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/**
 * Uma barra 100% empilhada por atividade, uma faixa por valor da escala.
 * Horizontal porque os nomes são longos ("Comportamento Vocal Espontâneo") —
 * na vertical teriam de ser girados, e rótulo girado não se lê.
 */
export function GraficoDistribuicaoPorAtividade({
  linhas,
  faixas,
}: {
  linhas: DesempenhoAtividade[];
  faixas: FaixaEscala[];
}) {
  const dados = linhas.map((l) => ({
    rotulo: l.rotulo,
    ...Object.fromEntries(faixas.map((f) => [chaveFaixa(f.valor), l.percentuais[f.valor] ?? 0])),
    _linha: l,
  }));
  const altura = Math.max(180, linhas.length * 36 + 72);
  const ultimaComValor = (l: DesempenhoAtividade) =>
    [...faixas].reverse().find((f) => (l.quantidades[f.valor] ?? 0) > 0)?.valor;

  return (
    <div className="viz-escala w-full" style={{ height: altura }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={dados} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 4 }} barCategoryGap="30%">
          <CartesianGrid horizontal={false} stroke="var(--viz-grade)" strokeWidth={1} />
          <XAxis
            type="number"
            domain={[0, 100]}
            ticks={[0, 25, 50, 75, 100]}
            tickFormatter={(v: number) => `${v}%`}
            tick={{ fontSize: 11, fill: "var(--viz-eixo)" }}
            tickLine={false}
            axisLine={{ stroke: "var(--viz-grade)" }}
          />
          <YAxis
            type="category"
            dataKey="rotulo"
            width={168}
            tick={{ fontSize: 11, fill: "var(--viz-eixo)" }}
            tickFormatter={(v: string) => encurtar(v, 26)}
            tickLine={false}
            axisLine={false}
          />
          <Tooltip
            cursor={{ fill: "var(--viz-grade)", fillOpacity: 0.35 }}
            content={({ active, payload }) => {
              const linha = (payload?.[0]?.payload as { _linha?: DesempenhoAtividade } | undefined)?._linha;
              if (!active || !linha) return null;
              return (
                <Dica
                  titulo={linha.rotulo}
                  linhas={[
                    ...faixas
                      .filter((f) => (linha.quantidades[f.valor] ?? 0) > 0)
                      .map((f) => ({
                        rotulo: f.rotulo,
                        valor: `${linha.quantidades[f.valor]} (${formatarPercentual(linha.percentuais[f.valor], 0)})`,
                        cor: corDaFaixa(f, faixas),
                      })),
                    { rotulo: "Respondidas", valor: `${linha.respondidas} de ${linha.totalTarefas}` },
                  ]}
                />
              );
            }}
          />
          <Legend
            verticalAlign="top"
            align="left"
            height={32}
            iconType="square"
            iconSize={10}
            formatter={(v) => <span className="text-xs text-ink-2">{v}</span>}
          />
          {faixas.map((f) => (
            <Bar
              key={f.valor}
              dataKey={chaveFaixa(f.valor)}
              name={f.rotulo}
              stackId="escala"
              fill={corDaFaixa(f, faixas)}
              maxBarSize={22}
              // vão de 2px na cor da superfície entre os segmentos
              stroke="var(--viz-superficie)"
              strokeWidth={2}
              isAnimationActive={false}
              // ponta arredondada só no fim da barra, onde a soma chega a 100%
              shape={(props: unknown) => {
                const p = props as {
                  x: number; y: number; width: number; height: number; fill: string;
                  payload: { _linha: DesempenhoAtividade };
                };
                if (!p.width || p.width <= 0) return <g />;
                const fim = ultimaComValor(p.payload._linha) === f.valor;
                const r = fim ? Math.min(4, p.height / 2, p.width / 2) : 0;
                const { x, y, width: w, height: h } = p;
                const d = r
                  ? `M${x},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h - r}Q${x + w},${y + h} ${x + w - r},${y + h}H${x}Z`
                  : `M${x},${y}H${x + w}V${y + h}H${x}Z`;
                return <path d={d} fill={p.fill} stroke="var(--viz-superficie)" strokeWidth={2} />;
              }}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/**
 * Radar da média por atividade — o "perfil" do paciente na avaliação. Série
 * única, então sem legenda. Só entram atividades com média (sem resposta
 * não é zero); com menos de 3 o radar não forma figura e a tela mostra só a
 * lista.
 */
export function RadarAtividades({ linhas }: { linhas: DesempenhoAtividade[] }) {
  const dados = linhas
    .filter((l) => l.media !== null)
    .map((l) => ({ rotulo: l.rotulo, media: Number((l.media ?? 0).toFixed(1)), _linha: l }));

  return (
    <div className="viz-escala h-[360px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <RadarChart data={dados} outerRadius="70%" margin={{ top: 8, right: 24, bottom: 8, left: 24 }}>
          <PolarGrid stroke="var(--viz-grade)" />
          <PolarAngleAxis
            dataKey="rotulo"
            tick={{ fontSize: 10, fill: "var(--viz-eixo)" }}
            tickFormatter={(v: string) => encurtar(v, 18)}
          />
          <PolarRadiusAxis
            domain={[0, 100]}
            tickCount={5}
            angle={90}
            tick={{ fontSize: 9, fill: "var(--viz-eixo)" }}
            axisLine={false}
          />
          <Tooltip
            content={({ active, payload }) => {
              const linha = (payload?.[0]?.payload as { _linha?: DesempenhoAtividade } | undefined)?._linha;
              if (!active || !linha) return null;
              return (
                <Dica
                  titulo={linha.rotulo}
                  linhas={[
                    { rotulo: "Média", valor: formatarPercentual(linha.media) },
                    { rotulo: "Respondidas", valor: `${linha.respondidas} de ${linha.totalTarefas}` },
                  ]}
                />
              );
            }}
          />
          <Radar
            dataKey="media"
            name="Média"
            stroke="var(--viz-ordinal-4)"
            strokeWidth={2}
            fill="var(--viz-ordinal-4)"
            fillOpacity={0.18}
            dot={{ r: 3.5, fill: "var(--viz-ordinal-4)", stroke: "var(--viz-superficie)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </RadarChart>
      </ResponsiveContainer>
    </div>
  );
}
