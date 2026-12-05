import type { OrigemStatusFinanceiro, StatusConciliacao, StatusFinanceiro } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { registrarErroApi } from "@/lib/erro-prisma";

/**
 * Mudança de status financeiro do atendimento — manual (página Financeiro)
 * e automática (XML de glosas, gestão de glosas). Server-only.
 *
 * Toda mudança grava uma linha em `HistoricoStatusFinanceiro` na MESMA
 * transação: não existe troca de status sem registro de quem fez.
 *
 * Regras automáticas só agem a partir de alguns status (`DE_ONDE_*`). Assim
 * reimportar o mesmo XML não desfaz uma correção manual, e "Finalizado"
 * (particular pago) nunca é tocado por automação.
 */

export interface AutorStatus {
  id: string | null;
  nome: string | null;
}

/** XML: só quem ainda está esperando a resposta do convênio */
const DE_ONDE_XML: StatusFinanceiro[] = ["EM_ABERTO", "DS"];
/** Glosa registrada/vinculada: também pode desfazer um "Conciliado" */
const DE_ONDE_GLOSA_REGISTRADA: StatusFinanceiro[] = ["EM_ABERTO", "DS", "CONCILIADO"];
/** Glosa resolvida: inclui Em aberto/DS por causa das glosas anteriores a este controle */
const DE_ONDE_GLOSA_RESOLVIDA: StatusFinanceiro[] = ["EM_ABERTO", "DS", "GLOSADO"];
/** Situações da glosa que dão o atendimento por resolvido (decisão de 29/11/2026) */
const GLOSA_RESOLVIDA = ["RECUPERADA", "ACATADA"] as const;

export class ErroConcorrenciaStatus extends Error {
  constructor() {
    super("Outro usuário alterou estes atendimentos ao mesmo tempo. Recarregue e tente de novo.");
    this.name = "ErroConcorrenciaStatus";
  }
}

type Tx = Parameters<Parameters<typeof prisma.$transaction>[0]>[0];

/**
 * Troca o status dos atendimentos lidos (`atuais`) para `novo` e registra.
 * O update é condicional ao status lido: se alguém mudou no meio, a
 * transação inteira volta.
 */
async function gravar(
  tx: Tx,
  tenantId: string,
  atuais: { id: string; status_financeiro: StatusFinanceiro }[],
  novo: StatusFinanceiro,
  origem: OrigemStatusFinanceiro,
  autor: AutorStatus,
  observacao: string | null
): Promise<number> {
  const porAnterior = new Map<StatusFinanceiro, string[]>();
  for (const a of atuais) {
    if (a.status_financeiro === novo) continue;
    porAnterior.set(a.status_financeiro, [...(porAnterior.get(a.status_financeiro) ?? []), a.id]);
  }

  let alterados = 0;
  for (const [anterior, ids] of porAnterior) {
    // tenant-ok: ids vieram de uma leitura filtrada por paciente.tenantId
    const r = await tx.agendamento.updateMany({
      where: { id: { in: ids }, status_financeiro: anterior },
      data: { status_financeiro: novo },
    });
    if (r.count !== ids.length) throw new ErroConcorrenciaStatus();
    await tx.historicoStatusFinanceiro.createMany({
      data: ids.map((agendamentoId) => ({
        tenantId,
        agendamentoId,
        status_anterior: anterior,
        status_novo: novo,
        origem,
        usuario_id: autor.id,
        usuario_nome: autor.nome,
        observacao,
      })),
    });
    alterados += ids.length;
  }
  return alterados;
}

export interface ResultadoMudancaManual {
  alterados: number;
  /** já estavam no status pedido */
  jaNoStatus: number;
  /** não encontrados na clínica ou não finalizados */
  ignorados: number;
}

/** Mudança manual em lote. Só atendimentos ATENDIDO da clínica. */
export async function mudarStatusManual(args: {
  tenantId: string;
  ids: string[];
  novo: StatusFinanceiro;
  autor: AutorStatus;
  observacao: string | null;
}): Promise<ResultadoMudancaManual> {
  const ids = [...new Set(args.ids)];
  return prisma.$transaction(async (tx) => {
    const atuais = await tx.agendamento.findMany({
      where: { id: { in: ids }, paciente: { tenantId: args.tenantId }, status: "ATENDIDO" },
      select: { id: true, status_financeiro: true },
    });
    const jaNoStatus = atuais.filter((a) => a.status_financeiro === args.novo).length;
    const alterados = await gravar(tx, args.tenantId, atuais, args.novo, "MANUAL", args.autor, args.observacao);
    return { alterados, jaNoStatus, ignorados: ids.length - atuais.length };
  });
}

/** Mudança automática: só age em quem está num dos status `de`. */
async function aplicarAutomatico(args: {
  tenantId: string;
  ids: string[];
  novo: StatusFinanceiro;
  de: StatusFinanceiro[];
  origem: OrigemStatusFinanceiro;
  autor: AutorStatus;
  observacao: string;
}): Promise<number> {
  const ids = [...new Set(args.ids)];
  if (ids.length === 0) return 0;
  return prisma.$transaction(async (tx) => {
    const atuais = await tx.agendamento.findMany({
      where: { id: { in: ids }, paciente: { tenantId: args.tenantId }, status_financeiro: { in: args.de } },
      select: { id: true, status_financeiro: true },
    });
    return gravar(tx, args.tenantId, atuais, args.novo, args.origem, args.autor, args.observacao);
  });
}

/**
 * XML processado: guia casada sem glosa → Conciliado; com glosa (total ou
 * parcial) → Glosado. Atendimento com as duas situações fica Glosado.
 * Vale também para quem ainda está "Em aberto" (esqueceram de marcar DS).
 */
export async function statusPeloXml(args: {
  tenantId: string;
  guias: { agendamentoId: string | null; status_conciliacao: StatusConciliacao }[];
  autor: AutorStatus;
  descricao: string;
}): Promise<{ conciliados: number; glosados: number }> {
  const glosados = new Set<string>();
  const conciliados = new Set<string>();
  for (const g of args.guias) {
    if (!g.agendamentoId) continue;
    if (g.status_conciliacao === "CONCILIADO_GLOSA") glosados.add(g.agendamentoId);
    else if (g.status_conciliacao === "CONCILIADO") conciliados.add(g.agendamentoId);
  }
  for (const id of glosados) conciliados.delete(id);

  const base = { tenantId: args.tenantId, de: DE_ONDE_XML, origem: "XML" as const, autor: args.autor };
  return {
    glosados: await aplicarAutomatico({ ...base, ids: [...glosados], novo: "GLOSADO", observacao: `${args.descricao}: glosa` }),
    conciliados: await aplicarAutomatico({ ...base, ids: [...conciliados], novo: "CONCILIADO", observacao: `${args.descricao}: pagamento confirmado` }),
  };
}

/** Glosa registrada à mão ou vinculada a um atendimento → Glosado */
export async function statusPelaGlosaRegistrada(args: {
  tenantId: string;
  agendamentoId: string;
  autor: AutorStatus;
  observacao: string;
}): Promise<number> {
  return aplicarAutomatico({
    tenantId: args.tenantId,
    ids: [args.agendamentoId],
    novo: "GLOSADO",
    de: DE_ONDE_GLOSA_REGISTRADA,
    origem: "GLOSA",
    autor: args.autor,
    observacao: args.observacao,
  });
}

/**
 * Glosa recuperada ou acatada → Conciliado, mas só quando TODAS as glosas do
 * atendimento estão resolvidas: com outra ainda em recurso, continua Glosado.
 */
export async function statusPelaGlosaResolvida(args: {
  tenantId: string;
  agendamentoId: string;
  autor: AutorStatus;
  observacao: string;
}): Promise<number> {
  const pendentes = await prisma.glosa.count({
    where: {
      tenantId: args.tenantId,
      agendamentoId: args.agendamentoId,
      status: { notIn: [...GLOSA_RESOLVIDA] },
    },
  });
  if (pendentes > 0) return 0;
  return aplicarAutomatico({
    tenantId: args.tenantId,
    ids: [args.agendamentoId],
    novo: "CONCILIADO",
    de: DE_ONDE_GLOSA_RESOLVIDA,
    origem: "GLOSA",
    autor: args.autor,
    observacao: args.observacao,
  });
}

export const glosaResolvida = (status: string): boolean =>
  (GLOSA_RESOLVIDA as readonly string[]).includes(status);

/**
 * Para os ganchos automáticos: a operação principal (importar XML, registrar
 * glosa) já foi gravada quando o status roda. Uma falha aqui não pode
 * transformá-la em erro 500 — fica no log com `ref` e a rota segue.
 */
export async function statusSemDerrubar<T>(
  ctx: { rota: string; acao: string; tenantId?: string; usuarioId?: string },
  fn: () => Promise<T>
): Promise<{ ok: true; valor: T } | { ok: false; ref: string }> {
  try {
    return { ok: true, valor: await fn() };
  } catch (error) {
    const { ref } = registrarErroApi({ ...ctx, acao: `${ctx.acao} (status financeiro)` }, error);
    return { ok: false, ref };
  }
}
