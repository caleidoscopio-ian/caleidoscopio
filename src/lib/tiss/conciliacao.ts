// Motor de conciliação (puro) — casa as guias do demonstrativo com os atendimentos.
//
// Ordem das chaves (decisão de 29/11/2026):
//   1. SENHA de autorização — chave primária, capturada no check-in
//   2. Nº da guia do prestador — reserva
//   3. CARTEIRINHA + DIA de realização — só quando a guia não casou por senha.
//      Casa apenas se houver UM atendimento daquele paciente naquele dia; dois
//      ou mais (fono e ABA no mesmo dia) não são adivinhados: a guia fica para
//      revisão. Só mês não basta — o paciente tem vários atendimentos no mês.

import type { GuiaNormalizada } from "./types";

export type StatusConciliacao = "CONCILIADO" | "CONCILIADO_GLOSA" | "NAO_ENCONTRADO" | "REVISAR";

/** Por qual chave a guia casou */
export type CriterioConciliacao = "SENHA" | "GUIA" | "CARTEIRA_DIA";

/** Por que a guia não casou — "AMBIGUO" é o caso que pede revisão humana */
export type MotivoNaoEncontrado = "SEM_CANDIDATO" | "AMBIGUO";

/** Atendimento candidato (vindo do banco) usado na conciliação */
export interface AtendimentoIndexavel {
  agendamentoId: string;
  senha: string | null;
  numero_guia: string | null;
  /** Carteirinhas do paciente (matrícula do cadastro e dos convênios), normalizadas */
  carteiras?: string[];
  /** Dia do atendimento, "yyyy-MM-dd" no fuso da clínica */
  dia?: string | null;
}

export interface GuiaConciliada extends GuiaNormalizada {
  agendamentoId: string | null;
  status_conciliacao: StatusConciliacao;
  criterio: CriterioConciliacao | null;
  motivo_nao_encontrado: MotivoNaoEncontrado | null;
  /** Atendimentos possíveis quando a guia ficou ambígua (para a revisão) */
  candidatos: string[];
}

export interface ResultadoConciliacao {
  guias: GuiaConciliada[];
  total_guias: number;
  guias_conciliadas: number;      // CONCILIADO + CONCILIADO_GLOSA
  guias_com_glosa: number;        // CONCILIADO_GLOSA
  guias_nao_encontradas: number;  // sem atendimento ligado: NAO_ENCONTRADO + REVISAR
  guias_ambiguas: number;         // REVISAR — mais de um atendimento possível
  por_criterio: Record<CriterioConciliacao, number>;
}

const norm = (v: string | null | undefined): string | null => {
  if (!v) return null;
  const s = v.trim().toUpperCase();
  return s === "" ? null : s;
};

/**
 * Carteirinha comparável: só dígitos, sem zeros à esquerda. Operadora e
 * cadastro escrevem a mesma carteira com pontos, traços e zeros diferentes.
 */
export function normalizarCarteira(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = v.replace(/\D/g, "").replace(/^0+/, "");
  return s === "" ? null : s;
}

/**
 * Dia de realização da guia ("yyyy-MM-dd"). O parser grava a data civil do
 * XML como meia-noite; o texto da data é o dado — converter para outro fuso
 * deslocaria o dia.
 */
export function diaDaGuia(dataRealizacao: string | null): string | null {
  return dataRealizacao ? dataRealizacao.slice(0, 10) : null;
}

/**
 * Concilia as guias do demonstrativo contra a lista de atendimentos.
 */
export function conciliarGuias(
  guias: GuiaNormalizada[],
  atendimentos: AtendimentoIndexavel[],
): ResultadoConciliacao {
  // Índices para lookup O(1)
  const porSenha = new Map<string, string>();
  const porGuia = new Map<string, string>();
  const porCarteiraDia = new Map<string, string[]>();
  for (const at of atendimentos) {
    const s = norm(at.senha);
    const g = norm(at.numero_guia);
    if (s && !porSenha.has(s)) porSenha.set(s, at.agendamentoId);
    if (g && !porGuia.has(g)) porGuia.set(g, at.agendamentoId);
    if (at.dia) {
      for (const c of new Set(at.carteiras ?? [])) {
        const k = `${c}|${at.dia}`;
        const lista = porCarteiraDia.get(k);
        if (lista) lista.push(at.agendamentoId);
        else porCarteiraDia.set(k, [at.agendamentoId]);
      }
    }
  }

  // 1ª passada: senha e guia. Os atendimentos casados aqui saem da disputa da
  // 2ª passada — uma guia sem senha não pode "roubar" o atendimento de outra.
  const casadosPorChave = new Set<string>();
  const primeira = guias.map((guia) => {
    const senhaId = (() => { const k = norm(guia.senha); return k ? porSenha.get(k) ?? null : null; })();
    if (senhaId) {
      casadosPorChave.add(senhaId);
      return { agendamentoId: senhaId, criterio: "SENHA" as const };
    }
    const guiaId = (() => { const k = norm(guia.numero_guia_prestador); return k ? porGuia.get(k) ?? null : null; })();
    if (guiaId) {
      casadosPorChave.add(guiaId);
      return { agendamentoId: guiaId, criterio: "GUIA" as const };
    }
    return null;
  });

  // Quantas guias sem chave disputam cada carteirinha + dia: duas guias para o
  // mesmo paciente no mesmo dia não podem cair as duas no mesmo atendimento
  const chaveReserva = (guia: GuiaNormalizada) => {
    const c = normalizarCarteira(guia.numero_carteira);
    const d = diaDaGuia(guia.data_realizacao);
    return c && d ? `${c}|${d}` : null;
  };
  const guiasPorChaveReserva = new Map<string, number>();
  guias.forEach((guia, i) => {
    const k = primeira[i] ? null : chaveReserva(guia);
    if (k) guiasPorChaveReserva.set(k, (guiasPorChaveReserva.get(k) ?? 0) + 1);
  });

  let conciliadas = 0, comGlosa = 0, naoEncontradas = 0, ambiguas = 0;
  const porCriterio: Record<CriterioConciliacao, number> = { SENHA: 0, GUIA: 0, CARTEIRA_DIA: 0 };

  const resultado: GuiaConciliada[] = guias.map((guia, i) => {
    let agendamentoId: string | null = primeira[i]?.agendamentoId ?? null;
    let criterio: CriterioConciliacao | null = primeira[i]?.criterio ?? null;
    let motivo: MotivoNaoEncontrado | null = null;
    let candidatos: string[] = [];

    // 2ª passada: carteirinha + dia, só com candidato único E guia única
    if (!agendamentoId) {
      const k = chaveReserva(guia);
      candidatos = k
        ? [...new Set(porCarteiraDia.get(k) ?? [])].filter((id) => !casadosPorChave.has(id))
        : [];
      const guiasNaMesmaChave = k ? (guiasPorChaveReserva.get(k) ?? 0) : 0;
      if (candidatos.length === 1 && guiasNaMesmaChave === 1) {
        agendamentoId = candidatos[0];
        criterio = "CARTEIRA_DIA";
        candidatos = [];
      } else {
        motivo = candidatos.length > 1 || (candidatos.length === 1 && guiasNaMesmaChave > 1)
          ? "AMBIGUO"
          : "SEM_CANDIDATO";
      }
    }

    let status: StatusConciliacao;
    if (!agendamentoId) {
      // Ambígua não é "não encontrada": existe atendimento, só não dá para
      // saber qual — fica para alguém decidir
      status = motivo === "AMBIGUO" ? "REVISAR" : "NAO_ENCONTRADO";
      naoEncontradas++;
      if (motivo === "AMBIGUO") ambiguas++;
    } else if (guia.valor_glosa > 0) {
      status = "CONCILIADO_GLOSA";
      conciliadas++;
      comGlosa++;
    } else {
      status = "CONCILIADO";
      conciliadas++;
    }
    if (criterio) porCriterio[criterio]++;

    return {
      ...guia,
      agendamentoId,
      status_conciliacao: status,
      criterio,
      motivo_nao_encontrado: motivo,
      candidatos,
    };
  });

  return {
    guias: resultado,
    total_guias: guias.length,
    guias_conciliadas: conciliadas,
    guias_com_glosa: comGlosa,
    guias_nao_encontradas: naoEncontradas,
    guias_ambiguas: ambiguas,
    por_criterio: porCriterio,
  };
}

/** Mapeia o código de glosa TISS para a categoria do nosso enum CategoriaGlosa */
export function mapearCategoriaGlosa(codigo: string | null, descricao: string | null): string {
  const texto = `${codigo ?? ""} ${descricao ?? ""}`.toLowerCase();
  if (texto.includes("duplic")) return "DUPLICIDADE";
  if (texto.includes("prazo") || texto.includes("vencid")) return "PRAZO";
  if (texto.includes("autoriz") || texto.includes("senha")) return "ADMINISTRATIVA";
  if (texto.includes("document") || texto.includes("guia") || texto.includes("assinatura")) return "DOCUMENTACAO";
  if (texto.includes("tabela") || texto.includes("valor") || texto.includes("preço") || texto.includes("preco")) return "TABELA";
  if (texto.includes("tecnic") || texto.includes("técnic") || texto.includes("pertin")) return "TECNICA";
  return "OUTROS";
}
