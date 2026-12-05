import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { Prisma } from "@prisma/client";
import type { GlosaHistoricoItem } from "@/types/glosa";
import { INCLUDE_GLOSA, montarGlosa } from "@/lib/glosas/montar";
import { registrarErroApi } from "@/lib/erro-prisma";

interface RouteParams { params: Promise<{ id: string }> }

const INCLUDE = { ...INCLUDE_GLOSA, historico: { orderBy: { createdAt: "asc" as const } } } satisfies Prisma.GlosaInclude;


export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!await hasPermission(user, "view_convenios"))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });

    const { id } = await params;
    const glosa = await prisma.glosa.findFirst({
      where: { id, tenantId: user.tenant!.id },
      include: INCLUDE,
    });
    if (!glosa) return NextResponse.json({ success: false, error: "Glosa não encontrada" }, { status: 404 });

    const historico: GlosaHistoricoItem[] = glosa.historico.map((h) => ({
      id: h.id,
      status_anterior: h.status_anterior as GlosaHistoricoItem["status_anterior"],
      status_novo: h.status_novo as GlosaHistoricoItem["status_novo"],
      titulo: h.titulo,
      descricao: h.descricao,
      usuario_nome: h.usuario_nome,
      createdAt: h.createdAt.toISOString(),
    }));

    return NextResponse.json({ success: true, data: { ...montarGlosa(glosa), historico } });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/glosas/[id]", acao: "GET" }, error);
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

export async function PUT(request: NextRequest, { params }: RouteParams) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!await hasPermission(user, "edit_convenios"))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });

    const { id } = await params;
    const glosa = await prisma.glosa.findFirst({ where: { id, tenantId: user.tenant!.id } });
    if (!glosa) return NextResponse.json({ success: false, error: "Glosa não encontrada" }, { status: 404 });

    const body = await request.json() as Partial<{
      valor_cobrado: number; valor_glosado: number; categoria: string;
      codigo_glosa: string; motivo: string; data_glosa: string; observacoes: string;
    }>;

    const updated = await prisma.glosa.update({
      where: { id },
      data: {
        ...(body.valor_cobrado !== undefined ? { valor_cobrado: body.valor_cobrado } : {}),
        ...(body.valor_glosado !== undefined ? { valor_glosado: body.valor_glosado } : {}),
        ...(body.categoria ? { categoria: body.categoria as Prisma.GlosaUpdateInput["categoria"] } : {}),
        ...(body.codigo_glosa !== undefined ? { codigo_glosa: body.codigo_glosa } : {}),
        ...(body.motivo ? { motivo: body.motivo } : {}),
        ...(body.data_glosa ? { data_glosa: new Date(body.data_glosa) } : {}),
        ...(body.observacoes !== undefined ? { observacoes: body.observacoes } : {}),
      },
    });

    return NextResponse.json({ success: true, data: updated });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/glosas/[id]", acao: "PUT" }, error);
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!await hasPermission(user, "delete_convenios"))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });

    const { id } = await params;
    const glosa = await prisma.glosa.findFirst({ where: { id, tenantId: user.tenant!.id } });
    if (!glosa) return NextResponse.json({ success: false, error: "Glosa não encontrada" }, { status: 404 });

    await prisma.glosa.delete({ where: { id } });
    return NextResponse.json({ success: true });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/glosas/[id]", acao: "DELETE" }, error);
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
