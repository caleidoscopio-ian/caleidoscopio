import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";

interface RouteParams { params: Promise<{ id: string }> }

/** ENVIANDO mais novo que isso ainda pode estar em andamento */
const ENVIANDO_ANTIGO_MS = 3 * 60 * 1000;

/**
 * POST — resolve um pedido INCERTO (ou ENVIANDO travado): alguém conferiu no
 * SAP pelo `comments` (CALEIDO-000123) e diz o que aconteceu.
 * Corpo: { criado: true, docNum: number } | { criado: false }
 *   criado     → ENVIADO com o docNum informado (atendimentos continuam no pedido)
 *   não criado → ERRO e atendimentos liberados para reenviar
 */
export async function POST(request: NextRequest, { params }: RouteParams) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem clínica associada" }, { status: 403 });
    if (!(await hasPermission(user, "send_sap")))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });
    const tenantId = user.tenant.id;

    const { id } = await params;
    const doc = await prisma.sapDocumento.findFirst({
      where: { id, tenantId },
      select: { id: true, estado: true, enviado_em: true, referencia: true },
    });
    if (!doc) return NextResponse.json({ success: false, error: "Pedido não encontrado" }, { status: 404 });
    const travado = doc.estado === "ENVIANDO" && Date.now() - doc.enviado_em.getTime() > ENVIANDO_ANTIGO_MS;
    if (doc.estado !== "INCERTO" && !travado)
      return NextResponse.json(
        { success: false, error: doc.estado === "ENVIANDO" ? "O envio ainda pode estar em andamento. Aguarde alguns minutos." : "Este pedido não está pendente de confirmação." },
        { status: 409 }
      );

    const body = (await request.json()) as Record<string, unknown>;
    const quem = `${user.name || user.email} em ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}`;

    if (body.criado === true) {
      const docNum = Number(body.docNum);
      if (!Number.isInteger(docNum) || docNum <= 0)
        return NextResponse.json({ success: false, error: "Informe o docNum que o SAP mostra para este pedido" }, { status: 400 });
      // updateMany condicional: duas pessoas resolvendo ao mesmo tempo não se sobrepõem
      const r = await prisma.sapDocumento.updateMany({
        where: { id: doc.id, tenantId, estado: doc.estado },
        data: { estado: "ENVIADO", doc_num: docNum, erro: `Confirmado como criado (docNum ${docNum}) por ${quem}.` },
      });
      if (r.count === 0) return NextResponse.json({ success: false, error: "Outra pessoa já resolveu este pedido." }, { status: 409 });
      return NextResponse.json({ success: true, estado: "ENVIADO", docNum });
    }

    if (body.criado === false) {
      const [r] = await prisma.$transaction([
        prisma.sapDocumento.updateMany({
          where: { id: doc.id, tenantId, estado: doc.estado },
          data: { estado: "ERRO", erro: `Confirmado como NÃO criado no SAP por ${quem}.` },
        }),
        prisma.sapDocumentoItem.updateMany({ where: { sapDocumentoId: doc.id, tenantId }, data: { ativo: false, chave_ativa: null } }),
      ]);
      if (r.count === 0) return NextResponse.json({ success: false, error: "Outra pessoa já resolveu este pedido." }, { status: 409 });
      return NextResponse.json({ success: true, estado: "ERRO" });
    }

    return NextResponse.json({ success: false, error: "Informe se o pedido foi criado no SAP" }, { status: 400 });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/financeiro/sap/documentos/[id]/resolver", acao: "POST", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
