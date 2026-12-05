import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";
import { ehStatusFinanceiro, ROTULO_STATUS_FINANCEIRO } from "@/lib/financeiro/status-financeiro";
import { ErroConcorrenciaStatus, mudarStatusManual } from "@/lib/financeiro/mudar-status";

const MAX_IDS = 5000;

/**
 * POST — muda o status financeiro de atendimentos em lote (manual).
 * Corpo: { ids: string[], status, observacao? }. Qualquer status → qualquer
 * status; cada mudança fica no histórico com quem fez.
 */
export async function POST(request: NextRequest) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem clínica associada" }, { status: 403 });
    if (!(await hasPermission(user, "edit_status_financeiro")))
      return NextResponse.json({ success: false, error: "Sem permissão para alterar o status" }, { status: 403 });

    const body = (await request.json()) as Record<string, unknown>;
    const ids = body.ids;
    if (!Array.isArray(ids) || ids.length === 0 || !ids.every((i) => typeof i === "string" && i.length > 0 && i.length <= 64))
      return NextResponse.json({ success: false, error: "Selecione ao menos um atendimento" }, { status: 400 });
    if (ids.length > MAX_IDS)
      return NextResponse.json({ success: false, error: `No máximo ${MAX_IDS} atendimentos por vez` }, { status: 400 });
    if (!ehStatusFinanceiro(body.status))
      return NextResponse.json({ success: false, error: "Status inválido" }, { status: 400 });
    let observacao: string | null = null;
    if (body.observacao !== undefined && body.observacao !== null) {
      if (typeof body.observacao !== "string")
        return NextResponse.json({ success: false, error: "Observação inválida" }, { status: 400 });
      observacao = body.observacao.trim().slice(0, 500) || null;
    }

    const r = await mudarStatusManual({
      tenantId: user.tenant.id,
      ids: ids as string[],
      novo: body.status,
      autor: { id: user.id, nome: user.name || user.email },
      observacao,
    });

    return NextResponse.json({ success: true, ...r, status: body.status, rotulo: ROTULO_STATUS_FINANCEIRO[body.status] });
  } catch (error) {
    if (error instanceof ErroConcorrenciaStatus)
      return NextResponse.json({ success: false, error: error.message }, { status: 409 });
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/financeiro/status", acao: "POST", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
