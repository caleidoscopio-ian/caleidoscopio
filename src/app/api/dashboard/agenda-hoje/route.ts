import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { inicioDoDia, fimDoDia } from "@/lib/datas-fuso";
import { getAuthenticatedUser } from "@/lib/auth/server";
import { escopoPacientesSessao } from "@/lib/pacientes-da-agenda";
import { registrarErroApi } from "@/lib/erro-prisma";

// API para buscar agendamentos do dia atual
export async function GET(request: NextRequest) {
  try {
    console.log(
      "📅 API Dashboard/Agenda-Hoje - Buscando agendamentos do dia..."
    );

    const user = await getAuthenticatedUser(request);

    if (!user) {
      return NextResponse.json(
        { success: false, error: "Usuário não autenticado" },
        { status: 401 }
      );
    }

    if (!user.tenant?.id) {
      return NextResponse.json(
        { success: false, error: "Usuário não está associado a uma clínica" },
        { status: 403 }
      );
    }

    const tenantId = user.tenant.id;
    // "Ver de todos" é PERMISSÃO, não cargo (mesma regra da /agenda): a
    // recepção não-admin via a agenda de hoje vazia no dashboard
    const escopo = await escopoPacientesSessao(user);
    if (escopo.restrito && !escopo.profissionalId) {
      return NextResponse.json({ success: true, data: [] });
    }

    // Dia atual no fuso da clínica — não no fuso do servidor, que em
    // produção é UTC e viraria o dia às 21:00 no horário de Brasília
    const inicioHoje = inicioDoDia();
    const fimHoje = fimDoDia();

    // Buscar agendamentos do dia
    const agendamentosHoje = await prisma.agendamento.findMany({
      where: {
        // 🔒 CRÍTICO: agendamento não tem tenantId próprio — o isolamento vem
        // pelo paciente. Sem isto, um admin via a agenda de TODAS as clínicas.
        paciente: { tenantId },
        data_hora: {
          gte: inicioHoje,
          lte: fimHoje,
        },
        // Sem "ver de todos": só os agendamentos do próprio profissional
        ...(escopo.restrito && escopo.profissionalId ? { profissionalId: escopo.profissionalId } : {}),
      },
      include: {
        paciente: {
          select: {
            id: true,
            nome: true,
          },
        },
        profissional: {
          select: {
            id: true,
            nome: true,
          },
        },
      },
      orderBy: {
        data_hora: "asc",
      },
    });

    console.log(
      `✅ ${agendamentosHoje.length} agendamentos encontrados para hoje`
    );

    return NextResponse.json({
      success: true,
      data: agendamentosHoje,
      tenant: {
        id: user.tenant.id,
        name: user.tenant.name,
      },
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/dashboard/agenda-hoje", acao: "GET" }, error);
    return NextResponse.json(
      {
        success: false,
        error: classificacao.mensagem ?? "Erro interno do servidor",
        details: error instanceof Error ? error.message : "Erro desconhecido", ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
