import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";
import { definirMatriz, ErroMatriz } from "@/lib/filial-matriz";

interface RouteParams { params: Promise<{ id: string }> }

/** POST — define esta filial como a matriz da clínica (a anterior deixa de ser). */
export async function POST(request: NextRequest, { params }: RouteParams) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Usuário não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Usuário sem clínica associada" }, { status: 403 });
    if (!(await hasPermission(user, "edit_filiais")))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });

    const { id } = await params;
    await definirMatriz(user.tenant.id, id);
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof ErroMatriz)
      return NextResponse.json({ success: false, error: error.message }, { status: error.status });
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/filiais/[id]/matriz", acao: "POST", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
