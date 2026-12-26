import { Prisma, type IntegracaoSap } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { urlDoAmbiente } from "@/lib/sap/config";
import { enviarPedidoSap, type DiagnosticoSap, type ResultadoEnvioSap } from "@/lib/sap/cliente";
import { tokenSap } from "@/lib/sap/sessao";
import { referenciaDoEnvio } from "@/lib/sap/status-sap";
import type { PedidoMontado, TipoPedidoSap } from "@/lib/sap/montar-pedidos";
import type { ResultadoPedidoTeste } from "@/types/financeiro";

/**
 * Envio REAL de pedidos ao SAP (Gerar Pedido de Venda / Gerar Repasse). Server-only.
 *
 * A API não tem referência externa nem idempotência, então a ordem é o que
 * protege contra pedido duplicado ou perdido:
 *
 *   1. RESERVA no banco (SapDocumento ENVIANDO + itens com `chave_ativa`)
 *      ANTES do POST. O índice único em `chave_ativa` impede o mesmo
 *      atendimento em dois pedidos ativos do mesmo tipo — até com dois cliques
 *      simultâneos.
 *   2. POST ao SAP com `comments` = CALEIDO-<número do envio>.
 *   3. Resultado: ENVIADO (docNum) · ERRO (400/422 — itens liberados) ·
 *      INCERTO (sem resposta/5xx — itens PRESOS até alguém confirmar no SAP).
 *
 * Se o processo morrer entre 1 e 3, o documento fica ENVIANDO e a tela mostra
 * "Verificar no SAP" — nunca some, nunca é reenviado sozinho.
 */

const TENTATIVAS_NUMERO = 3;

export interface Autor {
  id: string;
  nome: string;
}

type Reserva =
  | { ok: true; documentoId: string; numero: number; referencia: string; payload: PedidoMontado["payload"] }
  | { ok: false; mensagem: string };

const ehUnicoViolado = (e: unknown, campo: string) =>
  e instanceof Prisma.PrismaClientKnownRequestError &&
  e.code === "P2002" &&
  JSON.stringify(e.meta?.target ?? "").includes(campo);

async function reservar(config: IntegracaoSap, tipo: TipoPedidoSap, p: PedidoMontado, autor: Autor): Promise<Reserva> {
  for (let tentativa = 1; tentativa <= TENTATIVAS_NUMERO; tentativa++) {
    try {
      return await prisma.$transaction(async (tx) => {
        const ultimo = await tx.sapDocumento.aggregate({ where: { tenantId: config.tenantId }, _max: { numero: true } });
        const numero = (ultimo._max.numero ?? 0) + 1;
        const referencia = referenciaDoEnvio(config.prefixo_referencia, numero);
        const payload = { ...p.payload, comments: referencia };
        const doc = await tx.sapDocumento.create({
          data: {
            tenantId: config.tenantId,
            numero,
            tipo,
            ambiente: config.ambiente,
            card_code: p.cardCode,
            parceiro_nome: p.parceiro,
            bpl_id: payload.bpL_IDAssignedToInvoice,
            referencia,
            valor_total: p.total,
            payload: payload as unknown as Prisma.InputJsonValue,
            enviado_por: autor.id,
            enviado_por_nome: autor.nome,
          },
          select: { id: true },
        });
        await tx.sapDocumentoItem.createMany({
          data: p.atendimentos.map((agendamentoId, linha) => ({
            tenantId: config.tenantId,
            sapDocumentoId: doc.id,
            agendamentoId,
            tipo,
            linha,
            valor: payload.documentLines[linha].price,
            chave_ativa: `${agendamentoId}:${tipo}`,
          })),
        });
        return { ok: true as const, documentoId: doc.id, numero, referencia, payload };
      });
    } catch (e) {
      if (ehUnicoViolado(e, "chave_ativa")) {
        return { ok: false, mensagem: "Algum destes atendimentos já foi enviado (por outra pessoa ou outra aba). Recarregue a tela." };
      }
      if (ehUnicoViolado(e, "numero") && tentativa < TENTATIVAS_NUMERO) continue; // outro envio pegou o número
      throw e;
    }
  }
  return { ok: false, mensagem: "Não foi possível numerar o envio. Tente de novo." };
}

/** Grava o que o SAP respondeu. Pedido recusado libera os atendimentos. */
async function registrarResultado(documentoId: string, r: ResultadoEnvioSap): Promise<{ estado: "ENVIADO" | "ERRO" | "INCERTO"; docNum: number | null }> {
  const resposta = r.diagnostico.resposta.corpo;
  const docNum = r.ok ? Number(r.docNum) : NaN;

  if (r.ok && Number.isInteger(docNum)) {
    await prisma.sapDocumento.update({
      where: { id: documentoId },
      data: { estado: "ENVIADO", doc_num: docNum, resposta, erro: null },
    });
    return { estado: "ENVIADO", docNum };
  }
  if (!r.ok && r.tipo !== "incerto") {
    await prisma.$transaction([
      prisma.sapDocumento.update({ where: { id: documentoId }, data: { estado: "ERRO", resposta, erro: r.mensagem } }),
      prisma.sapDocumentoItem.updateMany({ where: { sapDocumentoId: documentoId }, data: { ativo: false, chave_ativa: null } }),
    ]);
    return { estado: "ERRO", docNum: null };
  }
  // sem resposta, 5xx, ou sucesso sem docNum numérico: pode existir no SAP
  await prisma.sapDocumento.update({
    where: { id: documentoId },
    data: { estado: "INCERTO", resposta, erro: r.ok ? `docNum fora do formato: ${r.docNum}` : r.mensagem },
  });
  return { estado: "INCERTO", docNum: null };
}

export async function enviarPedidosReais(args: {
  config: IntegracaoSap;
  tipo: TipoPedidoSap;
  pedidos: PedidoMontado[];
  autor: Autor;
}): Promise<{
  resultados: ResultadoPedidoTeste[];
  naoEnviados: number;
  erroLogin?: string;
  diagnosticoLogin?: DiagnosticoSap | null;
}> {
  const { config, tipo, pedidos, autor } = args;
  const urlBase = urlDoAmbiente(config);
  if (!urlBase) return { resultados: [], naoEnviados: pedidos.length, erroLogin: "URL do ambiente em uso não preenchida." };

  // Login ANTES de reservar: sem token, nada fica preso
  let token = await tokenSap(config);
  if (!token.ok) return { resultados: [], naoEnviados: pedidos.length, erroLogin: token.mensagem, diagnosticoLogin: token.diagnostico ?? null };

  const tempoLimiteMs = config.tempo_limite_segundos * 1000;
  const resultados: ResultadoPedidoTeste[] = [];
  let jaRelogou = false;

  for (const p of pedidos) {
    const reserva = await reservar(config, tipo, p, autor);
    if (!reserva.ok) {
      resultados.push({
        cardCode: p.cardCode, bpl: p.bpl, filiais: p.filiais, parceiro: p.parceiro, atendimentos: p.atendimentos.length, linhas: p.linhas, total: p.total,
        ok: false, docNum: null, mensagem: reserva.mensagem, diagnostico: null,
      });
      continue;
    }

    let r = await enviarPedidoSap({ urlBase, tipo, token: token.token, payload: reserva.payload, tempoLimiteMs });
    if (!r.ok && r.tipo === "auth" && !jaRelogou) {
      // 401 vem antes de processar: seguro relogar UMA vez e repetir
      jaRelogou = true;
      const novo = await tokenSap(config, true);
      if (novo.ok) {
        token = novo;
        r = await enviarPedidoSap({ urlBase, tipo, token: token.token, payload: reserva.payload, tempoLimiteMs });
      }
    }

    const gravado = await registrarResultado(reserva.documentoId, r);
    resultados.push({
      numero: reserva.numero,
      referencia: reserva.referencia,
      incerto: gravado.estado === "INCERTO",
      cardCode: p.cardCode, bpl: p.bpl, filiais: p.filiais,
      parceiro: p.parceiro,
      atendimentos: p.atendimentos.length, linhas: p.linhas,
      total: p.total,
      ok: gravado.estado === "ENVIADO",
      docNum: gravado.docNum !== null ? String(gravado.docNum) : null,
      mensagem:
        gravado.estado === "ENVIADO"
          ? `Pedido criado no SAP: docNum ${gravado.docNum} (${reserva.referencia}).`
          : gravado.estado === "ERRO"
            ? `${r.ok ? "" : r.mensagem} Os atendimentos foram liberados para reenvio.`.trim()
            : `${r.ok ? "Resposta sem docNum." : r.mensagem} Procure ${reserva.referencia} no SAP e confirme na tela.`,
      diagnostico: r.diagnostico,
    });
    if (gravado.estado === "INCERTO") break; // não seguir sem saber o que aconteceu
  }

  return { resultados, naoEnviados: pedidos.length - resultados.length };
}
