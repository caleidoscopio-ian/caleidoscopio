import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";
import {
  conciliarDocumentos,
  documentosParaConciliar,
  MAX_DOCUMENTOS_CONCILIACAO,
} from "@/lib/sap/conciliacao-sap";

export const maxDuration = 60;

/**
 * POST — Gerar Conciliação: atualiza o status no SAP dos pedidos que contêm os
 * atendimentos selecionados. Corpo: { tipo: "PV" | "PC", ids: string[] }.
 * Só leitura no SAP; grava status/cancelado nos nossos documentos.
 */
export async function POST(request: NextRequest) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem clínica associada" }, { status: 403 });
    if (!(await hasPermission(user, "send_sap")))
      return NextResponse.json({ success: false, error: "Sem permissão para consultar o SAP" }, { status: 403 });
    const tenantId = user.tenant.id;

    const body = (await request.json()) as Record<string, unknown>;
    const tipo = body.tipo;
    if (tipo !== "PV" && tipo !== "PC")
      return NextResponse.json({ success: false, error: "Tipo de pedido inválido" }, { status: 400 });
    const ids = body.ids;
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > 5000 || !ids.every((i) => typeof i === "string" && i.length > 0 && i.length <= 64))
      return NextResponse.json({ success: false, error: "Selecione ao menos um atendimento" }, { status: 400 });

    const config = await prisma.integracaoSap.findUnique({ where: { tenantId } });
    if (!config)
      return NextResponse.json({ success: false, error: "Configure a integração em Configurações › Integração SAP." }, { status: 400 });

    const documentos = await documentosParaConciliar(tenantId, tipo, ids as string[]);
    if (documentos.length === 0)
      return NextResponse.json({
        success: true,
        resultados: [],
        mensagem: `Nenhum dos atendimentos selecionados tem ${tipo === "PV" ? "Pedido de Venda" : "Pedido de Compra"} enviado ao SAP.`,
      });
    if (documentos.length > MAX_DOCUMENTOS_CONCILIACAO)
      return NextResponse.json(
        { success: false, error: `A seleção tem mais de ${MAX_DOCUMENTOS_CONCILIACAO} pedidos. Selecione menos atendimentos por vez.` },
        { status: 400 }
      );

    const r = await conciliarDocumentos({ config, tipo, documentos });
    return NextResponse.json({ success: true, ...r });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/financeiro/sap/conciliar", acao: "POST", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
