import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthenticatedUser, hasPermission, isAdminUser } from '@/lib/auth/server'
import { Prisma } from '@prisma/client'
import { registrarErroApi } from "@/lib/erro-prisma";
import { ErroCodigoSap, lerCodigoSap } from "@/lib/sap/codigos";

/**
 * Código SAP do item (Módulo 30) — opcional. PODE repetir entre procedimentos:
 * vários procedimentos podem faturar pelo mesmo item genérico no SAP.
 */
function lerCodigoExterno(body: Record<string, unknown>): { valor: string | null | undefined } | { erro: string } {
  try {
    return { valor: lerCodigoSap(body.codigo_externo, 'Código SAP (item)') }
  } catch (e) {
    if (e instanceof ErroCodigoSap) return { erro: e.message }
    throw e
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return NextResponse.json({ success: false, error: 'Usuário não autenticado' }, { status: 401 })
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: 'Usuário sem clínica associada' }, { status: 403 })
    if (!await hasPermission(user, 'view_procedimentos')) return NextResponse.json({ success: false, error: 'Sem permissão' }, { status: 403 })

    const { searchParams } = new URL(request.url)
    const search = searchParams.get('search') || ''
    const especialidade = searchParams.get('especialidade') || ''
    const includeInativos = searchParams.get('includeInativos') === 'true'
    const isAdmin = isAdminUser(user)
    const filialFiltro = !isAdmin ? (user.filialId ?? null) : (searchParams.get('filialId') || null)

    const where: Prisma.ProcedimentoWhereInput = {
      tenantId: user.tenant.id,
      // filialId null = procedimento global, visível em todas as filiais
      ...(filialFiltro ? { AND: [{ OR: [{ filialId: filialFiltro }, { filialId: null }] }] } : {}),
    }

    if (!includeInativos) where.ativo = true
    if (especialidade) where.especialidade = especialidade
    if (search) {
      where.OR = [
        { nome: { contains: search, mode: 'insensitive' } },
        { codigo: { contains: search, mode: 'insensitive' } },
      ]
    }

    const procedimentos = await prisma.procedimento.findMany({
      where,
      include: {
        _count: {
          select: {
            agendamentos: true,
            tabelasConvenio: true,
            regrasRepasse: true,
            pacoteProcedimentos: true,
          },
        },
      },
      orderBy: [{ especialidade: 'asc' }, { nome: 'asc' }],
    })

    return NextResponse.json({ success: true, data: procedimentos, total: procedimentos.length })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/procedimentos", acao: "GET" }, error);return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return NextResponse.json({ success: false, error: 'Usuário não autenticado' }, { status: 401 })
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: 'Usuário sem clínica associada' }, { status: 403 })
    if (!await hasPermission(user, 'create_procedimentos')) return NextResponse.json({ success: false, error: 'Sem permissão' }, { status: 403 })

    const body = await request.json()
    const { nome, codigo, descricao, valor, valor_particular, duracao_padrao, tempo_minimo, tempo_maximo, especialidade, requer_autorizacao, observacoes, cor, icone } = body

    if (!nome) return NextResponse.json({ success: false, error: 'Nome é obrigatório' }, { status: 400 })

    const duracaoSessao = Number(duracao_padrao)
    if (!Number.isInteger(duracaoSessao) || duracaoSessao < 1 || duracaoSessao > 600) {
      return NextResponse.json(
        { success: false, error: 'Duração da sessão (minutos) é obrigatória e deve ser um inteiro entre 1 e 600' },
        { status: 400 }
      )
    }

    if (codigo) {
      const dup = await prisma.procedimento.findFirst({
        where: { tenantId: user.tenant.id, codigo, ativo: true },
      })
      if (dup) return NextResponse.json({ success: false, error: 'Já existe um procedimento com este código' }, { status: 409 })
    }

    const codigoExterno = lerCodigoExterno(body)
    if ('erro' in codigoExterno) return NextResponse.json({ success: false, error: codigoExterno.erro }, { status: 400 })

    const procedimento = await prisma.procedimento.create({
      data: {
        tenantId: user.tenant.id,
        nome,
        codigo: codigo || null,
        codigo_externo: codigoExterno.valor ?? null,
        descricao: descricao || null,
        valor: valor != null ? new Prisma.Decimal(valor) : null,
        valor_particular: valor_particular != null ? new Prisma.Decimal(valor_particular) : null,
        duracao_padrao: duracaoSessao,
        tempo_minimo: tempo_minimo || null,
        tempo_maximo: tempo_maximo || null,
        especialidade: especialidade || null,
        requer_autorizacao: requer_autorizacao ?? false,
        observacoes: observacoes || null,
        cor: cor || null,
        icone: icone || null,
      },
    })

    return NextResponse.json({ success: true, data: procedimento }, { status: 201 })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/procedimentos", acao: "POST" }, error);return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return NextResponse.json({ success: false, error: 'Usuário não autenticado' }, { status: 401 })
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: 'Usuário sem clínica associada' }, { status: 403 })
    if (!await hasPermission(user, 'edit_procedimentos')) return NextResponse.json({ success: false, error: 'Sem permissão' }, { status: 403 })

    const body = await request.json()
    const { id, nome, codigo, descricao, valor, valor_particular, duracao_padrao, tempo_minimo, tempo_maximo, especialidade, requer_autorizacao, observacoes, cor, icone } = body

    if (!id || !nome) return NextResponse.json({ success: false, error: 'ID e nome são obrigatórios' }, { status: 400 })

    const duracaoSessao = Number(duracao_padrao)
    if (!Number.isInteger(duracaoSessao) || duracaoSessao < 1 || duracaoSessao > 600) {
      return NextResponse.json(
        { success: false, error: 'Duração da sessão (minutos) é obrigatória e deve ser um inteiro entre 1 e 600' },
        { status: 400 }
      )
    }

    const existing = await prisma.procedimento.findFirst({
      where: { id, tenantId: user.tenant.id },
    })
    if (!existing) return NextResponse.json({ success: false, error: 'Procedimento não encontrado' }, { status: 404 })

    if (codigo && codigo !== existing.codigo) {
      const dup = await prisma.procedimento.findFirst({
        where: { tenantId: user.tenant.id, codigo, ativo: true, id: { not: id } },
      })
      if (dup) return NextResponse.json({ success: false, error: 'Já existe outro procedimento com este código' }, { status: 409 })
    }

    const codigoExterno = lerCodigoExterno(body)
    if ('erro' in codigoExterno) return NextResponse.json({ success: false, error: codigoExterno.erro }, { status: 400 })

    const updated = await prisma.procedimento.update({
      where: { id },
      data: {
        nome,
        codigo: codigo || null,
        ...(codigoExterno.valor !== undefined ? { codigo_externo: codigoExterno.valor } : {}),
        descricao: descricao || null,
        valor: valor != null ? new Prisma.Decimal(valor) : null,
        valor_particular: valor_particular != null ? new Prisma.Decimal(valor_particular) : null,
        duracao_padrao: duracaoSessao,
        tempo_minimo: tempo_minimo || null,
        tempo_maximo: tempo_maximo || null,
        especialidade: especialidade || null,
        requer_autorizacao: requer_autorizacao ?? false,
        observacoes: observacoes || null,
        cor: cor || null,
        icone: icone || null,
      },
    })

    return NextResponse.json({ success: true, data: updated })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/procedimentos", acao: "PUT" }, error);return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return NextResponse.json({ success: false, error: 'Usuário não autenticado' }, { status: 401 })
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: 'Usuário sem clínica associada' }, { status: 403 })
    if (!await hasPermission(user, 'delete_procedimentos')) return NextResponse.json({ success: false, error: 'Sem permissão' }, { status: 403 })

    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    if (!id) return NextResponse.json({ success: false, error: 'ID é obrigatório' }, { status: 400 })

    const existing = await prisma.procedimento.findFirst({
      where: { id, tenantId: user.tenant.id },
    })
    if (!existing) return NextResponse.json({ success: false, error: 'Procedimento não encontrado' }, { status: 404 })

    await prisma.procedimento.update({ where: { id }, data: { ativo: false } })

    return NextResponse.json({ success: true, message: 'Procedimento desativado' })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/procedimentos", acao: "DELETE" }, error);return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
