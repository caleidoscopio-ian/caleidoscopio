import type { EstadoDocumentoSap, Prisma, StatusFinanceiro, TipoDocumentoSap } from "@prisma/client";
import type { PedidoSapResumo } from "@/lib/sap/status-sap";
import { prisma } from "@/lib/prisma";
import { calcularPrecoProcedimento } from "@/lib/preco-procedimento";
import { calcularRepasse, resolverRegra, type RegraRepasseResolvivel, type TipoRepasse } from "@/lib/relatorios/repasse";
import { STATUS_FINANCEIRO } from "@/lib/financeiro/status-financeiro";
import type { AtendimentoFinanceiro, ResumoFinanceiro, ResumoRepasse } from "@/types/financeiro";

/**
 * Atendimentos finalizados para a página Financeiro. Server-only.
 *
 * Carrega TODOS os atendimentos do filtro de uma vez (com teto) e calcula em
 * memória: valor cobrado, repasse e os resumos precisam do conjunto inteiro,
 * e a seleção "todos do filtro" usa a mesma lista — assim KPI, tabela e
 * seleção nunca contam universos diferentes.
 *
 * Mesmas regras dos relatórios:
 *   valor   → valor_cobrado (carimbo) ▸ recálculo pela tabela/valor particular
 *   filial  → agendamento.filialId ▸ sala.filialId
 *   repasse → `resolverRegra` + `calcularRepasse` (@/lib/relatorios/repasse)
 * Particular = valor particular no agendamento ou paciente sem convênio.
 */

export const LIMITE_ATENDIMENTOS = 5000;
export const CONVENIO_PARTICULAR = "particular";

export interface FiltroAtendimentosFinanceiro {
  tenantId: string;
  inicio: Date;
  fim: Date;
  /** null = sem restrição; [] = nenhuma filial (não casa nada) */
  filiais: string[] | null;
  profissionalId: string | null;
  convenioId: string | null;
  procedimentoId: string | null;
  busca: string;
  status: StatusFinanceiro[];
}

export class ErroLimiteAtendimentos extends Error {
  constructor(public total: number) {
    super(`O filtro trouxe ${total} atendimentos (máximo ${LIMITE_ATENDIMENTOS}). Escolha um período menor.`);
    this.name = "ErroLimiteAtendimentos";
  }
}

const num = (v: Prisma.Decimal | number | string | null | undefined): number | null => {
  if (v === null || v === undefined) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};

type ItemSapLido = {
  tipo: TipoDocumentoSap;
  documento: {
    id: string; numero: number; referencia: string; doc_num: number | null;
    estado: EstadoDocumentoSap; status_sap: string | null; cancelado: boolean;
  };
};

function resumoPedido(itens: ItemSapLido[], tipo: TipoDocumentoSap): PedidoSapResumo | null {
  const d = itens.find((i) => i.tipo === tipo)?.documento;
  return d
    ? { documentoId: d.id, numero: d.numero, referencia: d.referencia, docNum: d.doc_num, estado: d.estado, statusSap: d.status_sap, cancelado: d.cancelado }
    : null;
}

function montarWhere(f: FiltroAtendimentosFinanceiro, comStatus = true): Prisma.agendamentoWhereInput {
  const e: Prisma.agendamentoWhereInput[] = [];
  if (f.convenioId === CONVENIO_PARTICULAR) {
    e.push({ OR: [{ valor_particular: { not: null } }, { paciente: { convenioId: null } }] });
  } else if (f.convenioId) {
    e.push({ valor_particular: null, paciente: { convenioId: f.convenioId } });
  }
  if (f.filiais) {
    e.push({
      OR: [
        { filialId: { in: f.filiais } },
        { filialId: null, salaRelacao: { filialId: { in: f.filiais } } },
      ],
    });
  }
  return {
    status: "ATENDIDO",
    paciente: {
      tenantId: f.tenantId,
      ...(f.busca ? { nome: { contains: f.busca, mode: "insensitive" } } : {}),
    },
    profissional: { tenantId: f.tenantId },
    data_hora: { gte: f.inicio, lte: f.fim },
    ...(f.profissionalId ? { profissionalId: f.profissionalId } : {}),
    ...(f.procedimentoId ? { procedimentoId: f.procedimentoId } : {}),
    ...(comStatus && f.status.length > 0 && f.status.length < STATUS_FINANCEIRO.length
      ? { status_financeiro: { in: f.status } }
      : {}),
    ...(e.length > 0 ? { AND: e } : {}),
  };
}

/** Ids (com o status) do filtro — para "selecionar todos" */
export async function idsDoFiltro(
  f: FiltroAtendimentosFinanceiro
): Promise<{ id: string; status_financeiro: StatusFinanceiro }[]> {
  const where = montarWhere(f);
  const total = await prisma.agendamento.count({ where });
  if (total > LIMITE_ATENDIMENTOS) throw new ErroLimiteAtendimentos(total);
  return prisma.agendamento.findMany({
    where,
    select: { id: true, status_financeiro: true },
    orderBy: { data_hora: "desc" },
  });
}

/**
 * `resumo` (cartões por status) ignora o filtro de status — os cartões são o
 * atalho para esse filtro e não podem zerar ao clicar num deles. `linhas` e
 * `resumoRepasse` respeitam todos os filtros, como a tabela.
 */
export async function carregarAtendimentosFinanceiro(f: FiltroAtendimentosFinanceiro): Promise<{
  linhas: AtendimentoFinanceiro[];
  resumo: ResumoFinanceiro;
  resumoRepasse: ResumoRepasse;
}> {
  return processar(f, montarWhere(f, false));
}

/**
 * Atendimentos finalizados escolhidos pelo id (envio ao SAP), com as MESMAS
 * regras de valor cobrado e repasse da tela — o pedido não pode mostrar um
 * número e enviar outro. Ids de outra clínica ou não finalizados somem.
 */
export async function atendimentosPorIds(tenantId: string, ids: string[]): Promise<AtendimentoFinanceiro[]> {
  const where: Prisma.agendamentoWhereInput = {
    id: { in: ids },
    status: "ATENDIDO",
    paciente: { tenantId },
    profissional: { tenantId },
  };
  return (await processar({ tenantId, status: [] }, where)).linhas;
}

async function processar(
  f: { tenantId: string; status: StatusFinanceiro[] },
  where: Prisma.agendamentoWhereInput
): Promise<{ linhas: AtendimentoFinanceiro[]; resumo: ResumoFinanceiro; resumoRepasse: ResumoRepasse }> {
  const total = await prisma.agendamento.count({ where });
  if (total > LIMITE_ATENDIMENTOS) throw new ErroLimiteAtendimentos(total);

  const registros = await prisma.agendamento.findMany({
    where,
    select: {
      id: true,
      data_hora: true,
      horario_fim: true,
      status_financeiro: true,
      procedimentoId: true,
      valor_particular: true,
      valor_cobrado: true,
      filialId: true,
      paciente: {
        select: {
          id: true,
          nome: true,
          convenioId: true,
          convenio: { select: { id: true, razao_social: true, nome_fantasia: true } },
        },
      },
      profissional: { select: { id: true, nome: true, especialidade: true, codigo_fornecedor_sap: true } },
      procedimento: { select: { id: true, nome: true, codigo: true, valor: true, valor_particular: true } },
      salaRelacao: { select: { nome: true, filial: { select: { id: true, nome: true } } } },
      // Pedidos ativos no SAP (no máximo um PV e um PC por atendimento — índice único)
      itensSap: {
        where: { ativo: true, tenantId: f.tenantId },
        select: {
          tipo: true,
          documento: {
            select: { id: true, numero: true, referencia: true, doc_num: true, estado: true, status_sap: true, cancelado: true },
          },
        },
      },
    },
    orderBy: { data_hora: "desc" },
  });

  const particular = (r: (typeof registros)[number]) => r.valor_particular !== null || !r.paciente.convenioId;

  // Tabela do convênio só para quem não tem valor carimbado
  const pares = new Set<string>();
  for (const r of registros) {
    if (num(r.valor_cobrado) !== null || particular(r) || !r.procedimentoId) continue;
    pares.add(`${r.paciente.convenioId}|${r.procedimentoId}`);
  }
  const tabela = new Map<string, number | null>();
  if (pares.size > 0) {
    const entradas = await prisma.convenioTabela.findMany({
      where: {
        tenantId: f.tenantId,
        convenioId: { in: [...new Set([...pares].map((p) => p.split("|")[0]))] },
        procedimentoId: { in: [...new Set([...pares].map((p) => p.split("|")[1]))] },
        ativo: true,
      },
      select: { convenioId: true, procedimentoId: true, valor_convenio: true },
    });
    for (const e of entradas) tabela.set(`${e.convenioId}|${e.procedimentoId}`, num(e.valor_convenio));
  }

  // Filial carimbada: sem relação no schema (snapshot), nome vem à parte
  const filialIds = [...new Set(registros.map((r) => r.filialId).filter((id): id is string => !!id))];
  const nomeFilial = new Map<string, string>();
  if (filialIds.length > 0) {
    const filiais = await prisma.filial.findMany({
      where: { tenantId: f.tenantId, id: { in: filialIds } },
      select: { id: true, nome: true },
    });
    for (const fl of filiais) nomeFilial.set(fl.id, fl.nome);
  }

  // Regras de repasse de quem atendeu
  const profissionalIds = [...new Set(registros.map((r) => r.profissional.id))];
  const regras = profissionalIds.length
    ? await prisma.regraRepasse.findMany({
        where: { tenantId: f.tenantId, ativo: true, profissionalId: { in: profissionalIds } },
        select: {
          id: true, profissionalId: true, convenioId: true, procedimentoId: true, filialId: true, tipo: true, valor: true,
          descricao: true, vigencia_inicio: true, vigencia_fim: true, prioridade: true,
          filial: { select: { nome: true } },
        },
      })
    : [];
  const regrasPorProfissional = new Map<string, RegraRepasseResolvivel[]>();
  for (const r of regras) {
    regrasPorProfissional.set(r.profissionalId, [
      ...(regrasPorProfissional.get(r.profissionalId) ?? []),
      { ...r, filialNome: r.filial?.nome ?? null, tipo: r.tipo as TipoRepasse, valor: num(r.valor) ?? 0 },
    ]);
  }

  const vazio = () => ({ quantidade: 0, valor: 0 });
  const resumo: ResumoFinanceiro = {
    total: vazio(),
    porStatus: Object.fromEntries(STATUS_FINANCEIRO.map((s) => [s, vazio()])) as ResumoFinanceiro["porStatus"],
    semValor: 0,
  };
  const resumoRepasse: ResumoRepasse = {
    atendimentos: 0, valor_cobrado: 0, valor_repasse: 0, semRepasse: 0, profissionais: 0, profissionaisSemCodigoSap: 0,
  };
  const profissionaisVistos = new Map<string, boolean>();
  const filtraStatus = f.status.length > 0 && f.status.length < STATUS_FINANCEIRO.length;

  const todas: AtendimentoFinanceiro[] = registros.map((r) => {
    const ehParticular = particular(r);
    const convenioId = ehParticular ? null : r.paciente.convenioId;

    let valor = num(r.valor_cobrado);
    if (valor === null) {
      const vt = convenioId && r.procedimentoId ? tabela.get(`${convenioId}|${r.procedimentoId}`) : undefined;
      valor = calcularPrecoProcedimento({
        procedimentoId: r.procedimentoId,
        procedimento: r.procedimento
          ? { valor: num(r.procedimento.valor), valor_particular: num(r.procedimento.valor_particular) }
          : null,
        temConvenio: !ehParticular,
        tabelaConvenio: vt !== undefined ? [{ procedimentoId: r.procedimentoId, valor_convenio: vt }] : null,
        valorParticular: num(r.valor_particular),
      }).valor;
    }

    const duracao = Math.max(0, Math.round((r.horario_fim.getTime() - r.data_hora.getTime()) / 60000));
    const ctx = {
      data: r.data_hora,
      convenioId,
      procedimentoId: r.procedimentoId,
      // filial do atendimento: carimbo ▸ sala (a regra de repasse pode ser por filial)
      filialId: r.filialId ?? r.salaRelacao?.filial?.id ?? null,
      valorBruto: valor,
      duracaoMinutos: duracao,
    };
    const rep = calcularRepasse(resolverRegra(regrasPorProfissional.get(r.profissional.id) ?? [], ctx), ctx);

    const filialNome = r.filialId ? (nomeFilial.get(r.filialId) ?? "Filial removida") : (r.salaRelacao?.filial?.nome ?? null);
    const conv = r.paciente.convenio;
    const temCodigoSap = !!r.profissional.codigo_fornecedor_sap;

    // resumo por status: universo sem o filtro de status
    resumo.total.quantidade++;
    resumo.porStatus[r.status_financeiro].quantidade++;
    if (valor === null) resumo.semValor++;
    else {
      resumo.total.valor += valor;
      resumo.porStatus[r.status_financeiro].valor += valor;
    }
    // resumo do repasse: mesmo universo da tabela
    if (!filtraStatus || f.status.includes(r.status_financeiro)) {
      resumoRepasse.atendimentos++;
      if (valor !== null) resumoRepasse.valor_cobrado += valor;
      if (rep.valorRepasse === null) resumoRepasse.semRepasse++;
      else resumoRepasse.valor_repasse += rep.valorRepasse;
      profissionaisVistos.set(r.profissional.id, temCodigoSap);
    }

    return {
      id: r.id,
      data_hora: r.data_hora.toISOString(),
      horario_fim: r.horario_fim.toISOString(),
      duracao_minutos: duracao,
      status_financeiro: r.status_financeiro,
      paciente: { id: r.paciente.id, nome: r.paciente.nome },
      profissional: {
        id: r.profissional.id,
        nome: r.profissional.nome,
        especialidade: r.profissional.especialidade,
        temCodigoSap,
      },
      procedimento: r.procedimento ? { id: r.procedimento.id, nome: r.procedimento.nome, codigo: r.procedimento.codigo } : null,
      convenio: convenioId && conv ? { id: conv.id, nome: conv.nome_fantasia || conv.razao_social } : null,
      valor_cobrado: valor,
      valor_repasse: rep.valorRepasse,
      regra_repasse: rep.rotuloRegra,
      sala: r.salaRelacao?.nome ?? null,
      filial: filialNome,
      sap_pv: resumoPedido(r.itensSap, "PV"),
      sap_pc: resumoPedido(r.itensSap, "PC"),
    };
  });

  const linhas = filtraStatus ? todas.filter((l) => f.status.includes(l.status_financeiro)) : todas;
  resumoRepasse.profissionais = profissionaisVistos.size;
  resumoRepasse.profissionaisSemCodigoSap = [...profissionaisVistos.values()].filter((t) => !t).length;
  const arred = (n: number) => Math.round(n * 100) / 100;
  resumo.total.valor = arred(resumo.total.valor);
  for (const s of STATUS_FINANCEIRO) resumo.porStatus[s].valor = arred(resumo.porStatus[s].valor);
  resumoRepasse.valor_cobrado = arred(resumoRepasse.valor_cobrado);
  resumoRepasse.valor_repasse = arred(resumoRepasse.valor_repasse);

  return { linhas, resumo, resumoRepasse };
}
