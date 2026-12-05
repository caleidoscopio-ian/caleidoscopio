import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthenticatedUser, hasPermission, isAdminUser } from '@/lib/auth/server'
import { Prisma } from '@prisma/client'
import { registrarErroApi } from "@/lib/erro-prisma";
import { ErroCodigoSap, lerCodigosSap } from "@/lib/sap/codigos";

/** Prazo de recurso de glosa: inteiro de 1 a 365 dias. Devolve a mensagem de erro ou null. */
function prazoRecursoForaDoIntervalo(v: unknown): string | null {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isInteger(n) && n >= 1 && n <= 365 ? null : 'Prazo de recurso deve ser um número inteiro entre 1 e 365 dias'
}

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)

    if (!user) {
      return NextResponse.json({ success: false, error: 'Usuário não autenticado' }, { status: 401 })
    }

    if (!user.tenant?.id) {
      return NextResponse.json({ success: false, error: 'Usuário não está associado a uma clínica' }, { status: 403 })
    }

    if (!await hasPermission(user, 'view_convenios')) {
      return NextResponse.json({ success: false, error: 'Sem permissão para visualizar convênios' }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const search = searchParams.get('search') || ''
    const status = searchParams.get('status') || ''
    const includeInactive = searchParams.get('includeInactive') === 'true'
    const isAdmin = isAdminUser(user)
    const filialFiltro = !isAdmin ? (user.filialId ?? null) : (searchParams.get('filialId') || null)

    const where: Prisma.ConvenioWhereInput = {
      tenantId: user.tenant.id, // 🔒 CRÍTICO: Filtrar por tenant
      // filialId null = convênio global, visível em todas as filiais
      ...(filialFiltro ? { AND: [{ OR: [{ filialId: filialFiltro }, { filialId: null }] }] } : {}),
    }

    if (!includeInactive) {
      where.ativo = true
    }

    if (status && ['ATIVO', 'INATIVO', 'SUSPENSO', 'EM_NEGOCIACAO'].includes(status)) {
      where.status = status as Prisma.EnumStatusConvenioFilter
    }

    if (search) {
      where.OR = [
        { razao_social: { contains: search, mode: 'insensitive' } },
        { nome_fantasia: { contains: search, mode: 'insensitive' } },
        { cnpj: { contains: search } },
      ]
    }

    const convenios = await prisma.convenio.findMany({
      where,
      include: {
        _count: {
          select: {
            tabelas: { where: { ativo: true } },
            anexos: true,
            historicos: true,
          },
        },
      },
      orderBy: { razao_social: 'asc' },
    })

    return NextResponse.json({
      success: true,
      data: convenios,
      total: convenios.length,
      tenant: { id: user.tenant.id, name: user.tenant.name },
    })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/convenios", acao: "GET" }, error);return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)

    if (!user) {
      return NextResponse.json({ success: false, error: 'Usuário não autenticado' }, { status: 401 })
    }

    if (!user.tenant?.id) {
      return NextResponse.json({ success: false, error: 'Usuário não está associado a uma clínica' }, { status: 403 })
    }

    if (!await hasPermission(user, 'create_convenios')) {
      return NextResponse.json({ success: false, error: 'Sem permissão para criar convênios' }, { status: 403 })
    }

    const body = await request.json()
    const {
      razao_social, nome_fantasia, cnpj, registro_ans, tipo, status,
      telefone, email, site, endereco, contato_nome, contato_telefone, contato_email,
      prazo_pagamento_dias, prazo_recurso_dias, dia_fechamento, dia_entrega_guias, percentual_repasse,
      data_inicio_contrato, data_fim_contrato, data_ultimo_reajuste, observacoes,
    } = body

    if (!razao_social || !cnpj || !tipo) {
      return NextResponse.json({ success: false, error: 'Razão social, CNPJ e tipo são obrigatórios' }, { status: 400 })
    }
    // Códigos SAP (Módulo 30) — opcionais; o de cliente não repete na clínica
    let codigosSap: Partial<Record<'codigo_externo_1' | 'codigo_externo_2', string | null>>
    try {
      codigosSap = lerCodigosSap(body, { codigo_externo_1: 'Código Externo 1', codigo_externo_2: 'Código Externo 2' })
    } catch (e) {
      if (e instanceof ErroCodigoSap) return NextResponse.json({ success: false, error: e.message }, { status: 400 })
      throw e
    }
    if (codigosSap.codigo_externo_1) {
      const emUso = await prisma.convenio.findFirst({
        where: { tenantId: user.tenant.id, codigo_externo_1: codigosSap.codigo_externo_1 },
        select: { razao_social: true, nome_fantasia: true },
      })
      if (emUso) {
        return NextResponse.json(
          { success: false, error: `O Código Externo 1 "${codigosSap.codigo_externo_1}" já está no convênio ${emUso.nome_fantasia || emUso.razao_social}` },
          { status: 409 }
        )
      }
    }
    const prazoRecursoInvalido = prazoRecursoForaDoIntervalo(prazo_recurso_dias)
    if (prazoRecursoInvalido) return NextResponse.json({ success: false, error: prazoRecursoInvalido }, { status: 400 })

    // Validar CNPJ único por tenant
    const cnpjLimpo = cnpj.replace(/\D/g, '')
    const existente = await prisma.convenio.findFirst({
      where: { tenantId: user.tenant.id, cnpj: cnpjLimpo },
    })

    if (existente) {
      return NextResponse.json({ success: false, error: 'Já existe um convênio com este CNPJ' }, { status: 409 })
    }

    const convenio = await prisma.convenio.create({
      data: {
        tenantId: user.tenant.id,
        razao_social,
        nome_fantasia: nome_fantasia || null,
        cnpj: cnpjLimpo,
        registro_ans: registro_ans || null,
        ...codigosSap,
        tipo,
        status: status || 'EM_NEGOCIACAO',
        telefone: telefone || null,
        email: email || null,
        site: site || null,
        endereco: endereco || null,
        contato_nome: contato_nome || null,
        contato_telefone: contato_telefone || null,
        contato_email: contato_email || null,
        prazo_pagamento_dias: prazo_pagamento_dias ?? null,
        // Sem valor: o padrão do banco (30 dias)
        ...(prazo_recurso_dias != null && prazo_recurso_dias !== '' ? { prazo_recurso_dias: Number(prazo_recurso_dias) } : {}),
        dia_fechamento: dia_fechamento ?? null,
        dia_entrega_guias: dia_entrega_guias ?? null,
        percentual_repasse: percentual_repasse ?? null,
        data_inicio_contrato: data_inicio_contrato ? new Date(data_inicio_contrato) : null,
        data_fim_contrato: data_fim_contrato ? new Date(data_fim_contrato) : null,
        data_ultimo_reajuste: data_ultimo_reajuste ? new Date(data_ultimo_reajuste) : null,
        observacoes: observacoes || null,
      },
    })

    // Registrar histórico automático
    await prisma.convenioHistorico.create({
      data: {
        convenioId: convenio.id,
        tenantId: user.tenant.id,
        tipo: 'CRIACAO',
        titulo: 'Convênio criado',
        descricao: `Convênio "${razao_social}" criado no sistema.`,
        usuario_nome: user.name || user.email,
        usuario_id: user.id,
        dados_novos: convenio as unknown as Prisma.InputJsonValue,
      },
    })

    return NextResponse.json({ success: true, data: convenio }, { status: 201 })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/convenios", acao: "POST" }, error);return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)

    if (!user) {
      return NextResponse.json({ success: false, error: 'Usuário não autenticado' }, { status: 401 })
    }

    if (!user.tenant?.id) {
      return NextResponse.json({ success: false, error: 'Usuário não está associado a uma clínica' }, { status: 403 })
    }

    if (!await hasPermission(user, 'edit_convenios')) {
      return NextResponse.json({ success: false, error: 'Sem permissão para editar convênios' }, { status: 403 })
    }

    const body = await request.json()
    const { id, ...dados } = body

    if (!id) {
      return NextResponse.json({ success: false, error: 'ID do convênio é obrigatório' }, { status: 400 })
    }

    // Prazo de recurso: obrigatório no banco (padrão 30) — vazio na edição mantém o atual
    if ('prazo_recurso_dias' in dados) {
      if (dados.prazo_recurso_dias == null || dados.prazo_recurso_dias === '') {
        delete dados.prazo_recurso_dias
      } else {
        const erroPrazo = prazoRecursoForaDoIntervalo(dados.prazo_recurso_dias)
        if (erroPrazo) return NextResponse.json({ success: false, error: erroPrazo }, { status: 400 })
        dados.prazo_recurso_dias = Number(dados.prazo_recurso_dias)
      }
    }

    // Verificar ownership
    const convenioExistente = await prisma.convenio.findFirst({
      where: { id, tenantId: user.tenant.id },
    })

    if (!convenioExistente) {
      return NextResponse.json({ success: false, error: 'Convênio não encontrado' }, { status: 404 })
    }

    // Validar CNPJ único por tenant (se mudou)
    if (dados.cnpj) {
      const cnpjLimpo = dados.cnpj.replace(/\D/g, '')
      const conflito = await prisma.convenio.findFirst({
        where: { tenantId: user.tenant.id, cnpj: cnpjLimpo, NOT: { id } },
      })
      if (conflito) {
        return NextResponse.json({ success: false, error: 'Já existe outro convênio com este CNPJ' }, { status: 409 })
      }
      dados.cnpj = cnpjLimpo
    }

    // Códigos SAP (Módulo 30) — opcionais; o de cliente não repete na clínica
    let codigosSap: Partial<Record<'codigo_externo_1' | 'codigo_externo_2', string | null>>
    try {
      codigosSap = lerCodigosSap(body, { codigo_externo_1: 'Código Externo 1', codigo_externo_2: 'Código Externo 2' })
    } catch (e) {
      if (e instanceof ErroCodigoSap) return NextResponse.json({ success: false, error: e.message }, { status: 400 })
      throw e
    }
    if (codigosSap.codigo_externo_1) {
      const emUso = await prisma.convenio.findFirst({
        where: { tenantId: user.tenant.id, codigo_externo_1: codigosSap.codigo_externo_1, NOT: { id } },
        select: { razao_social: true, nome_fantasia: true },
      })
      if (emUso) {
        return NextResponse.json(
          { success: false, error: `O Código Externo 1 "${codigosSap.codigo_externo_1}" já está no convênio ${emUso.nome_fantasia || emUso.razao_social}` },
          { status: 409 }
        )
      }
    }
    // Substitui o que veio cru no corpo pelo valor normalizado
    delete dados.codigo_externo_1
    delete dados.codigo_externo_2
    Object.assign(dados, codigosSap)

    // Converter datas
    if (dados.data_inicio_contrato) dados.data_inicio_contrato = new Date(dados.data_inicio_contrato)
    if (dados.data_fim_contrato) dados.data_fim_contrato = new Date(dados.data_fim_contrato)
    if (dados.data_ultimo_reajuste) dados.data_ultimo_reajuste = new Date(dados.data_ultimo_reajuste)

    // Limpar campos vazios para null
    const camposOpcionais = ['nome_fantasia', 'registro_ans', 'telefone', 'email', 'site', 'endereco',
      'contato_nome', 'contato_telefone', 'contato_email', 'versao_tiss', 'codigo_operadora',
      'codigo_prestador', 'numero_lote_padrao', 'observacoes']
    for (const campo of camposOpcionais) {
      if (campo in dados && dados[campo] === '') dados[campo] = null
    }

    const convenioAtualizado = await prisma.convenio.update({
      where: { id },
      data: dados,
    })

    // Registrar histórico automático
    await prisma.convenioHistorico.create({
      data: {
        convenioId: id,
        tenantId: user.tenant.id,
        tipo: 'ALTERACAO_DADOS',
        titulo: 'Dados atualizados',
        descricao: `Dados do convênio "${convenioAtualizado.razao_social}" foram atualizados.`,
        usuario_nome: user.name || user.email,
        usuario_id: user.id,
        dados_anteriores: convenioExistente as unknown as Prisma.InputJsonValue,
        dados_novos: convenioAtualizado as unknown as Prisma.InputJsonValue,
      },
    })

    return NextResponse.json({ success: true, data: convenioAtualizado })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/convenios", acao: "PUT" }, error);return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)

    if (!user) {
      return NextResponse.json({ success: false, error: 'Usuário não autenticado' }, { status: 401 })
    }

    if (!user.tenant?.id) {
      return NextResponse.json({ success: false, error: 'Usuário não está associado a uma clínica' }, { status: 403 })
    }

    if (!await hasPermission(user, 'delete_convenios')) {
      return NextResponse.json({ success: false, error: 'Sem permissão para excluir convênios' }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')

    if (!id) {
      return NextResponse.json({ success: false, error: 'ID do convênio é obrigatório' }, { status: 400 })
    }

    // Verificar ownership
    const convenio = await prisma.convenio.findFirst({
      where: { id, tenantId: user.tenant.id },
    })

    if (!convenio) {
      return NextResponse.json({ success: false, error: 'Convênio não encontrado' }, { status: 404 })
    }

    // Soft delete
    await prisma.convenio.update({
      where: { id },
      data: { ativo: false },
    })

    // Registrar histórico automático
    await prisma.convenioHistorico.create({
      data: {
        convenioId: id,
        tenantId: user.tenant.id,
        tipo: 'SUSPENSAO',
        titulo: 'Convênio desativado',
        descricao: `Convênio "${convenio.razao_social}" foi desativado no sistema.`,
        usuario_nome: user.name || user.email,
        usuario_id: user.id,
      },
    })

    return NextResponse.json({ success: true, message: 'Convênio desativado com sucesso' })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/convenios", acao: "DELETE" }, error);return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
