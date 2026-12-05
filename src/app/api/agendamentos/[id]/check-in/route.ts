import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthenticatedUser, hasPermission } from '@/lib/auth/server'
import { StatusAgendamento } from '@/types/agendamento'
import type { CheckInAction } from '@/types/check-in'
import { registrarErroApi } from "@/lib/erro-prisma";
import { resolverValorCobrado } from '@/lib/carimbo-agendamento'

// Transições de status permitidas por ação
const TRANSICOES: Record<CheckInAction, StatusAgendamento[]> = {
  confirmar:  [StatusAgendamento.AGENDADO],
  checkin:    [StatusAgendamento.AGENDADO, StatusAgendamento.CONFIRMADO],
  iniciar:    [StatusAgendamento.CONFIRMADO],
  finalizar:  [StatusAgendamento.EM_ATENDIMENTO],
  'no-show':  [StatusAgendamento.AGENDADO, StatusAgendamento.CONFIRMADO],
  reabrir:    [StatusAgendamento.FALTOU, StatusAgendamento.CANCELADO, StatusAgendamento.ATENDIDO],
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params
    const user = await getAuthenticatedUser(request)
    if (!user) return NextResponse.json({ success: false, error: 'Usuário não autenticado' }, { status: 401 })
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: 'Usuário sem clínica associada' }, { status: 403 })
    if (!await hasPermission(user, 'edit_schedule')) return NextResponse.json({ success: false, error: 'Sem permissão' }, { status: 403 })

    const body = await request.json()
    const { action, motivo, senha_autorizacao, numero_guia, senha_nao_aplica } = body as {
      action: CheckInAction; motivo?: string; senha_autorizacao?: string; numero_guia?: string
      senha_nao_aplica?: boolean
    }

    const acoes: CheckInAction[] = ['confirmar', 'checkin', 'iniciar', 'finalizar', 'no-show', 'reabrir']
    if (!action || !acoes.includes(action)) {
      return NextResponse.json({ success: false, error: 'Ação inválida' }, { status: 400 })
    }

    // Buscar agendamento verificando tenant (inclui convênio do paciente)
    const agendamento = await prisma.agendamento.findFirst({
      where: { id, paciente: { tenantId: user.tenant.id } },
      include: { paciente: { select: { convenioId: true } } },
    })

    if (!agendamento) {
      return NextResponse.json({ success: false, error: 'Agendamento não encontrado' }, { status: 404 })
    }

    // Regra de negócio: o check-in não fecha sem a senha de autorização — para
    // QUALQUER paciente —, a menos que a recepção marque explicitamente "senha
    // não se aplica" (particular, ou atendimento sem autorização). A senha é a
    // chave primária da conciliação de glosas; em branco, a guia não casa.
    if (action === 'checkin' && !senha_autorizacao?.trim() && senha_nao_aplica !== true) {
      return NextResponse.json(
        { success: false, error: 'Informe a senha de autorização ou marque "Senha não se aplica"' },
        { status: 400 }
      )
    }

    // Atendimento só começa com o paciente presente: "Confirmar" (presença
    // confirmada por telefone) não libera — só o check-in, que registra a chegada
    if (action === 'iniciar' && !agendamento.hora_chegada) {
      return NextResponse.json(
        { success: false, error: 'Faça o check-in do paciente antes de iniciar o atendimento' },
        { status: 422 }
      )
    }

    // Validar transição permitida
    const statusPermitidos = TRANSICOES[action]
    if (!statusPermitidos.includes(agendamento.status as StatusAgendamento)) {
      return NextResponse.json(
        { success: false, error: `Ação "${action}" não permitida para status "${agendamento.status}"` },
        { status: 422 }
      )
    }

    const now = new Date()

    // Montar dados do update por ação
    type AgendamentoUpdate = {
      status?: StatusAgendamento
      confirmado_em?: Date | null
      confirmado_por?: string | null
      hora_chegada?: Date | null
      checkin_por?: string | null
      hora_inicio_real?: Date | null
      hora_fim_real?: Date | null
      motivo_falta?: string | null
      senha_autorizacao?: string | null
      numero_guia?: string | null
      senha_nao_aplica?: boolean
      valor_cobrado?: number | null
    }

    let updateData: AgendamentoUpdate = {}

    switch (action) {
      case 'confirmar':
        updateData = { status: StatusAgendamento.CONFIRMADO, confirmado_em: now, confirmado_por: user.id }
        break
      case 'checkin':
        updateData = {
          status: StatusAgendamento.CONFIRMADO,
          hora_chegada: now,
          checkin_por: user.id,
          // Persistir identificadores de faturamento informados no check-in.
          // "Não se aplica" fica gravado para distinguir "particular / sem
          // autorização" de "esqueceram de preencher". Com senha, desmarca.
          ...(senha_autorizacao?.trim() ? { senha_autorizacao: senha_autorizacao.trim() } : {}),
          senha_nao_aplica: !senha_autorizacao?.trim() && senha_nao_aplica === true,
          ...(numero_guia?.trim() ? { numero_guia: numero_guia.trim() } : {}),
          // Confirmar automaticamente se ainda AGENDADO
          ...(agendamento.status === StatusAgendamento.AGENDADO ? { confirmado_em: now, confirmado_por: user.id } : {}),
        }
        break
      case 'iniciar':
        updateData = { status: StatusAgendamento.EM_ATENDIMENTO, hora_inicio_real: now }
        break
      case 'finalizar':
        // O atendimento vira receita aqui: congela o valor praticado, para que
        // renegociação futura da tabela do convênio não altere o passado.
        updateData = {
          status: StatusAgendamento.ATENDIDO,
          hora_fim_real: now,
          valor_cobrado: await resolverValorCobrado(id, user.tenant.id),
        }
        break
      case 'no-show':
        updateData = { status: StatusAgendamento.FALTOU, motivo_falta: motivo || null }
        break
      case 'reabrir':
        updateData = { status: StatusAgendamento.CONFIRMADO, motivo_falta: null }
        break
    }

    const atualizado = await prisma.agendamento.update({
      where: { id },
      data: updateData,
      include: {
        paciente: { select: { id: true, nome: true, foto: true, cor_agenda: true, telefone: true } },
        profissional: { select: { id: true, nome: true, especialidade: true, email: true } },
        salaRelacao: { select: { id: true, nome: true, cor: true } },
        procedimento: { select: { id: true, nome: true, codigo: true, cor: true } },
      },
    })

    return NextResponse.json({ success: true, data: atualizado })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/agendamentos/[id]/check-in", acao: "PATCH" }, error);return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
