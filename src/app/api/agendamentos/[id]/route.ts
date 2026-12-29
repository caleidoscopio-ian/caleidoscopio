/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission, isAdminUser } from "@/lib/auth/server";
import { MSG_SO_AGENDA_PROPRIA, agendaRestrita, podeUsarAgendaDe } from "@/lib/agenda-propria";
import { mensagemConflitoProfissional } from "@/lib/conflito-agendamento";
import { StatusAgendamento } from "@/types/agendamento";
import { Prisma } from "@prisma/client";
import { registrarErroApi } from "@/lib/erro-prisma";
import {
  isEscopoSerie,
  filtroDataDoEscopo,
  temHistoricoProtegido,
} from "@/lib/serie-agendamento";
import { montarCarimboCriacao, resolverValorCobrado } from "@/lib/carimbo-agendamento";
import { escopoFilialDoUsuario } from "@/lib/filial-pessoa";
import { validarFilialDaSala } from "@/lib/validar-filial-agendamento";
import { particularDoCorpo, pacienteSemConvenio, resolverValorParticular } from "@/lib/tabela-valores-paciente";

// GET - Buscar agendamento específico
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params

    // Autenticar usuário
    const user = await getAuthenticatedUser(request);

    if (!user || !user.tenant) {
      return NextResponse.json(
        { error: "Usuário não autenticado" },
        { status: 401 }
      );
    }

    // Buscar agendamento com verificação de tenant
    const agendamento = await prisma.agendamento.findFirst({
      where: {
        id,
        // 🔒 CRÍTICO: Verificar tenant através do paciente
        paciente: {
          tenantId: user.tenant.id,
        },
      },
      include: {
        paciente: {
          select: {
            id: true,
            nome: true,
            foto: true,
            cor_agenda: true,
            telefone: true,
            email: true,
          },
        },
        profissional: {
          select: {
            id: true,
            nome: true,
            especialidade: true,
            email: true,
            telefone: true,
          },
        },
        // Contexto do atendimento (faixa de Iniciar Sessão aberta pela agenda)
        salaRelacao: { select: { id: true, nome: true, cor: true } },
        procedimento: { select: { id: true, nome: true, cor: true } },
      },
    });

    if (!agendamento) {
      return NextResponse.json(
        { error: "Agendamento não encontrado ou não pertence a esta clínica" },
        { status: 404 }
      );
    }

    return NextResponse.json(agendamento);
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/agendamentos/[id]", acao: "GET" }, error);
    return NextResponse.json(
      { error: classificacao.mensagem ?? "Erro ao buscar agendamento", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

// PUT - Atualizar agendamento
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    // Escopo da edição na série: single (padrão) | past | future | all
    const modo = new URL(request.url).searchParams.get("mode") || "single";

    // Autenticar usuário
    const user = await getAuthenticatedUser(request);

    if (!user || !user.tenant) {
      return NextResponse.json(
        { error: "Usuário não autenticado" },
        { status: 401 }
      );
    }

    // Verificar permissão
    if (!await hasPermission(user, "edit_patients")) {
      return NextResponse.json(
        { error: "Sem permissão para editar agendamentos" },
        { status: 403 }
      );
    }

    const body = await request.json();

    // Verificar se agendamento existe e pertence à clínica
    const agendamentoExistente = await prisma.agendamento.findFirst({
      where: {
        id,
        // 🔒 CRÍTICO: Verificar tenant através do paciente
        paciente: {
          tenantId: user.tenant.id,
        },
      },
    });

    if (!agendamentoExistente) {
      return NextResponse.json(
        { error: "Agendamento não encontrado ou não pertence a esta clínica" },
        { status: 404 }
      );
    }

    // Sem "Agenda: ver de todos", só mexe na própria agenda — de onde vem e
    // para onde vai (@/lib/agenda-propria)
    if (!(await podeUsarAgendaDe(user, user.tenant.id, [agendamentoExistente.profissionalId, body.profissionalId]))) {
      return NextResponse.json({ error: MSG_SO_AGENDA_PROPRIA }, { status: 403 });
    }

    // Se está alterando horário ou profissional, verificar conflito
    if (body.data_hora || body.horario_fim || body.profissionalId) {
      const profissionalId =
        body.profissionalId || agendamentoExistente.profissionalId;
      const dataHora = body.data_hora
        ? new Date(body.data_hora)
        : agendamentoExistente.data_hora;
      const dataFim = body.horario_fim
        ? new Date(body.horario_fim)
        : new Date(agendamentoExistente.horario_fim);

      // Buscar agendamentos conflitantes do profissional
      const agendamentosProf = await prisma.agendamento.findMany({
        where: {
          id: { not: id },
          profissionalId,
          status: {
            notIn: [StatusAgendamento.CANCELADO, StatusAgendamento.FALTOU],
          },
        },
        select: {
          id: true,
          data_hora: true,
          horario_fim: true,
          pacienteId: true,
          serieId: true,
          createdAt: true,
        },
      });

      const conflitoProf = agendamentosProf.find((ag) => {
        const agInicio = new Date(ag.data_hora);
        const agFim = new Date(ag.horario_fim);
        return dataHora < agFim && dataFim > agInicio;
      });

      if (conflitoProf) {
        return NextResponse.json(
          {
            error: mensagemConflitoProfissional(
              conflitoProf,
              body.pacienteId || agendamentoExistente.pacienteId,
              "Já existe um agendamento neste horário para este profissional"
            ),
          },
          { status: 409 }
        );
      }

      // Se está alterando sala, verificar conflito na sala
      const salaId = body.sala || agendamentoExistente.salaId;
      if (salaId) {
        const agendamentosSala = await prisma.agendamento.findMany({
          where: {
            id: { not: id },
            salaId,
            status: {
              notIn: [StatusAgendamento.CANCELADO, StatusAgendamento.FALTOU],
            },
          },
          select: {
            id: true,
            data_hora: true,
            horario_fim: true,
          },
        });

        const conflitoSala = agendamentosSala.find((ag) => {
          const agInicio = new Date(ag.data_hora);
          const agFim = new Date(ag.horario_fim);
          return dataHora < agFim && dataFim > agInicio;
        });

        if (conflitoSala) {
          return NextResponse.json(
            {
              error: "Sala já está ocupada neste horário",
            },
            { status: 409 }
          );
        }
      }
    }

    // Preparar dados para atualização
    const updateData: any = {};

    if (body.pacienteId) updateData.pacienteId = body.pacienteId;
    if (body.profissionalId) updateData.profissionalId = body.profissionalId;
    if (body.data_hora) updateData.data_hora = new Date(body.data_hora);
    if (body.horario_fim) updateData.horario_fim = new Date(body.horario_fim);

    // Calcular duração se ambos os horários foram fornecidos
    if (body.data_hora && body.horario_fim) {
      const inicio = new Date(body.data_hora);
      const fim = new Date(body.horario_fim);
      updateData.duracao_minutos = Math.round((fim.getTime() - inicio.getTime()) / 60000);
    }

    // Trocar a sala pode trocar a unidade do atendimento. A filial é revalidada
    // e regravada junto, para o par sala×filial nunca ficar inconsistente.
    let filialResolvida: string | null | undefined;
    if (body.sala !== undefined || body.filialId !== undefined) {
      const salaAlvo = body.sala ?? agendamentoExistente.salaId;
      const validacao = await validarFilialDaSala({
        tenantId: user.tenant.id,
        salaId: salaAlvo,
        filialId: body.filialId ?? null,
        escopo: await escopoFilialDoUsuario(user.tenant.id, user.id, isAdminUser(user)),
      });
      if (!validacao.ok) {
        return NextResponse.json(
          { success: false, error: validacao.erro, details: validacao.detalhe },
          { status: validacao.status ?? 400 }
        );
      }
      filialResolvida = validacao.filialId;
      updateData.filialId = filialResolvida;
    }

    if (body.sala !== undefined) {
      updateData.salaId = body.sala;
      updateData.sala = body.sala; // Manter campo legado
    }
    if (body.procedimento !== undefined) updateData.procedimentoId = body.procedimento;
    if (body.status) updateData.status = body.status;

    // Trocar o profissional redefine de quem é o atendimento — o carimbo de
    // competência tem de acompanhar, senão filial e especialidade ficam do
    // profissional antigo.
    if (body.profissionalId && body.profissionalId !== agendamentoExistente.profissionalId) {
      // A filial NÃO muda por troca de profissional: o atendimento continua na
      // mesma unidade física. Só a especialidade acompanha.
      Object.assign(
        updateData,
        await montarCarimboCriacao(
          user.tenant.id,
          body.profissionalId,
          filialResolvida !== undefined ? filialResolvida : agendamentoExistente.filialId
        )
      );
    }
    if (body.observacoes !== undefined)
      updateData.observacoes = body.observacoes;

    // Particular: o valor vem da Tabela de Valores do paciente
    // (@/lib/tabela-valores-paciente). Editar o agendamento pega o valor ATUAL
    // da tabela — é assim que um agendamento futuro passa a usar um preço novo.
    // Atendimento já realizado mantém o valor do dia, a menos que paciente ou
    // procedimento mudem. Corpo que não fala de particular (só status, p. ex.
    // o check-in) não mexe no valor.
    {
      const particularPedido = particularDoCorpo(body);
      const pacienteFinal: string = body.pacienteId || agendamentoExistente.pacienteId;
      const procedimentoFinal: string | null =
        body.procedimento !== undefined ? body.procedimento || null : agendamentoExistente.procedimentoId;
      const mudouPacienteOuProcedimento =
        pacienteFinal !== agendamentoExistente.pacienteId ||
        procedimentoFinal !== agendamentoExistente.procedimentoId;
      const realizado = agendamentoExistente.status === StatusAgendamento.ATENDIDO;

      if ((particularPedido !== undefined || mudouPacienteOuProcedimento) && !(realizado && !mudouPacienteOuProcedimento)) {
        const particular =
          (particularPedido ?? agendamentoExistente.valor_particular !== null) ||
          (await pacienteSemConvenio(user.tenant.id, pacienteFinal));
        if (!particular) {
          updateData.valor_particular = null;
        } else {
          const r = await resolverValorParticular({
            tenantId: user.tenant.id,
            pacienteId: pacienteFinal,
            procedimentoId: procedimentoFinal,
          });
          if (!r.ok) return NextResponse.json({ error: r.erro, codigo: r.codigo }, { status: 400 });
          updateData.valor_particular = r.valor;
        }
      }
    }

    // Atualizar agendamento
    const agendamento = await prisma.agendamento.update({
      where: { id },
      data: updateData,
      include: {
        paciente: {
          select: {
            id: true,
            nome: true,
            foto: true,
            cor_agenda: true,
            telefone: true,
          },
        },
        profissional: {
          select: {
            id: true,
            nome: true,
            especialidade: true,
            email: true,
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

    // O atendimento virou receita: congela o valor praticado. Depois do update
    // para enxergar valor_particular/procedimento já atualizados nesta mesma
    // requisição. Null é estado normal — procedimento sem preço cadastrado.
    if (updateData.status === StatusAgendamento.ATENDIDO) {
      const valor = await resolverValorCobrado(id, user.tenant.id);
      await prisma.agendamento.update({
        where: { id },
        data: { valor_cobrado: valor },
      });
    }

    // Propagação para a série. A data de cada ocorrência é própria dela, então
    // não é copiada: o que se propaga é a HORA do dia (deslocando cada
    // agendamento no seu próprio dia) e os demais campos enviados.
    let propagados = 0;
    let preservados = 0;

    if (isEscopoSerie(modo) && modo !== "single" && agendamentoExistente.serieId) {
      const daSerie = await prisma.agendamento.findMany({
        where: {
          serieId: agendamentoExistente.serieId,
          id: { not: id },
          paciente: { tenantId: user.tenant.id }, // 🔒 isolamento de tenant
          ...filtroDataDoEscopo(modo, agendamentoExistente.data_hora),
        },
        select: {
          id: true,
          data_hora: true,
          horario_fim: true,
          status: true,
          hora_chegada: true,
          senha_autorizacao: true,
          numero_guia: true,
          _count: { select: { glosas: true } },
        },
      });

      // Campos que valem para toda a série (a data, não)
      const camposComuns: Prisma.agendamentoUncheckedUpdateInput = {};
      if (body.pacienteId) camposComuns.pacienteId = body.pacienteId;
      if (body.profissionalId) camposComuns.profissionalId = body.profissionalId;
      if (body.sala !== undefined) {
        camposComuns.salaId = body.sala;
        camposComuns.sala = body.sala;
      }
      if (body.procedimento !== undefined) camposComuns.procedimentoId = body.procedimento;
      if (body.status) camposComuns.status = body.status;
      if (body.observacoes !== undefined) camposComuns.observacoes = body.observacoes;
      if ("valor_particular" in updateData)
        camposComuns.valor_particular = updateData.valor_particular;

      // Nova hora do dia, aplicada a cada ocorrência na data dela
      const novoInicio = body.data_hora ? new Date(body.data_hora) : null;
      const novoFim = body.horario_fim ? new Date(body.horario_fim) : null;
      const duracaoMin =
        novoInicio && novoFim
          ? Math.round((novoFim.getTime() - novoInicio.getTime()) / 60000)
          : null;

      for (const ocorrencia of daSerie) {
        // Não reescreve atendimento já realizado, com check-in ou faturado
        if (temHistoricoProtegido(ocorrencia)) {
          preservados++;
          continue;
        }

        const dados: Prisma.agendamentoUncheckedUpdateInput = { ...camposComuns };

        if (novoInicio && duracaoMin !== null) {
          const inicio = new Date(ocorrencia.data_hora);
          inicio.setHours(novoInicio.getHours(), novoInicio.getMinutes(), 0, 0);
          dados.data_hora = inicio;
          dados.horario_fim = new Date(inicio.getTime() + duracaoMin * 60000);
          dados.duracao_minutos = duracaoMin;
        }

        await prisma.agendamento.update({ where: { id: ocorrencia.id }, data: dados });
        propagados++;
      }
    }

    return NextResponse.json({ ...agendamento, propagados, preservados });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/agendamentos/[id]", acao: "PUT" }, error);
    return NextResponse.json(
      { error: classificacao.mensagem ?? "Erro ao atualizar agendamento", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

// DELETE - Deletar agendamento
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get("mode") || "single"; // single | past | future | all

    // Autenticar usuário
    const user = await getAuthenticatedUser(request);

    if (!user || !user.tenant) {
      return NextResponse.json(
        { error: "Usuário não autenticado" },
        { status: 401 }
      );
    }

    // Verificar permissão
    if (!await hasPermission(user, "delete_patients")) {
      return NextResponse.json(
        { error: "Sem permissão para deletar agendamentos" },
        { status: 403 }
      );
    }

    // Verificar se agendamento existe e pertence à clínica
    const agendamento = await prisma.agendamento.findFirst({
      where: {
        id,
        // 🔒 CRÍTICO: Verificar tenant através do paciente
        paciente: {
          tenantId: user.tenant.id,
        },
      },
    });

    if (!agendamento) {
      return NextResponse.json(
        { error: "Agendamento não encontrado ou não pertence a esta clínica" },
        { status: 404 }
      );
    }

    // Sem "Agenda: ver de todos", só exclui na própria agenda (@/lib/agenda-propria)
    const restricao = await agendaRestrita(user, user.tenant.id);
    if (restricao.restrita && agendamento.profissionalId !== restricao.profissionalId) {
      return NextResponse.json({ error: MSG_SO_AGENDA_PROPRIA }, { status: 403 });
    }

    // Escopos de série só fazem sentido pra agendamentos com serieId —
    // sem isso, cai pro comportamento padrão (só este)
    if (isEscopoSerie(mode) && mode !== "single" && agendamento.serieId) {
      const daSerie = await prisma.agendamento.findMany({
        where: {
          serieId: agendamento.serieId,
          paciente: { tenantId: user.tenant.id }, // 🔒 CRÍTICO: isolamento de tenant
          ...filtroDataDoEscopo(mode, agendamento.data_hora),
          // ocorrência da série movida para outro profissional fica fora para
          // quem só mexe na própria agenda
          ...(restricao.restrita ? { profissionalId: restricao.profissionalId ?? "" } : {}),
        },
        select: {
          id: true,
          status: true,
          hora_chegada: true,
          senha_autorizacao: true,
          numero_guia: true,
          _count: { select: { glosas: true } },
        },
      });

      // Atendimento já realizado, com check-in ou com faturamento fica de fora:
      // Glosa tem onDelete Cascade, então apagar em lote levaria junto o
      // histórico financeiro
      const protegidos = daSerie.filter(temHistoricoProtegido);
      const removiveis = daSerie.filter((a) => !temHistoricoProtegido(a));

      const result = await prisma.agendamento.deleteMany({
        where: { id: { in: removiveis.map((a) => a.id) } },
      });

      return NextResponse.json({
        success: true,
        count: result.count,
        preservados: protegidos.length,
      });
    }

    // Deletar apenas este agendamento
    await prisma.agendamento.delete({
      where: { id },
    });

    return NextResponse.json({ success: true, count: 1 });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/agendamentos/[id]", acao: "DELETE" }, error);
    return NextResponse.json(
      { error: classificacao.mensagem ?? "Erro ao deletar agendamento", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
