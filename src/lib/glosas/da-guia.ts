import type { Prisma, PrismaClient } from "@prisma/client";
import { mapearCategoriaGlosa, normalizarCarteira } from "@/lib/tiss/conciliacao";
import { calcularPrazoRecurso, PRAZO_RECURSO_PADRAO_DIAS } from "@/lib/glosas/prazo";

/**
 * Toda guia GLOSADA do demonstrativo vira glosa no Detalhamento — casada com
 * atendimento ou não (decisão de 29/11/2026). Antes só a casada virava glosa,
 * e a sem vínculo sumia dos números: R$ 1.900 na Espaço Singular estavam
 * nessa situação, fora do controle de recurso.
 *
 * Idempotente: a `chave_guia` identifica a guia entre reimportações do mesmo
 * arquivo (a reimportação apaga e recria as guias), então reimportar religa a
 * glosa existente em vez de duplicar. Nunca apaga nem rebaixa glosa existente.
 */

type Db = PrismaClient | Prisma.TransactionClient;

interface GuiaGlosada {
  id: string;
  agendamentoId: string | null;
  numero_guia_operadora: string | null;
  numero_guia_prestador: string | null;
  senha: string | null;
  numero_carteira: string | null;
  data_realizacao: Date | null;
  valor_informado: Prisma.Decimal | number;
  valor_glosa: Prisma.Decimal | number;
  codigo_glosa: string | null;
  descricao_glosa: string | null;
}

/** Identidade da guia entre reimportações. Sem nenhum identificador, não há como deduplicar. */
export function chaveDaGuia(
  operadora: { registro_ans: string | null; operadora_nome: string | null },
  g: Pick<GuiaGlosada, "numero_guia_operadora" | "numero_guia_prestador" | "senha" | "numero_carteira" | "data_realizacao">
): string | null {
  const origem = (operadora.registro_ans || operadora.operadora_nome || "").trim().toUpperCase();
  const id =
    g.numero_guia_operadora?.trim() ||
    g.numero_guia_prestador?.trim() ||
    g.senha?.trim().toUpperCase() ||
    (normalizarCarteira(g.numero_carteira) && g.data_realizacao
      ? `${normalizarCarteira(g.numero_carteira)}@${g.data_realizacao.toISOString().slice(0, 10)}`
      : null);
  return id ? `${origem}|${id}` : null;
}

export interface ResultadoSincronizacao {
  criadas: number;
  religadas: number;
}

export async function sincronizarGlosasDoDemonstrativo(
  db: Db,
  args: {
    tenantId: string;
    demonstrativoId: string;
    /** Convênio escolhido no upload (já validado contra o tenant) */
    convenioId: string | null;
    usuario: { id: string; nome: string };
  }
): Promise<ResultadoSincronizacao> {
  const { tenantId, demonstrativoId, usuario } = args;

  const demo = await db.demonstrativoImportacao.findFirst({
    where: { id: demonstrativoId, tenantId },
    select: { numero_demonstrativo: true, operadora_nome: true, registro_ans: true, data_emissao: true, createdAt: true },
  });
  if (!demo) return { criadas: 0, religadas: 0 };

  const guias: GuiaGlosada[] = await db.demonstrativoGuia.findMany({
    where: { demonstrativoId, tenantId, valor_glosa: { gt: 0 } },
    select: {
      id: true, agendamentoId: true, numero_guia_operadora: true, numero_guia_prestador: true,
      senha: true, numero_carteira: true, data_realizacao: true, valor_informado: true,
      valor_glosa: true, codigo_glosa: true, descricao_glosa: true,
    },
  });
  if (guias.length === 0) return { criadas: 0, religadas: 0 };

  // Paciente: do atendimento casado; senão o provável, pela carteirinha
  const agendamentos = await db.agendamento.findMany({
    where: { id: { in: guias.flatMap((g) => (g.agendamentoId ? [g.agendamentoId] : [])) }, paciente: { tenantId } },
    select: { id: true, pacienteId: true, paciente: { select: { convenioId: true } } },
  });
  const agPorId = new Map(agendamentos.map((a) => [a.id, a]));

  const carteiras = new Set(guias.map((g) => normalizarCarteira(g.numero_carteira)).filter((c): c is string => !!c));
  const pacientePorCarteira = new Map<string, { id: string; convenioId: string | null }>();
  if (carteiras.size > 0) {
    const pacientes = await db.paciente.findMany({
      where: { tenantId, OR: [{ matricula: { not: null } }, { convenios: { some: { numero_carteirinha: { not: null } } } }] },
      select: { id: true, convenioId: true, matricula: true, convenios: { select: { numero_carteirinha: true, convenioId: true } } },
    });
    for (const p of pacientes) {
      const cands: [string | null, string | null][] = [
        [p.matricula, p.convenioId],
        ...p.convenios.map((c): [string | null, string | null] => [c.numero_carteirinha, c.convenioId]),
      ];
      for (const [cart, conv] of cands) {
        const k = normalizarCarteira(cart);
        if (k && carteiras.has(k) && !pacientePorCarteira.has(k)) pacientePorCarteira.set(k, { id: p.id, convenioId: conv });
      }
    }
  }

  // Prazo por convênio
  const convenioIds = new Set<string>();
  if (args.convenioId) convenioIds.add(args.convenioId);
  for (const a of agendamentos) if (a.paciente.convenioId) convenioIds.add(a.paciente.convenioId);
  for (const p of pacientePorCarteira.values()) if (p.convenioId) convenioIds.add(p.convenioId);
  const prazos = new Map(
    (await db.convenio.findMany({
      where: { id: { in: [...convenioIds] }, tenantId },
      select: { id: true, prazo_recurso_dias: true },
    })).map((c) => [c.id, c.prazo_recurso_dias])
  );

  const base = demo.data_emissao ?? demo.createdAt;
  let criadas = 0, religadas = 0;

  for (const g of guias) {
    const chave = chaveDaGuia(demo, g);
    const ag = g.agendamentoId ? agPorId.get(g.agendamentoId) : undefined;
    const provavel = pacientePorCarteira.get(normalizarCarteira(g.numero_carteira) ?? "");
    const pacienteId = ag?.pacienteId ?? provavel?.id ?? null;
    const convenioId = args.convenioId ?? ag?.paciente.convenioId ?? provavel?.convenioId ?? null;
    const prazo = calcularPrazoRecurso(base, (convenioId && prazos.get(convenioId)) || PRAZO_RECURSO_PADRAO_DIAS);

    // 1. Já existe glosa desta guia (reimportação): religa, completa o que faltar
    let existente = chave
      ? await db.glosa.findFirst({ where: { tenantId, chave_guia: chave }, select: { id: true, agendamentoId: true, pacienteId: true, prazo_recurso: true } })
      : null;
    // 2. Glosa já registrada para o mesmo atendimento (manual ou importação antiga sem chave)
    if (!existente && g.agendamentoId) {
      existente = await db.glosa.findFirst({
        where: { tenantId, agendamentoId: g.agendamentoId, chave_guia: null },
        select: { id: true, agendamentoId: true, pacienteId: true, prazo_recurso: true },
      });
    }

    if (existente) {
      await db.glosa.update({
        where: { id: existente.id },
        data: {
          demonstrativoGuiaId: g.id,
          ...(chave ? { chave_guia: chave } : {}),
          ...(!existente.agendamentoId && g.agendamentoId ? { agendamentoId: g.agendamentoId } : {}),
          ...(!existente.pacienteId && pacienteId ? { pacienteId } : {}),
          ...(!existente.prazo_recurso ? { prazo_recurso: prazo } : {}),
        },
      });
      religadas++;
      continue;
    }

    const valorGlosa = Number(g.valor_glosa);
    const valorInformado = Number(g.valor_informado);
    const glosa = await db.glosa.create({
      data: {
        tenantId,
        agendamentoId: g.agendamentoId,
        pacienteId,
        convenioId,
        demonstrativoGuiaId: g.id,
        chave_guia: chave,
        prazo_recurso: prazo,
        valor_cobrado: valorInformado > 0 ? valorInformado : valorGlosa,
        valor_glosado: valorGlosa,
        categoria: mapearCategoriaGlosa(g.codigo_glosa, g.descricao_glosa) as Prisma.GlosaCreateInput["categoria"],
        codigo_glosa: g.codigo_glosa,
        motivo: g.descricao_glosa || `Glosa importada do demonstrativo ${demo.numero_demonstrativo ?? ""}`.trim(),
        data_glosa: base,
        status: "PENDENTE",
        observacoes: `Gerada automaticamente pela conciliação do demonstrativo ${demo.operadora_nome ?? ""}.`,
      },
      select: { id: true },
    });
    await db.glosaHistorico.create({
      data: {
        glosaId: glosa.id,
        tenantId,
        status_anterior: null,
        status_novo: "PENDENTE",
        titulo: g.agendamentoId ? "Glosa importada (conciliação)" : "Glosa importada sem atendimento vinculado",
        descricao: g.agendamentoId
          ? `Identificada na conciliação do demonstrativo ${demo.numero_demonstrativo ?? ""}.`
          : `Guia do demonstrativo ${demo.numero_demonstrativo ?? ""} sem atendimento correspondente — vincule para acompanhar.`,
        usuario_nome: usuario.nome,
        usuario_id: usuario.id,
      },
    });
    criadas++;
  }

  return { criadas, religadas };
}
