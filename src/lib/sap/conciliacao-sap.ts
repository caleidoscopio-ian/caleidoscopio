import type { IntegracaoSap } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { urlDoAmbiente } from "@/lib/sap/config";
import { consultarStatusSap, type DiagnosticoSap } from "@/lib/sap/cliente";
import { tokenSap } from "@/lib/sap/sessao";
import { rotuloStatusSap } from "@/lib/sap/status-sap";
import type { TipoPedidoSap } from "@/lib/sap/montar-pedidos";

/**
 * Gerar Conciliação: consulta no SAP o status dos pedidos (ENVIADOS, com
 * docNum) que contêm os atendimentos selecionados. Server-only.
 *
 * - Grava `status_sap` (texto cru), `cancelado` e `status_consultado_em`.
 * - Cancelado no SAP → os atendimentos do pedido são LIBERADOS (podem ir em
 *   outro pedido); o documento fica no histórico.
 * - Falha na consulta NÃO muda nada. Lembrete medido em 29/11/2026: docNum
 *   inexistente volta 502, não 404 — então erro nunca é lido como "apagado".
 */

export const MAX_DOCUMENTOS_CONCILIACAO = 30;

export interface ResultadoConciliacao {
  documentoId: string;
  referencia: string;
  docNum: number;
  parceiro: string;
  atendimentos: number;
  ok: boolean;
  statusSap: string | null;
  cancelado: boolean;
  rotulo: string;
  mudou: boolean;
  mensagem: string;
  diagnostico: DiagnosticoSap | null;
}

export async function documentosParaConciliar(tenantId: string, tipo: TipoPedidoSap, agendamentoIds: string[]) {
  return prisma.sapDocumento.findMany({
    where: {
      tenantId,
      tipo,
      estado: "ENVIADO",
      doc_num: { not: null },
      itens: { some: { agendamentoId: { in: agendamentoIds }, ativo: true, tenantId } },
    },
    select: {
      id: true, referencia: true, doc_num: true, parceiro_nome: true, status_sap: true, cancelado: true, estado: true,
      _count: { select: { itens: true } },
    },
    orderBy: { numero: "asc" },
    take: MAX_DOCUMENTOS_CONCILIACAO + 1,
  });
}

export async function conciliarDocumentos(args: {
  config: IntegracaoSap;
  tipo: TipoPedidoSap;
  documentos: Awaited<ReturnType<typeof documentosParaConciliar>>;
}): Promise<{ resultados: ResultadoConciliacao[]; erroLogin?: string }> {
  const { config, tipo, documentos } = args;
  const urlBase = urlDoAmbiente(config);
  if (!urlBase) return { resultados: [], erroLogin: "URL do ambiente em uso não preenchida." };
  let token = await tokenSap(config);
  if (!token.ok) return { resultados: [], erroLogin: token.mensagem };

  const tempoLimiteMs = config.tempo_limite_segundos * 1000;
  const resultados: ResultadoConciliacao[] = [];
  let jaRelogou = false;

  for (const d of documentos) {
    const docNum = d.doc_num as number;
    let r = await consultarStatusSap({ urlBase, tipo, token: token.token, docNum, tempoLimiteMs });
    if (!r.ok && r.tipo === "auth" && !jaRelogou) {
      jaRelogou = true;
      const novo = await tokenSap(config, true);
      if (novo.ok) {
        token = novo;
        r = await consultarStatusSap({ urlBase, tipo, token: token.token, docNum, tempoLimiteMs });
      }
    }

    const base = { documentoId: d.id, referencia: d.referencia, docNum, parceiro: d.parceiro_nome, atendimentos: d._count.itens, diagnostico: r.diagnostico };
    if (!r.ok) {
      resultados.push({
        ...base, ok: false, statusSap: d.status_sap, cancelado: d.cancelado,
        rotulo: rotuloStatusSap({ estado: d.estado, statusSap: d.status_sap, cancelado: d.cancelado }).rotulo,
        mudou: false, mensagem: `Não consultado: ${r.mensagem}`,
      });
      continue;
    }

    const cancelado = r.cancelado === true;
    const mudou = r.status !== d.status_sap || cancelado !== d.cancelado;
    const agora = new Date();
    if (cancelado && !d.cancelado) {
      await prisma.$transaction([
        prisma.sapDocumento.update({ where: { id: d.id }, data: { status_sap: r.status, cancelado: true, status_consultado_em: agora } }),
        prisma.sapDocumentoItem.updateMany({ where: { sapDocumentoId: d.id, tenantId: config.tenantId }, data: { ativo: false, chave_ativa: null } }),
      ]);
    } else {
      await prisma.sapDocumento.update({ where: { id: d.id }, data: { status_sap: r.status, cancelado, status_consultado_em: agora } });
    }
    const rotulo = rotuloStatusSap({ estado: "ENVIADO", statusSap: r.status, cancelado }).rotulo;
    resultados.push({
      ...base, ok: true, statusSap: r.status, cancelado, rotulo, mudou,
      mensagem: cancelado
        ? "Cancelado no SAP — atendimentos liberados para novo envio."
        : mudou ? `Atualizado: ${rotulo}.` : `Sem mudança: ${rotulo}.`,
    });
  }
  return { resultados };
}
