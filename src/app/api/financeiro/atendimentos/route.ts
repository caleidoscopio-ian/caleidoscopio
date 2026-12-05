import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser, hasPermission, isAdminUser } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";
import { parseFimPeriodo, parseInicioPeriodo } from "@/lib/datas-fuso";
import { escopoFilialDoUsuario, intersecaoFilial } from "@/lib/filial-pessoa";
import { ehStatusFinanceiro } from "@/lib/financeiro/status-financeiro";
import {
  carregarAtendimentosFinanceiro,
  ErroLimiteAtendimentos,
  idsDoFiltro,
  type FiltroAtendimentosFinanceiro,
} from "@/lib/financeiro/atendimentos";

/**
 * GET — atendimentos finalizados da página Financeiro, com status
 * financeiro, valor cobrado e repasse.
 *
 * `?somenteIds=1` devolve só `{ id, status_financeiro }` do filtro (botão
 * "selecionar todos").
 */
export async function GET(request: NextRequest) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem clínica associada" }, { status: 403 });
    if (!(await hasPermission(user, "view_reports")))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });

    const sp = new URL(request.url).searchParams;
    const ini = sp.get("dataInicio");
    const fim = sp.get("dataFim");
    if (!ini || !fim)
      return NextResponse.json({ success: false, error: "dataInicio e dataFim são obrigatórios" }, { status: 400 });
    const inicio = parseInicioPeriodo(ini);
    const termino = parseFimPeriodo(fim);
    if (isNaN(inicio.getTime()) || isNaN(termino.getTime()) || termino < inicio)
      return NextResponse.json({ success: false, error: "Período inválido" }, { status: 400 });
    if ((termino.getTime() - inicio.getTime()) / 86_400_000 > 366)
      return NextResponse.json({ success: false, error: "Período máximo de 12 meses" }, { status: 400 });

    const statusParam = sp.get("status");
    const status = statusParam ? statusParam.split(",").filter(ehStatusFinanceiro) : [];

    const filialParam = sp.get("filialId");
    const escopo = await escopoFilialDoUsuario(user.tenant.id, user.id, isAdminUser(user));
    const filiais = intersecaoFilial(escopo, filialParam ? [filialParam] : null);

    const filtro: FiltroAtendimentosFinanceiro = {
      tenantId: user.tenant.id,
      inicio,
      fim: termino,
      filiais,
      profissionalId: sp.get("profissionalId") || null,
      convenioId: sp.get("convenioId") || null,
      procedimentoId: sp.get("procedimentoId") || null,
      busca: (sp.get("busca") ?? "").trim().slice(0, 100),
      status,
    };

    if (sp.get("somenteIds") === "1") {
      return NextResponse.json({ success: true, itens: await idsDoFiltro(filtro) });
    }

    const page = Math.max(1, parseInt(sp.get("page") ?? "1") || 1);
    const pageSize = Math.min(200, Math.max(1, parseInt(sp.get("pageSize") ?? "50") || 50));
    const { linhas, resumo, resumoRepasse } = await carregarAtendimentosFinanceiro(filtro);

    return NextResponse.json({
      success: true,
      data: linhas.slice((page - 1) * pageSize, page * pageSize),
      total: linhas.length,
      page,
      pageSize,
      resumo,
      resumoRepasse,
    });
  } catch (error) {
    if (error instanceof ErroLimiteAtendimentos)
      return NextResponse.json({ success: false, error: error.message }, { status: 400 });
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/financeiro/atendimentos", acao: "GET", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
