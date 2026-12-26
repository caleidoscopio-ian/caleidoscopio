import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";
import { urlDoAmbiente } from "@/lib/sap/config";
import { enviarPedidoSap } from "@/lib/sap/cliente";
import { tokenSap } from "@/lib/sap/sessao";
import { prepararPedidos } from "@/lib/sap/preparar-pedidos";
import { aplicarPagamento, lerPagamentoPedido, type TipoPedidoSap } from "@/lib/sap/montar-pedidos";
import type { ResultadoPedidoTeste } from "@/types/financeiro";

const MAX_ATENDIMENTOS = 50;
const MAX_PEDIDOS = 5;

export const maxDuration = 60;

/** yyyyMMddHHmmss no fuso da clínica — vai no `comments` do teste */
function carimbo(agora = new Date()): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
    }).formatToParts(agora).map((x) => [x.type, x.value])
  );
  return `${p.year}${p.month}${p.day}${p.hour === "24" ? "00" : p.hour}${p.minute}${p.second}`;
}

/**
 * POST — pedido de TESTE ao SAP a partir de atendimentos selecionados em /financeiro.
 * Corpo: { tipo: "PV" | "PC", ids: string[], enviar?: boolean, pagamento? }
 * (`pagamento` só no PV, obrigatório no envio — igual ao envio real)
 *
 * - `enviar` ausente/false: só a prévia (payloads, recusados, bloqueios). Não chama o SAP.
 * - `enviar: true`: envia, SÓ em homologação, e NÃO grava nada no atendimento —
 *   o envio que fica registrado é o real (`/api/financeiro/sap/pedidos`).
 *   Pedido sem resposta (INCERTO) interrompe o resto: nunca reenviar sozinho.
 */
export async function POST(request: NextRequest) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem clínica associada" }, { status: 403 });
    if (!(await hasPermission(user, "edit_configuracoes")))
      return NextResponse.json({ success: false, error: "Sem permissão para testar a integração" }, { status: 403 });
    const tenantId = user.tenant.id;

    const body = (await request.json()) as Record<string, unknown>;
    const tipo = body.tipo;
    if (tipo !== "PV" && tipo !== "PC")
      return NextResponse.json({ success: false, error: "Tipo de pedido inválido" }, { status: 400 });
    const ids = body.ids;
    if (!Array.isArray(ids) || ids.length === 0 || !ids.every((i) => typeof i === "string" && i.length > 0 && i.length <= 64))
      return NextResponse.json({ success: false, error: "Selecione ao menos um atendimento" }, { status: 400 });
    if (ids.length > MAX_ATENDIMENTOS)
      return NextResponse.json({ success: false, error: `No teste, no máximo ${MAX_ATENDIMENTOS} atendimentos por vez` }, { status: 400 });
    const enviar = body.enviar === true;

    const config = await prisma.integracaoSap.findUnique({ where: { tenantId } });
    if (!config)
      return NextResponse.json({ success: false, error: "Configure a integração em Configurações › Integração SAP." }, { status: 400 });

    const { montagem, ignorados } = await prepararPedidos({
      tenantId,
      tipo,
      ids: ids as string[],
      config,
      referencia: `${config.prefixo_referencia}-TESTE-${carimbo()}`,
      recusarJaEnviados: false,
    });

    const base = { success: true, ambiente: config.ambiente, ignorados, ...montagem };
    if (!enviar) return NextResponse.json(base);

    // ── envio
    if (config.ambiente !== "HOMOLOGACAO")
      return NextResponse.json({ success: false, error: "O envio de teste só é permitido no ambiente de homologação." }, { status: 400 });
    if (montagem.bloqueios.length > 0)
      return NextResponse.json({ success: false, error: montagem.bloqueios.join(" ") }, { status: 400 });
    if (montagem.pedidos.length === 0)
      return NextResponse.json({ success: false, error: "Nenhum pedido a enviar: todos os atendimentos foram recusados." }, { status: 400 });
    if (montagem.pedidos.length > MAX_PEDIDOS)
      return NextResponse.json({ success: false, error: `No teste, no máximo ${MAX_PEDIDOS} pedidos por vez (selecione menos parceiros).` }, { status: 400 });
    const urlBase = urlDoAmbiente(config);
    if (!urlBase) return NextResponse.json({ success: false, error: "URL de homologação não preenchida." }, { status: 400 });

    // PV: forma de pagamento, data de recebimento e conta escolhidas no modal
    let pedidos = montagem.pedidos;
    if (tipo === "PV") {
      const lido = lerPagamentoPedido(body.pagamento);
      if (!lido.ok) return NextResponse.json({ success: false, error: lido.erro }, { status: 400 });
      const aplicado = aplicarPagamento(pedidos, lido.pagamento);
      if (!aplicado.ok) return NextResponse.json({ success: false, error: aplicado.erro }, { status: 400 });
      pedidos = aplicado.pedidos;
    }

    let token = await tokenSap(config);
    if (!token.ok)
      return NextResponse.json({ ...base, pedidos, enviado: false, erroLogin: token.mensagem, diagnosticoLogin: token.diagnostico ?? null });

    const resultados: ResultadoPedidoTeste[] = [];
    let jaRelogou = false;
    for (const p of pedidos) {
      const tempoLimiteMs = config.tempo_limite_segundos * 1000;
      let r = await enviarPedidoSap({ urlBase, tipo: tipo as TipoPedidoSap, token: token.token, payload: p.payload, tempoLimiteMs });
      // 401 vem antes de processar: seguro relogar UMA vez e repetir
      if (!r.ok && r.tipo === "auth" && !jaRelogou) {
        jaRelogou = true;
        token = await tokenSap(config, true);
        if (token.ok) r = await enviarPedidoSap({ urlBase, tipo: tipo as TipoPedidoSap, token: token.token, payload: p.payload, tempoLimiteMs });
      }
      resultados.push({
        cardCode: p.cardCode, bpl: p.bpl, filiais: p.filiais,
        parceiro: p.parceiro,
        atendimentos: p.atendimentos.length, linhas: p.linhas,
        total: p.total,
        ok: r.ok,
        docNum: r.ok ? r.docNum : null,
        mensagem: r.ok ? `Pedido criado no SAP: docNum ${r.docNum}.` : r.mensagem,
        diagnostico: r.diagnostico,
      });
      if (!r.ok && r.tipo === "incerto") break; // não seguir sem saber o que aconteceu
      if (!token.ok) break;
    }

    return NextResponse.json({ ...base, pedidos, enviado: true, resultados, naoEnviados: pedidos.length - resultados.length });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/financeiro/sap/teste", acao: "POST", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
