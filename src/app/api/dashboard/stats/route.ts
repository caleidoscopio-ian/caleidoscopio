/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { inicioDoMes } from "@/lib/datas-fuso";
import { getAuthenticatedUser, isAdminUser } from "@/lib/auth/server";
import { escopoAgenda } from "@/lib/agenda-propria";
import { filtroPacientesDoEscopo } from "@/lib/pacientes-da-agenda";
import { registrarErroApi } from "@/lib/erro-prisma";

// API para buscar estatísticas do dashboard
export async function GET(request: NextRequest) {
  try {
    console.log("📊 API Dashboard/Stats - Buscando estatísticas...");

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
    const isAdmin = isAdminUser(user);

    // Mesma regra da agenda e de Iniciar Sessão (SES-01): quem vê todas as
    // agendas vê a clínica; o terapeuta, só os pacientes da própria agenda.
    const escopo = await escopoAgenda(user);
    const dosPacientes = filtroPacientesDoEscopo(escopo);

    // Buscar estatísticas baseadas no perfil
    const stats: any = {};
    stats.escopo = escopo.restrito ? (escopo.profissionalId ? "agenda" : "sem-profissional") : "todos";

    // 1. Total de Pacientes
    stats.totalPacientes = await prisma.paciente.count({
      where: { tenantId, ...dosPacientes },
    });

    // 2. Sessões em Andamento (Curriculum)
    stats.sessoesEmAndamento = await prisma.sessaoCurriculum.count({
      where: {
        paciente: { tenantId, ...dosPacientes },
        status: "EM_ANDAMENTO",
      },
    });

    // 3. Sessões Finalizadas no Mês Atual (Curriculum)
    // Mês atual no fuso da clínica, não no do servidor
    const inicioMes = inicioDoMes();

    stats.sessoesRealizadasMes = await prisma.sessaoCurriculum.count({
      where: {
        paciente: { tenantId, ...dosPacientes },
        status: "FINALIZADA",
        finalizada_em: {
          gte: inicioMes,
        },
      },
    });

    // 4. Anamneses Pendentes (Rascunho)
    stats.anamnesesPendentes = await prisma.anamnese.count({
      where: {
        tenantId,
        status: "RASCUNHO",
        paciente: { tenantId, ...dosPacientes },
      },
    });

    // 5. Total de Atividades Clínicas
    stats.atividadesCadastradas = await prisma.atividade.count({
      where: { tenantId },
    });

    // Se for Admin, buscar estatísticas adicionais
    if (isAdmin) {
      stats.totalTerapeutas = await prisma.profissional.count({
        where: { tenantId },
      });
    }

    // 6. Próximas Sessões (Agenda) - placeholder
    // TODO: Implementar quando tivermos agendamentos
    stats.sessõesHoje = 0;

    console.log(`✅ Estatísticas calculadas para tenant ${tenantId}`);

    return NextResponse.json({
      success: true,
      data: stats,
      tenant: {
        id: user.tenant.id,
        name: user.tenant.name,
      },
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/dashboard/stats", acao: "GET" }, error);
    return NextResponse.json(
      {
        success: false,
        error: classificacao.mensagem ?? "Erro interno do servidor",
        details: error instanceof Error ? error.message : "Erro desconhecido", ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
