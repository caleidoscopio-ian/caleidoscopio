import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";
import type { ItemHistoricoFinanceiro } from "@/types/financeiro";

interface RouteParams { params: Promise<{ id: string }> }

/** GET — histórico de status financeiro de um atendimento (mais recente primeiro) */
export async function GET(request: NextRequest, { params }: RouteParams) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem clínica associada" }, { status: 403 });
    if (!(await hasPermission(user, "view_reports")))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });

    const { id } = await params;
    // Posse antes de consultar: agendamento isola pelo paciente; 404 e não 403
    const ag = await prisma.agendamento.findFirst({
      where: { id, paciente: { tenantId: user.tenant.id } },
      select: { id: true },
    });
    if (!ag) return NextResponse.json({ success: false, error: "Atendimento não encontrado" }, { status: 404 });

    const itens = await prisma.historicoStatusFinanceiro.findMany({
      where: { agendamentoId: ag.id, tenantId: user.tenant.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    const data: ItemHistoricoFinanceiro[] = itens.map((h) => ({
      id: h.id,
      status_anterior: h.status_anterior,
      status_novo: h.status_novo,
      origem: h.origem,
      usuario_nome: h.usuario_nome,
      observacao: h.observacao,
      createdAt: h.createdAt.toISOString(),
    }));
    return NextResponse.json({ success: true, data });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/financeiro/atendimentos/[id]/historico", acao: "GET", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
