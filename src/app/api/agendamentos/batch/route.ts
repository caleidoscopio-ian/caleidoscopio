import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission, isAdminUser } from "@/lib/auth/server";
import { MSG_SO_AGENDA_PROPRIA, escopoAgenda, podeUsarAgenda } from "@/lib/agenda-propria";
import { mensagemConflitoProfissional } from "@/lib/conflito-agendamento";
import { StatusAgendamento } from "@/types/agendamento";
import { registrarErroApi } from "@/lib/erro-prisma";
import { montarCarimboCriacao } from "@/lib/carimbo-agendamento";
import { escopoFilialDoUsuario } from "@/lib/filial-pessoa";
import { validarFilialDaSala } from "@/lib/validar-filial-agendamento";
import { avisosDoAgendamento } from "@/lib/avisos-agendamento";
import { particularDoCorpo, pacienteSemConvenio, resolverValorParticular } from "@/lib/tabela-valores-paciente";

// API para criar múltiplos agendamentos de uma vez
export async function POST(request: NextRequest) {
  try {
    console.log("📝 API Agendamentos Batch - Criando agendamentos em massa...");

    // Autenticar usuário
    const user = await getAuthenticatedUser(request);

    if (!user) {
      console.error("❌ API Agendamentos Batch - Falha na autenticação");
      return NextResponse.json(
        {
          success: false,
          error: "Usuário não autenticado",
        },
        { status: 401 }
      );
    }

    if (!user.tenant || !user.tenant.id) {
      return NextResponse.json(
        { success: false, error: "Usuário não está associado a uma clínica" },
        { status: 403 }
      );
    }

    // Verificar permissão
    if (!await hasPermission(user, "create_patients")) {
      return NextResponse.json(
        { success: false, error: "Sem permissão para criar agendamentos" },
        { status: 403 }
      );
    }

    const body = await request.json();

    const {
      pacienteId,
      profissionalId,
      datas, // Array de strings ISO de datas
      horario, // String "HH:mm" - horário de início
      horario_fim, // String "HH:mm" - horário de término
      salaId,
      procedimento,
      status = StatusAgendamento.AGENDADO,
      observacoes,
      // Quando a recorrência é adicionada a um agendamento que já existe
      // (editar um avulso e ligar a repetição), o id dele vem aqui para que
      // todas as ocorrências fiquem na mesma série
      agendamentoOrigemId,
      // Módulo 26: a unidade vale para toda a série
      filialId,
    } = body;

    // Validações
    if (!pacienteId || !profissionalId || !datas || !Array.isArray(datas) || datas.length === 0 || !horario || !horario_fim || !salaId) {
      return NextResponse.json(
        { error: "Paciente, profissional, sala, datas (array), horário de início e fim são obrigatórios" },
        { status: 400 }
      );
    }

    // Sem "Agenda: ver de todos", só marca na própria agenda (@/lib/agenda-propria)
    if (!podeUsarAgenda(await escopoAgenda(user), [profissionalId])) {
      return NextResponse.json({ success: false, error: MSG_SO_AGENDA_PROPRIA }, { status: 403 });
    }

    // Verificar se paciente existe e pertence à clínica
    const paciente = await prisma.paciente.findFirst({
      where: {
        id: pacienteId,
        tenantId: user.tenant.id,
        ativo: true,
      },
    });

    if (!paciente) {
      return NextResponse.json(
        { error: "Paciente não encontrado ou não pertence a esta clínica" },
        { status: 404 }
      );
    }

    // Verificar se profissional existe e pertence à clínica
    const profissional = await prisma.profissional.findFirst({
      where: {
        id: profissionalId,
        tenantId: user.tenant.id,
        ativo: true,
      },
    });

    if (!profissional) {
      return NextResponse.json(
        { error: "Profissional não encontrado ou não pertence a esta clínica" },
        { status: 404 }
      );
    }

    // Verificar se sala existe (obrigatória agora)
    const salaExistente = await prisma.sala.findFirst({
      where: {
        id: salaId,
        tenantId: user.tenant.id,
        ativo: true,
      },
    });

    if (!salaExistente) {
      return NextResponse.json(
        { error: "Sala não encontrada ou não pertence a esta clínica" },
        { status: 404 }
      );
    }

    // Verificar procedimento se fornecido
    if (procedimento) {
      const procedimentoExistente = await prisma.procedimento.findFirst({
        where: {
          id: procedimento,
          tenantId: user.tenant.id,
          ativo: true,
        },
      });

      if (!procedimentoExistente) {
        return NextResponse.json(
          { error: "Procedimento não encontrado ou não pertence a esta clínica" },
          { status: 404 }
        );
      }
    }

    // Particular: um valor só para toda a recorrência, da Tabela de Valores do
    // paciente. Conferido ANTES de qualquer escrita (a série de origem é
    // atualizada logo abaixo) — sem valor, nada é criado.
    const particular =
      particularDoCorpo(body) === true || (await pacienteSemConvenio(user.tenant.id, pacienteId));
    let valorParticularNormalizado: number | null = null;
    if (particular) {
      const r = await resolverValorParticular({ tenantId: user.tenant.id, pacienteId, procedimentoId: procedimento });
      if (!r.ok) return NextResponse.json({ error: r.erro, codigo: r.codigo }, { status: 400 });
      valorParticularNormalizado = r.valor;
    }

    // Processar cada data
    const resultados = [];

    // Cada item de `datas` já chega como instante completo, montado no fuso do
    // navegador. O servidor NÃO recombina data + horário: em produção ele roda
    // em UTC e `setHours(9, 0)` gravava 09:00 UTC, ou seja 06:00 no horário de
    // Brasília. Daqui só sai a duração, que independe de fuso.
    const [hourInicio, minuteInicio] = horario.split(":").map(Number);
    const [hourFim, minuteFim] = horario_fim.split(":").map(Number);
    const duracaoMinutos = hourFim * 60 + minuteFim - (hourInicio * 60 + minuteInicio);

    if (!Number.isFinite(duracaoMinutos) || duracaoMinutos <= 0) {
      return NextResponse.json(
        { error: "Horário de término deve ser maior que o horário de início" },
        { status: 400 }
      );
    }

    // Agrupa os agendamentos desta recorrência para permitir excluir, cancelar
    // ou editar "este e os futuros" / "toda a série" depois.
    let serieId: string | null = datas.length > 1 ? randomUUID() : null;

    // Sala e filial são as mesmas para toda a série, então valida uma vez.
    const validacao = await validarFilialDaSala({
      tenantId: user.tenant.id,
      salaId,
      filialId: filialId ?? null,
      escopo: await escopoFilialDoUsuario(user.tenant.id, user.id, isAdminUser(user)),
    });
    if (!validacao.ok) {
      return NextResponse.json(
        { error: validacao.erro, details: validacao.detalhe },
        { status: validacao.status ?? 400 }
      );
    }

    // Mesmo carimbo de competência para todas as ocorrências da recorrência
    const carimbo = await montarCarimboCriacao(
      user.tenant.id,
      profissionalId,
      validacao.filialId
    );

    if (agendamentoOrigemId) {
      const origem = await prisma.agendamento.findFirst({
        where: {
          id: agendamentoOrigemId,
          paciente: { tenantId: user.tenant.id }, // 🔒 isolamento de tenant
        },
        select: { id: true, serieId: true },
      });

      if (!origem) {
        return NextResponse.json(
          { error: "Agendamento de origem não encontrado ou não pertence a esta clínica" },
          { status: 404 }
        );
      }

      // Reaproveita a série existente; se o agendamento era avulso, cria a
      // série agora e marca a origem, para ela entrar nas operações em lote
      serieId = origem.serieId ?? randomUUID();
      if (!origem.serieId) {
        await prisma.agendamento.update({
          where: { id: origem.id },
          data: { serieId },
        });
      }
    }

    // Agenda do profissional e da sala na JANELA das datas pedidas, carregada
    // uma vez só.
    //
    // Antes isso era um findMany por data, sem filtro de período: cada
    // ocorrência da recorrência trazia a agenda inteira do profissional, de
    // todos os tempos. Com 11 datas eram 11 varreduras completas, e o custo
    // cresce para sempre junto com o histórico da clínica.
    //
    // O filtro usa `horario_fim >= início da janela` e `data_hora <= fim da
    // janela`: agendamento que COMEÇA antes da janela mas termina dentro dela
    // ainda conflita, e cortar por `data_hora` sozinho o perderia.
    const instantes = (datas as string[])
      .map((d) => new Date(d))
      .filter((d) => !Number.isNaN(d.getTime()));

    const janela =
      instantes.length > 0
        ? {
            inicio: new Date(Math.min(...instantes.map((d) => d.getTime()))),
            fim: new Date(
              Math.max(...instantes.map((d) => d.getTime())) + duracaoMinutos * 60000
            ),
          }
        : null;

    const naJanela = janela
      ? { horario_fim: { gte: janela.inicio }, data_hora: { lte: janela.fim } }
      : {};

    const ativos = {
      notIn: [StatusAgendamento.CANCELADO, StatusAgendamento.FALTOU],
    };

    const [agendaProfissional, agendaSala] = await Promise.all([
      prisma.agendamento.findMany({
        where: { profissionalId, status: ativos, ...naJanela },
        select: { id: true, data_hora: true, horario_fim: true, pacienteId: true, serieId: true, createdAt: true },
      }),
      prisma.agendamento.findMany({
        where: { salaId, status: ativos, ...naJanela },
        select: { id: true, data_hora: true, horario_fim: true },
      }),
    ]);

    /** Choca com algum agendamento já existente? */
    const conflita = (
      agenda: { data_hora: Date; horario_fim: Date }[],
      inicio: Date,
      fim: Date
    ) => agenda.some((ag) => inicio < ag.horario_fim && fim > ag.data_hora);
    /** Agendamento já existente do profissional que ocupa o intervalo */
    const ocupanteDe = (inicio: Date, fim: Date) =>
      agendaProfissional.find((ag) => inicio < ag.horario_fim && fim > ag.data_hora);

    // Ocorrências criadas neste mesmo lote também ocupam a sala e o
    // profissional — duas datas iguais no mesmo envio se anulavam antes
    const criadosAgora: { data_hora: Date; horario_fim: Date }[] = [];

    for (const dataStr of datas) {
      try {
        // Instante recebido do cliente, usado como está
        const dataHora = new Date(dataStr);

        if (Number.isNaN(dataHora.getTime())) {
          resultados.push({
            data: dataStr,
            success: false,
            error: "Data inválida",
          });
          continue;
        }

        const dataFim = new Date(dataHora.getTime() + duracaoMinutos * 60000);

        const ocupante = ocupanteDe(dataHora, dataFim);
        if (ocupante || conflita(criadosAgora, dataHora, dataFim)) {
          resultados.push({
            data: dataStr,
            success: false,
            // mesmo paciente → diz que já foi marcado e quando (@/lib/conflito-agendamento)
            error: ocupante
              ? mensagemConflitoProfissional(ocupante, pacienteId, "Profissional já possui agendamento neste horário")
              : "Profissional já possui agendamento neste horário",
          });
          continue;
        }

        if (conflita(agendaSala, dataHora, dataFim)) {
          resultados.push({
            data: dataStr,
            success: false,
            error: "Sala já está ocupada neste horário",
          });
          continue;
        }

        // Criar agendamento
        const agendamento = await prisma.agendamento.create({
          data: {
            pacienteId,
            profissionalId,
            data_hora: dataHora,
            horario_fim: dataFim,
            duracao_minutos: Math.round((dataFim.getTime() - dataHora.getTime()) / 60000), // Calcular para compatibilidade
            salaId: salaId,
            sala: salaId,
            procedimentoId: procedimento || null,
            status,
            observacoes,
            valor_particular: valorParticularNormalizado,
            ...carimbo,
            serieId,
          },
          include: {
            paciente: {
              select: {
                id: true,
                nome: true,
                foto: true,
                cor_agenda: true,
              },
            },
            profissional: {
              select: {
                id: true,
                nome: true,
                especialidade: true,
              },
            },
            salaRelacao: {
              select: {
                id: true,
                nome: true,
                cor: true,
              },
            },
            procedimento: {
              select: {
                id: true,
                nome: true,
                codigo: true,
                cor: true,
              },
            },
          },
        });

        criadosAgora.push({ data_hora: dataHora, horario_fim: dataFim });

        resultados.push({
          data: dataStr,
          success: true,
          agendamento,
        });
      } catch (error) {
        registrarErroApi({ rota: "/api/agendamentos/batch", acao: "POST" }, error);
        resultados.push({
          data: dataStr,
          success: false,
          error: error instanceof Error ? error.message : "Erro desconhecido",
        });
      }
    }

    const sucessos = resultados.filter((r) => r.success).length;
    const falhas = resultados.filter((r) => !r.success).length;

    // Conferência de grade sobre a série inteira: AVISA, não bloqueia.
    // Diz quantas das ocorrências criadas caíram fora da grade — numa
    // recorrência isso é o que importa, porque datas diferentes caem em dias da
    // semana com grade diferente.
    const avisos = await avisosDoAgendamento({
      tenantId: user.tenant.id,
      profissionalId,
      filialId: validacao.filialId,
      ocorrencias: (datas as string[])
        .map((d) => new Date(d))
        .filter((d) => !isNaN(d.getTime()))
        .map((inicio) => ({
          inicio,
          fim: new Date(inicio.getTime() + duracaoMinutos * 60000),
        })),
    });

    console.log(
      `✅ Agendamento em massa concluído: ${sucessos} sucessos, ${falhas} falhas`
    );

    return NextResponse.json({
      success: true,
      message: `${sucessos} agendamento(s) criado(s) com sucesso, ${falhas} falha(s)`,
      resultados,
      resumo: {
        total: resultados.length,
        sucessos,
        falhas,
      },
      ...(avisos.length > 0 ? { avisos } : {}),
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/agendamentos/batch", acao: "POST" }, error);

    return NextResponse.json(
      {
        success: false,
        error: classificacao.mensagem ?? "Erro interno do servidor",
        details: error instanceof Error ? error.message : "Erro desconhecido", ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
