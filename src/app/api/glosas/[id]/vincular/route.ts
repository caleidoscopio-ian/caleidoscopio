import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";
import { chaveDia, parseFimPeriodo, parseInicioPeriodo } from "@/lib/datas-fuso";
import { statusPelaGlosaRegistrada, statusSemDerrubar } from "@/lib/financeiro/mudar-status";

interface RouteParams { params: Promise<{ id: string }> }

/** Janela em volta da data da guia: atendimento e guia nem sempre caem no mesmo dia */
const JANELA_DIAS = 7;

function deslocar(chave: string, dias: number): string {
  const [a, m, d] = chave.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

/**
 * GET — atendimentos candidatos para uma glosa SEM atendimento vinculado.
 * Usa o paciente provável (carteirinha) ou o `pacienteId` escolhido na tela,
 * na janela de ±7 dias da data de realização da guia (ou nos últimos 120 dias
 * se a guia não tem data).
 */
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem tenant" }, { status: 403 });
    if (!await hasPermission(user, "view_convenios"))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });

    const { id } = await params;
    const glosa = await prisma.glosa.findFirst({
      where: { id, tenantId: user.tenant.id },
      select: { id: true, pacienteId: true, demonstrativoGuia: { select: { data_realizacao: true } } },
    });
    if (!glosa) return NextResponse.json({ success: false, error: "Glosa não encontrada" }, { status: 404 });

    const pacienteParam = new URL(request.url).searchParams.get("pacienteId");
    let pacienteId = glosa.pacienteId;
    if (pacienteParam) {
      const p = await prisma.paciente.findFirst({ where: { id: pacienteParam, tenantId: user.tenant.id }, select: { id: true } });
      if (!p) return NextResponse.json({ success: false, error: "Paciente não encontrado" }, { status: 404 });
      pacienteId = p.id;
    }
    if (!pacienteId) return NextResponse.json({ success: true, data: { pacienteId: null, candidatos: [] } });

    const dataGuia = glosa.demonstrativoGuia?.data_realizacao ?? null;
    const centro = dataGuia ? dataGuia.toISOString().slice(0, 10) : chaveDia();
    const janela = dataGuia
      ? { gte: parseInicioPeriodo(deslocar(centro, -JANELA_DIAS)), lte: parseFimPeriodo(deslocar(centro, JANELA_DIAS)) }
      : { gte: parseInicioPeriodo(deslocar(centro, -120)), lte: parseFimPeriodo(centro) };

    const agendamentos = await prisma.agendamento.findMany({
      where: { pacienteId, paciente: { tenantId: user.tenant.id }, status: { not: "CANCELADO" }, data_hora: janela },
      select: {
        id: true,
        data_hora: true,
        status: true,
        profissional: { select: { nome: true } },
        procedimento: { select: { nome: true } },
        _count: { select: { glosas: true } },
      },
      take: 60,
    });

    const alvo = dataGuia ? dataGuia.getTime() : Date.now();
    const candidatos = agendamentos
      .sort((a, b) => Math.abs(a.data_hora.getTime() - alvo) - Math.abs(b.data_hora.getTime() - alvo))
      .map((a) => ({
        id: a.id,
        data_hora: a.data_hora.toISOString(),
        status: a.status,
        profissional: a.profissional?.nome ?? null,
        procedimento: a.procedimento?.nome ?? null,
        ja_tem_glosa: a._count.glosas > 0,
        mesmo_dia: !!dataGuia && chaveDia(a.data_hora) === centro,
      }));

    return NextResponse.json({ success: true, data: { pacienteId, candidatos } });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/glosas/[id]/vincular", acao: "GET" }, error);
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

/**
 * PATCH — liga a glosa ao atendimento escolhido. Só para glosa ainda sem
 * vínculo: trocar o atendimento de uma glosa já ligada não é esta ação.
 * A guia de origem passa a "conciliada" também, para a aba Conciliação e o
 * Detalhamento contarem a mesma história.
 */
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem tenant" }, { status: 403 });
    if (!await hasPermission(user, "edit_convenios"))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });

    const { id } = await params;
    const body = await request.json();
    const agendamentoId: unknown = body?.agendamentoId;
    if (typeof agendamentoId !== "string" || !agendamentoId)
      return NextResponse.json({ success: false, error: "Escolha o atendimento" }, { status: 400 });

    const glosa = await prisma.glosa.findFirst({
      where: { id, tenantId: user.tenant.id },
      select: { id: true, agendamentoId: true, convenioId: true, status: true, demonstrativoGuiaId: true },
    });
    if (!glosa) return NextResponse.json({ success: false, error: "Glosa não encontrada" }, { status: 404 });
    if (glosa.agendamentoId)
      return NextResponse.json({ success: false, error: "Esta glosa já está vinculada a um atendimento" }, { status: 409 });

    const agendamento = await prisma.agendamento.findFirst({
      where: { id: agendamentoId, paciente: { tenantId: user.tenant.id }, status: { not: "CANCELADO" } },
      select: { id: true, pacienteId: true, data_hora: true, paciente: { select: { nome: true, convenioId: true } } },
    });
    if (!agendamento) return NextResponse.json({ success: false, error: "Atendimento não encontrado" }, { status: 404 });

    await prisma.$transaction(async (tx) => {
      // tenant-ok: glosa e agendamento validados acima contra o tenant
      await tx.glosa.update({
        where: { id: glosa.id },
        data: {
          agendamentoId: agendamento.id,
          pacienteId: agendamento.pacienteId,
          ...(!glosa.convenioId && agendamento.paciente.convenioId ? { convenioId: agendamento.paciente.convenioId } : {}),
        },
      });
      if (glosa.demonstrativoGuiaId) {
        // tenant-ok: guia ligada à glosa do tenant
        await tx.demonstrativoGuia.update({
          where: { id: glosa.demonstrativoGuiaId },
          data: { agendamentoId: agendamento.id, status_conciliacao: "CONCILIADO_GLOSA" },
        });
      }
      await tx.glosaHistorico.create({
        data: {
          glosaId: glosa.id,
          tenantId: user!.tenant!.id,
          status_anterior: glosa.status,
          status_novo: glosa.status,
          titulo: "Atendimento vinculado",
          descricao: `Vinculada ao atendimento de ${agendamento.paciente.nome} em ${agendamento.data_hora.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`,
          usuario_nome: user!.name || user!.email,
          usuario_id: user!.id,
        },
      });
    });

    // Atendimento passou a ter glosa → Glosado (depois do vínculo gravado)
    const statusFin = await statusSemDerrubar(
      { rota: "/api/glosas/[id]/vincular", acao: "PATCH", tenantId: user.tenant.id, usuarioId: user.id },
      () =>
        statusPelaGlosaRegistrada({
          tenantId: user!.tenant!.id,
          agendamentoId: agendamento.id,
          autor: { id: user!.id, nome: user!.name || user!.email },
          observacao: "Glosa vinculada ao atendimento",
        })
    );

    return NextResponse.json({
      success: true,
      ...(statusFin.ok ? {} : { aviso: `O status financeiro do atendimento não foi atualizado (ref ${statusFin.ref}).` }),
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/glosas/[id]/vincular", acao: "PATCH", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
