/**
 * Resultado de uma sessão de avaliação (AVA-03): resumo, distribuição das
 * pontuações e desempenho por atividade (habilidade/domínio), filtrável por
 * nível. Funções puras — a tela, o gráfico e o PDF leem os mesmos números.
 *
 * Três decisões que valem para tudo aqui:
 *
 * - **A escala é a da avaliação**, não fixa. VB-MAPP pontua 0/50/100, o
 *   Socially Savvy 0/25/50/100 + N/A. Cada valor da escala vira uma faixa.
 * - **Média ignora N/A** (-1): "não se aplica" não é zero. Percentual de cada
 *   faixa é sobre as tarefas respondidas, N/A incluído como faixa própria.
 * - **Atividade sem resposta tem média `null`**, nunca 0. Sem dado não há
 *   desempenho — o gráfico a deixa de fora e diz quantas ficaram.
 */

import { TODOS, SEM, chaveHabilidade, chaveNivel, type TarefaFiltravel } from "@/lib/filtro-tarefas-avaliacao";

export const NA = -1;

export interface TarefaResultado extends TarefaFiltravel {
  ordem: number | null;
  pergunta: string;
  numero?: number | null;
}

export interface PontuacaoEscala {
  tipo: string;
  valor: number;
}

export interface RespostaResultado {
  tarefaId: string;
  pontuacao: number | null;
  observacao?: string | null;
}

export const ROTULO_PONTUACAO: Record<string, string> = {
  SEMPRE_100: "Sempre",
  FREQUENTEMENTE_75: "Frequentemente",
  AS_VEZES_50: "Às vezes",
  RARAMENTE_25: "Raramente",
  NUNCA_0: "Nunca",
  NAO_SE_APLICA: "Não se aplica",
};

export interface FaixaEscala {
  valor: number;
  /** "Sempre (100%)" — o nome que a avaliação usa, com o valor */
  rotulo: string;
  /** Posição na escala ordinal, 0 = pior. N/A fica fora (-1). */
  posicao: number;
}

/**
 * Faixas da escala, da MAIOR para a menor (ordem de leitura: o melhor
 * resultado primeiro), com N/A por último quando a avaliação o tem.
 * Valores que aparecem nas respostas mas não estão na escala cadastrada
 * (escala alterada depois da sessão) entram também — sumir com resposta
 * gravada esconderia dado.
 */
export function faixasDaEscala(pontuacoes: PontuacaoEscala[], respostas: RespostaResultado[]): FaixaEscala[] {
  const rotuloPorValor = new Map<number, string>();
  for (const p of pontuacoes) {
    if (!rotuloPorValor.has(p.valor)) rotuloPorValor.set(p.valor, ROTULO_PONTUACAO[p.tipo] ?? p.tipo);
  }
  for (const r of respostas) {
    if (r.pontuacao !== null && !rotuloPorValor.has(r.pontuacao)) rotuloPorValor.set(r.pontuacao, "");
  }

  const ordinais = [...rotuloPorValor.keys()].filter((v) => v !== NA).sort((a, b) => a - b);
  const faixas: FaixaEscala[] = ordinais
    .map((valor, posicao) => {
      const nome = rotuloPorValor.get(valor);
      return { valor, posicao, rotulo: nome ? `${nome} (${valor}%)` : `${valor}%` };
    })
    .reverse();

  if (rotuloPorValor.has(NA)) faixas.push({ valor: NA, posicao: -1, rotulo: "N/A" });
  return faixas;
}

/**
 * Cor da faixa na rampa ordinal (`.viz-escala` em globals.css). Distribui as
 * N faixas da escala pelos 5 passos validados: 3 valores → passos 1, 3, 5.
 */
export function corDaFaixa(faixa: FaixaEscala, faixas: FaixaEscala[]): string {
  if (faixa.valor === NA) return "var(--viz-na)";
  const n = faixas.filter((f) => f.valor !== NA).length;
  const passo = n <= 1 ? 5 : Math.round(1 + (faixa.posicao * 4) / (n - 1));
  return `var(--viz-ordinal-${passo})`;
}

const media = (valores: number[]) =>
  valores.length > 0 ? valores.reduce((a, b) => a + b, 0) / valores.length : null;

function mapaRespostas(respostas: RespostaResultado[]) {
  return new Map(respostas.map((r) => [r.tarefaId, r.pontuacao]));
}

export interface Resumo {
  total: number;
  respondidas: number;
  naoAplicavel: number;
  semResposta: number;
  /** Média 0–100 das respostas válidas (sem N/A); null sem nenhuma */
  media: number | null;
}

export function resumoDaSessao(tarefas: TarefaResultado[], respostas: RespostaResultado[]): Resumo {
  const porTarefa = mapaRespostas(respostas);
  const pontuacoes = tarefas
    .map((t) => porTarefa.get(t.id))
    .filter((p): p is number => p !== null && p !== undefined);
  const validas = pontuacoes.filter((p) => p !== NA);
  return {
    total: tarefas.length,
    respondidas: pontuacoes.length,
    naoAplicavel: pontuacoes.length - validas.length,
    semResposta: tarefas.length - pontuacoes.length,
    media: media(validas),
  };
}

export interface LinhaDistribuicao {
  faixa: FaixaEscala;
  quantidade: number;
  /** Sobre as respondidas (0–100) */
  percentual: number;
}

export function distribuicao(
  tarefas: TarefaResultado[],
  respostas: RespostaResultado[],
  faixas: FaixaEscala[]
): LinhaDistribuicao[] {
  const porTarefa = mapaRespostas(respostas);
  const pontuacoes = tarefas
    .map((t) => porTarefa.get(t.id))
    .filter((p): p is number => p !== null && p !== undefined);
  return faixas.map((faixa) => {
    const quantidade = pontuacoes.filter((p) => p === faixa.valor).length;
    return {
      faixa,
      quantidade,
      percentual: pontuacoes.length > 0 ? (quantidade / pontuacoes.length) * 100 : 0,
    };
  });
}

export interface DesempenhoAtividade {
  chave: string;
  rotulo: string;
  totalTarefas: number;
  respondidas: number;
  /** Quantidade por valor da escala (inclui -1 para N/A) */
  quantidades: Record<number, number>;
  /** Percentual por valor, sobre as respondidas */
  percentuais: Record<number, number>;
  media: number | null;
}

/**
 * Desempenho por atividade (habilidade) dentro de um nível — `TODOS` soma os
 * níveis. Ordem: a de cadastro da habilidade, "Sem atividade" por último.
 */
export function desempenhoPorAtividade(
  tarefas: TarefaResultado[],
  respostas: RespostaResultado[],
  faixas: FaixaEscala[],
  nivel: string = TODOS
): DesempenhoAtividade[] {
  const porTarefa = mapaRespostas(respostas);
  const doNivel = nivel === TODOS ? tarefas : tarefas.filter((t) => chaveNivel(t) === nivel);

  const grupos = new Map<string, { rotulo: string; ordem: number; tarefas: TarefaResultado[] }>();
  for (const t of doNivel) {
    const chave = chaveHabilidade(t);
    const g = grupos.get(chave);
    if (g) g.tarefas.push(t);
    else
      grupos.set(chave, {
        rotulo: t.habilidade?.habilidade ?? "Sem atividade",
        ordem: chave === SEM ? Number.POSITIVE_INFINITY : (t.habilidade?.ordem ?? 0),
        tarefas: [t],
      });
  }

  return [...grupos.entries()]
    .sort((a, b) => a[1].ordem - b[1].ordem || a[1].rotulo.localeCompare(b[1].rotulo, "pt-BR"))
    .map(([chave, g]) => {
      const pontuacoes = g.tarefas
        .map((t) => porTarefa.get(t.id))
        .filter((p): p is number => p !== null && p !== undefined);
      const quantidades: Record<number, number> = {};
      const percentuais: Record<number, number> = {};
      for (const f of faixas) {
        const q = pontuacoes.filter((p) => p === f.valor).length;
        quantidades[f.valor] = q;
        percentuais[f.valor] = pontuacoes.length > 0 ? (q / pontuacoes.length) * 100 : 0;
      }
      return {
        chave,
        rotulo: g.rotulo,
        totalTarefas: g.tarefas.length,
        respondidas: pontuacoes.length,
        quantidades,
        percentuais,
        media: media(pontuacoes.filter((p) => p !== NA)),
      };
    });
}

/** "62,2%" — vírgula decimal; inteiro quando não há fração. */
export function formatarPercentual(valor: number | null, casas = 1): string {
  if (valor === null) return "—";
  const arredondado = Number(valor.toFixed(casas));
  return `${Number.isInteger(arredondado) ? arredondado : arredondado.toFixed(casas).replace(".", ",")}%`;
}
