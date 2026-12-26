import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";
import { prepararPedidos } from "@/lib/sap/preparar-pedidos";
import { enviarPedidosReais } from "@/lib/sap/envio";
import { aplicarPagamento, lerPagamentoPedido } from "@/lib/sap/montar-pedidos";

const MAX_ATENDIMENTOS = 300;
/** ~3 s por pedido no SAP: 10 cabem com folga no limite da função */
const MAX_PEDIDOS = 10;

export const maxDuration = 60;

/**
 * POST — Gerar Pedido de Venda (PV) / Gerar Repasse (PC) de VERDADE.
 * Corpo: { tipo: "PV" | "PC", ids: string[], enviar?: boolean, pagamento? }
 *
 * `pagamento` (só PV, obrigatório no envio): { forma, dataRecebimento,
 * contas: { [chave do pedido]: contaId } } — ver `aplicarPagamento`.
 *
 * Sem `enviar`: prévia (o que vai, o que é recusado e por quê — inclusive
 * atendimento já enviado). Com `enviar: true`: exige a integração ATIVA em
 * Configurações e grava cada envio (`SapDocumento`) — ver `@/lib/sap/envio`.
 */
export async function POST(request: NextRequest) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem clínica associada" }, { status: 403 });
    if (!(await hasPermission(user, "send_sap")))
      return NextResponse.json({ success: false, error: "Sem permissão para enviar ao SAP" }, { status: 403 });
    const tenantId = user.tenant.id;

    const body = (await request.json()) as Record<string, unknown>;
    const tipo = body.tipo;
    if (tipo !== "PV" && tipo !== "PC")
      return NextResponse.json({ success: false, error: "Tipo de pedido inválido" }, { status: 400 });
    const ids = body.ids;
    if (!Array.isArray(ids) || ids.length === 0 || !ids.every((i) => typeof i === "string" && i.length > 0 && i.length <= 64))
      return NextResponse.json({ success: false, error: "Selecione ao menos um atendimento" }, { status: 400 });
    if (ids.length > MAX_ATENDIMENTOS)
      return NextResponse.json({ success: false, error: `No máximo ${MAX_ATENDIMENTOS} atendimentos por envio` }, { status: 400 });
    const enviar = body.enviar === true;

    const config = await prisma.integracaoSap.findUnique({ where: { tenantId } });
    if (!config)
      return NextResponse.json({ success: false, error: "Configure a integração em Configurações › Integração SAP." }, { status: 400 });

    const { montagem, ignorados } = await prepararPedidos({
      tenantId,
      tipo,
      ids: ids as string[],
      config,
      // o número real de cada envio só existe na reserva; a prévia mostra o formato
      referencia: `${config.prefixo_referencia}-(número do envio)`,
      recusarJaEnviados: true,
    });

    const base = { success: true, ambiente: config.ambiente, ativo: config.ativo, ignorados, ...montagem };
    if (!enviar) return NextResponse.json(base);

    if (!config.ativo)
      return NextResponse.json({ success: false, error: "A integração está desligada. Ative em Configurações › Integração SAP." }, { status: 400 });
    if (montagem.bloqueios.length > 0)
      return NextResponse.json({ success: false, error: montagem.bloqueios.join(" ") }, { status: 400 });
    if (montagem.pedidos.length === 0)
      return NextResponse.json({ success: false, error: "Nenhum pedido a enviar: todos os atendimentos foram recusados." }, { status: 400 });
    if (montagem.pedidos.length > MAX_PEDIDOS)
      return NextResponse.json(
        { success: false, error: `São ${montagem.pedidos.length} pedidos; envie no máximo ${MAX_PEDIDOS} por vez (filtre por convênio ou profissional).` },
        { status: 400 }
      );

    // PV: forma de pagamento, data de recebimento e conta escolhidas no modal
    let pedidos = montagem.pedidos;
    if (tipo === "PV") {
      const lido = lerPagamentoPedido(body.pagamento);
      if (!lido.ok) return NextResponse.json({ success: false, error: lido.erro }, { status: 400 });
      const aplicado = aplicarPagamento(pedidos, lido.pagamento);
      if (!aplicado.ok) return NextResponse.json({ success: false, error: aplicado.erro }, { status: 400 });
      pedidos = aplicado.pedidos;
    }

    const envio = await enviarPedidosReais({
      config,
      tipo,
      pedidos,
      autor: { id: user.id, nome: user.name || user.email },
    });
    return NextResponse.json({ ...base, pedidos, enviado: true, ...envio });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/financeiro/sap/pedidos", acao: "POST", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
