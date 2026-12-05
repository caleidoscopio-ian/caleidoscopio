/**
 * Montagem dos pedidos do SAP (Módulo 30) — funções PURAS, sem banco nem rede.
 *
 * Mapeamento definido pelo usuário em 29/11/2026 (plano do Módulo 30):
 *
 *   cabeçalho  cardCode     PV: externo 1 do convênio (ou do paciente, se particular)
 *                           PC: código de fornecedor do profissional
 *              docDate      data do envio (yyyy-MM-dd, fuso da clínica)
 *              docDueDate   data do envio
 *              comments     prefixo + número do envio
 *              bpL_IDAssignedToInvoice  BPL da FILIAL do atendimento (05/12/2026);
 *                           filial sem BPL → atendimento recusado
 *   linha      itemCode     Item PV / Item PC de Configurações
 *              quantity     1 (um atendimento)
 *              price        PV: valor cobrado · PC: valor do repasse
 *              costingCode  externo 2 do convênio (ou do paciente, se particular)
 *              costingCode2 código SAP do procedimento
 *              projectCode  projeto da filial ▸ projeto padrão ▸ null
 *              usage        só PV: utilização convênio/particular
 *
 * Um pedido por `cardCode` + BPL (o BPL vai no cabeçalho: o mesmo convênio
 * em duas filiais com BPLs diferentes vira dois pedidos; filiais com o mesmo
 * BPL vão juntas), uma linha por atendimento. Atendimento
 * com dado faltando é RECUSADO com o motivo e onde corrigir — nunca enviado
 * pela metade.
 */

export type TipoPedidoSap = "PV" | "PC";

export interface LinhaPedidoSap {
  itemCode: string;
  quantity: number;
  price: number;
  costingCode: string;
  costingCode2: string;
  projectCode: string | null;
  usage?: number;
}

/** Corpo de `POST /api/Orders` e `POST /api/PurchaseOrders` (grafia do Swagger) */
export interface PedidoSapPayload {
  cardCode: string;
  docDate: string;
  docDueDate: string;
  comments: string;
  bpL_IDAssignedToInvoice: number;
  documentLines: LinhaPedidoSap[];
}

export interface AtendimentoParaPedido {
  id: string;
  /** ISO do atendimento */
  data: string;
  paciente: string;
  procedimento: string | null;
  particular: boolean;
  /** convênio do atendimento, ou o paciente quando particular */
  cliente: { nome: string; codigo1: string | null; codigo2: string | null };
  profissional: { nome: string; codigoFornecedor: string | null };
  procedimentoCodigoSap: string | null;
  /** projeto SAP da filial do atendimento */
  projetoFilial: string | null;
  /** filial do atendimento e o BPL dela (null = sem filial ou sem BPL preenchido) */
  filial: { nome: string | null; bpl: number | null };
  valorCobrado: number | null;
  valorRepasse: number | null;
  /** já está num pedido ATIVO deste tipo — recusar (o banco também impede) */
  jaEnviado?: { referencia: string; docNum: number | null } | null;
  /** status financeiro: "Em aberto" não gera Pedido de Venda */
  emAberto?: boolean;
}

export interface ConfigParaPedido {
  itemPV: string | null;
  itemPC: string | null;
  usageConvenio: number | null;
  usageParticular: number | null;
  projetoPadrao: string | null;
}

/** Um atendimento dentro do pedido, para a tela mostrar o que foi em cada um */
export interface LinhaDescrita {
  agendamentoId: string;
  descricao: string;
  valor: number;
}

export interface PedidoMontado {
  cardCode: string;
  /** filial do SAP do cabeçalho */
  bpl: number;
  /** filiais do Caleidoscópio cujos atendimentos estão no pedido */
  filiais: string[];
  parceiro: string;
  atendimentos: string[];
  /** mesma ordem de `documentLines` */
  linhas: LinhaDescrita[];
  total: number;
  payload: PedidoSapPayload;
}

export interface RecusaPedido {
  agendamentoId: string;
  descricao: string;
  motivos: string[];
}

export interface ResultadoMontagem {
  /** faltas de Configurações: impedem o envio inteiro */
  bloqueios: string[];
  /** avisos de regra que tiraram atendimentos do envio (ex.: "Em aberto") */
  avisos: string[];
  pedidos: PedidoMontado[];
  recusados: RecusaPedido[];
}

const arred = (n: number) => Math.round(n * 100) / 100;
const dataCurta = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
};

export function montarPedidos(
  tipo: TipoPedidoSap,
  atendimentos: AtendimentoParaPedido[],
  config: ConfigParaPedido,
  opcoes: { hoje: string; referencia: string }
): ResultadoMontagem {
  const pv = tipo === "PV";
  const bloqueios: string[] = [];
  const item = pv ? config.itemPV : config.itemPC;
  if (!item) bloqueios.push(`${pv ? "Item PV" : "Item PC"} não preenchido em Configurações.`);

  const recusados: RecusaPedido[] = [];
  let emAberto = 0;
  const grupos = new Map<
    string,
    { cardCode: string; bpl: number; parceiro: string; filiais: Set<string>; linhas: { a: AtendimentoParaPedido; linha: LinhaPedidoSap }[] }
  >();

  const ordenados = [...atendimentos].sort((x, y) => x.data.localeCompare(y.data));
  for (const a of ordenados) {
    const motivos: string[] = [];
    // Regra de 01/12/2026: faturamento só depois que o atendimento saiu de
    // "Em aberto" (convênio conciliado/glosado pelo XML, ou particular pago).
    // Vale só para o PV — o repasse (PC) segue liberado para qualquer status.
    if (pv && a.emAberto) {
      emAberto++;
      motivos.push(
        a.particular
          ? 'Status "Em aberto": o particular ainda não foi marcado como pago (Finalizado).'
          : 'Status "Em aberto": ainda não foi encontrado na base de glosa (XML do convênio).'
      );
    }
    if (a.jaEnviado) {
      motivos.push(
        `Já está no ${pv ? "Pedido de Venda" : "Pedido de Compra"} ${a.jaEnviado.referencia}` +
          (a.jaEnviado.docNum !== null ? ` (docNum ${a.jaEnviado.docNum}).` : " (aguardando confirmação no SAP).")
      );
    }
    const ondeCliente = a.particular ? `paciente "${a.cliente.nome}" (Pacientes)` : `convênio "${a.cliente.nome}" (Convênios)`;

    const cardCode = pv ? a.cliente.codigo1 : a.profissional.codigoFornecedor;
    if (!cardCode) {
      motivos.push(
        pv
          ? `Sem Código Externo 1 no ${ondeCliente}.`
          : `Sem código de fornecedor SAP no profissional "${a.profissional.nome}" (Profissionais).`
      );
    }
    if (!a.filial.nome) motivos.push("Atendimento sem filial (Agenda).");
    else if (a.filial.bpl === null)
      motivos.push(`Filial "${a.filial.nome}" sem Filial SAP (BPL) — preencha no cadastro da filial (Filiais).`);
    if (!a.cliente.codigo2) motivos.push(`Sem Código Externo 2 (centro de custo) no ${ondeCliente}.`);
    if (!a.procedimento) motivos.push("Atendimento sem procedimento.");
    else if (!a.procedimentoCodigoSap)
      motivos.push(`Sem código SAP no procedimento "${a.procedimento}" (Procedimentos).`);

    const preco = pv ? a.valorCobrado : a.valorRepasse;
    if (preco === null || preco <= 0) {
      motivos.push(
        pv
          ? "Sem valor cobrado (tabela do convênio ou valor particular)."
          : `Sem repasse calculado (regra de repasse de "${a.profissional.nome}", em Profissionais).`
      );
    }

    let usage: number | null = null;
    if (pv) {
      usage = a.particular ? config.usageParticular : config.usageConvenio;
      if (usage === null)
        motivos.push(`Utilização (${a.particular ? "particular" : "convênio"}) não preenchida em Configurações.`);
    }

    if (motivos.length > 0) {
      recusados.push({
        agendamentoId: a.id,
        descricao: `${a.paciente} · ${dataCurta(a.data)}${a.procedimento ? ` · ${a.procedimento}` : ""}`,
        motivos,
      });
      continue;
    }

    const linha: LinhaPedidoSap = {
      itemCode: item ?? "",
      quantity: 1,
      price: arred(preco as number),
      costingCode: a.cliente.codigo2 as string,
      costingCode2: a.procedimentoCodigoSap as string,
      projectCode: a.projetoFilial || config.projetoPadrao || null,
      ...(pv ? { usage: usage as number } : {}),
    };
    const bpl = a.filial.bpl as number;
    const chave = `${cardCode}|${bpl}`;
    const g = grupos.get(chave) ?? {
      cardCode: cardCode as string,
      bpl,
      parceiro: pv ? a.cliente.nome : a.profissional.nome,
      filiais: new Set<string>(),
      linhas: [],
    };
    g.linhas.push({ a, linha });
    g.filiais.add(a.filial.nome as string);
    grupos.set(chave, g);
  }

  const lista = [...grupos.values()];
  const pedidos: PedidoMontado[] =
    bloqueios.length > 0
      ? []
      : lista.map((g, i) => ({
          cardCode: g.cardCode,
          bpl: g.bpl,
          filiais: [...g.filiais].sort((x, y) => x.localeCompare(y, "pt-BR")),
          parceiro: g.parceiro,
          atendimentos: g.linhas.map((l) => l.a.id),
          linhas: g.linhas.map((l) => ({
            agendamentoId: l.a.id,
            descricao: `${l.a.paciente} · ${dataCurta(l.a.data)}${l.a.procedimento ? ` · ${l.a.procedimento}` : ""}`,
            valor: l.linha.price,
          })),
          total: arred(g.linhas.reduce((s, l) => s + l.linha.price, 0)),
          payload: {
            cardCode: g.cardCode,
            docDate: opcoes.hoje,
            docDueDate: opcoes.hoje,
            comments: lista.length > 1 ? `${opcoes.referencia}-${i + 1}` : opcoes.referencia,
            bpL_IDAssignedToInvoice: g.bpl,
            documentLines: g.linhas.map((l) => l.linha),
          },
        }));

  const avisos =
    emAberto > 0
      ? [
          `${emAberto} ${emAberto === 1 ? "atendimento está" : "atendimentos estão"} "Em aberto" e não ` +
            `${emAberto === 1 ? "pode" : "podem"} gerar Pedido de Venda: ainda não ` +
            `${emAberto === 1 ? "foi encontrado" : "foram encontrados"} na base de glosa (XML do convênio) ` +
            `ou, se particular, não ${emAberto === 1 ? "foi marcado" : "foram marcados"} como pago.`,
        ]
      : [];

  return { bloqueios, avisos, pedidos, recusados };
}
