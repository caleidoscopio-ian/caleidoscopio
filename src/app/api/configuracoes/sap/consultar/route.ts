import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";
import { urlDoAmbiente } from "@/lib/sap/config";
import { consultarStatusSap } from "@/lib/sap/cliente";
import { tokenSap } from "@/lib/sap/sessao";

/**
 * GET ?tipo=PV|PC&docNum=123 — consulta o status de um pedido no SAP
 * (ferramenta de teste de Configurações; a base do "Gerar Conciliação").
 * Só leitura no SAP. Grava apenas o token renovado, como o resto da integração.
 */
export async function GET(request: NextRequest) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem clínica associada" }, { status: 403 });
    if (!(await hasPermission(user, "edit_configuracoes")))
      return NextResponse.json({ success: false, error: "Sem permissão para consultar o SAP" }, { status: 403 });

    const sp = new URL(request.url).searchParams;
    const tipo = sp.get("tipo");
    if (tipo !== "PV" && tipo !== "PC")
      return NextResponse.json({ success: false, error: "Tipo inválido (PV ou PC)" }, { status: 400 });
    const docNum = Number(sp.get("docNum"));
    if (!Number.isInteger(docNum) || docNum <= 0 || docNum > 2_147_483_647)
      return NextResponse.json({ success: false, error: "Informe um docNum válido (número inteiro)" }, { status: 400 });

    const config = await prisma.integracaoSap.findUnique({ where: { tenantId: user.tenant.id } });
    const urlBase = config ? urlDoAmbiente(config) : null;
    if (!config || !urlBase)
      return NextResponse.json({ success: false, error: "Configure a URL do ambiente em uso." }, { status: 400 });

    let token = await tokenSap(config);
    if (!token.ok) return NextResponse.json({ success: true, ok: false, mensagem: token.mensagem, diagnostico: token.diagnostico ?? null });

    const tempoLimiteMs = config.tempo_limite_segundos * 1000;
    let r = await consultarStatusSap({ urlBase, tipo, token: token.token, docNum, tempoLimiteMs });
    if (!r.ok && r.tipo === "auth") {
      token = await tokenSap(config, true);
      if (token.ok) r = await consultarStatusSap({ urlBase, tipo, token: token.token, docNum, tempoLimiteMs });
    }

    return NextResponse.json({
      success: true,
      ok: r.ok,
      ambiente: config.ambiente,
      ...(r.ok
        ? { docNum: r.docNum, cancelado: r.cancelado, status: r.status, mensagem: `Pedido ${r.docNum} encontrado.` }
        : { mensagem: r.mensagem }),
      diagnostico: r.diagnostico,
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/configuracoes/sap/consultar", acao: "GET", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
