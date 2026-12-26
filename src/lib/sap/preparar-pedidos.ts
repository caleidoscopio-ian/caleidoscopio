import type { IntegracaoSap } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { chaveDia } from "@/lib/datas-fuso";
import { atendimentosPorIds } from "@/lib/financeiro/atendimentos";
import { INCLUDE_CONTAS } from "@/lib/filial-contas";
import {
  montarPedidos,
  type AtendimentoParaPedido,
  type ResultadoMontagem,
  type TipoPedidoSap,
} from "@/lib/sap/montar-pedidos";

/**
 * Atendimentos selecionados → pedidos montados. Server-only. Usado pelo envio
 * de TESTE e pelo REAL, para os dois montarem exatamente o mesmo payload.
 *
 * Valor cobrado e repasse vêm de `atendimentosPorIds` (o mesmo cálculo da
 * tela); os códigos SAP, dos cadastros. Com `recusarJaEnviados`, atendimento
 * que já está num pedido ativo do mesmo tipo é recusado com o número dele.
 */
export async function prepararPedidos(args: {
  tenantId: string;
  tipo: TipoPedidoSap;
  ids: string[];
  config: IntegracaoSap;
  referencia: string;
  recusarJaEnviados: boolean;
}): Promise<{ montagem: ResultadoMontagem; ignorados: number }> {
  const { tenantId, tipo, config } = args;
  const linhas = await atendimentosPorIds(tenantId, args.ids);
  const ignorados = new Set(args.ids).size - linhas.length;

  const codigos = await prisma.agendamento.findMany({
    where: { id: { in: linhas.map((l) => l.id) }, paciente: { tenantId } },
    select: {
      id: true,
      filialId: true,
      salaRelacao: { select: { filialId: true } },
      paciente: {
        select: {
          codigo_externo_1: true,
          codigo_externo_2: true,
          convenio: { select: { codigo_externo_1: true, codigo_externo_2: true } },
        },
      },
      procedimento: { select: { codigo_externo: true } },
      profissional: { select: { codigo_fornecedor_sap: true } },
    },
  });
  const porId = new Map(codigos.map((c) => [c.id, c]));
  const filialIds = [...new Set(codigos.map((c) => c.filialId ?? c.salaRelacao?.filialId).filter((x): x is string => !!x))];
  // Filial do atendimento: BPL (cabeçalho do pedido, decisão de 05/12/2026),
  // projeto e, no PV, as contas bancárias ativas (escolhidas no modal de envio)
  const filialPorId = new Map(
    (filialIds.length
      ? await prisma.filial.findMany({
          where: { tenantId, id: { in: filialIds } },
          select: {
            id: true,
            nome: true,
            sap_bpl_id: true,
            sap_projeto: true,
            contasBancarias: tipo === "PV" ? { ...INCLUDE_CONTAS, where: { tenantId, ativo: true } } : false,
          },
        })
      : []
    ).map((f) => [f.id, f])
  );

  const paraPedido: AtendimentoParaPedido[] = linhas.map((l) => {
    const c = porId.get(l.id);
    const particular = l.convenio === null;
    const filialId = c?.filialId ?? c?.salaRelacao?.filialId ?? null;
    const filial = filialId ? filialPorId.get(filialId) : undefined;
    const ativo = tipo === "PV" ? l.sap_pv : l.sap_pc;
    return {
      id: l.id,
      data: l.data_hora,
      paciente: l.paciente.nome,
      procedimento: l.procedimento?.nome ?? null,
      particular,
      cliente: particular
        ? { nome: l.paciente.nome, codigo1: c?.paciente.codigo_externo_1 ?? null, codigo2: c?.paciente.codigo_externo_2 ?? null }
        : {
            nome: l.convenio?.nome ?? "",
            codigo1: c?.paciente.convenio?.codigo_externo_1 ?? null,
            codigo2: c?.paciente.convenio?.codigo_externo_2 ?? null,
          },
      profissional: { nome: l.profissional.nome, codigoFornecedor: c?.profissional.codigo_fornecedor_sap ?? null },
      procedimentoCodigoSap: c?.procedimento?.codigo_externo ?? null,
      projetoFilial: filial?.sap_projeto ?? null,
      filial: {
        nome: filial?.nome ?? (filialId ? "Filial removida" : null),
        bpl: filial?.sap_bpl_id ?? null,
        contas: (filial?.contasBancarias ?? []).map((c) => ({ ...c, filial: filial?.nome ?? "" })),
      },
      valorCobrado: l.valor_cobrado,
      valorRepasse: l.valor_repasse,
      jaEnviado: args.recusarJaEnviados && ativo ? { referencia: ativo.referencia, docNum: ativo.docNum } : null,
      emAberto: l.status_financeiro === "EM_ABERTO",
    };
  });

  const montagem = montarPedidos(
    tipo,
    paraPedido,
    {
      itemPV: config.item_padrao,
      itemPC: config.item_pedido_compra,
      usageConvenio: config.usage_convenio,
      usageParticular: config.usage_particular,
      projetoPadrao: config.projeto_padrao,
    },
    { hoje: chaveDia(), referencia: args.referencia }
  );
  return { montagem, ignorados };
}
