import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthenticatedUser, hasPermission } from '@/lib/auth/server'
import { Prisma } from '@prisma/client'
import { registrarErroApi } from "@/lib/erro-prisma";

/**
 * Filial da regra vinda do corpo: `undefined` = não mexer, vazio/null = todas
 * as filiais. Precisa ser da clínica — gravar filial de outro tenant criaria
 * vínculo cross-tenant (ver multi-tenant.md).
 */
async function filialDaRegra(
  bruto: unknown,
  tenantId: string
): Promise<{ ok: true; valor: string | null | undefined } | { ok: false }> {
  if (bruto === undefined) return { ok: true, valor: undefined }
  if (bruto === null || bruto === '') return { ok: true, valor: null }
  if (typeof bruto !== 'string' || bruto.length > 64) return { ok: false }
  const filial = await prisma.filial.findFirst({ where: { id: bruto, tenantId }, select: { id: true } })
  return filial ? { ok: true, valor: filial.id } : { ok: false }
}

const FILIAL_INVALIDA = 'Filial inválida para esta clínica'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser(request)

    if (!user) return NextResponse.json({ success: false, error: 'Usuário não autenticado' }, { status: 401 })
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: 'Usuário sem clínica associada' }, { status: 403 })
    if (!await hasPermission(user, 'view_professionals')) return NextResponse.json({ success: false, error: 'Sem permissão' }, { status: 403 })

    const { id: profissionalId } = await params

    // Verificar que o profissional pertence ao tenant
    const profissional = await prisma.profissional.findFirst({
      where: { id: profissionalId, tenantId: user.tenant.id },
    })
    if (!profissional) return NextResponse.json({ success: false, error: 'Profissional não encontrado' }, { status: 404 })

    const { searchParams } = new URL(request.url)
    const includeInativos = searchParams.get('includeInativos') === 'true'

    const where: Prisma.RegraRepasseWhereInput = {
      profissionalId,
      tenantId: user.tenant.id, // 🔒 CRÍTICO
    }

    if (!includeInativos) {
      where.ativo = true
    }

    const regras = await prisma.regraRepasse.findMany({
      where,
      include: {
        convenio: { select: { id: true, razao_social: true, nome_fantasia: true } },
        procedimento: { select: { id: true, nome: true, codigo: true } },
        filial: { select: { id: true, nome: true } },
      },
      orderBy: [{ prioridade: 'desc' }, { vigencia_inicio: 'desc' }],
    })

    return NextResponse.json({ success: true, data: regras, total: regras.length })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/terapeutas/[id]/regras-repasse", acao: "GET" }, error);return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser(request)

    if (!user) return NextResponse.json({ success: false, error: 'Usuário não autenticado' }, { status: 401 })
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: 'Usuário sem clínica associada' }, { status: 403 })
    if (!await hasPermission(user, 'edit_professionals')) return NextResponse.json({ success: false, error: 'Sem permissão' }, { status: 403 })

    const { id: profissionalId } = await params

    const profissional = await prisma.profissional.findFirst({
      where: { id: profissionalId, tenantId: user.tenant.id },
    })
    if (!profissional) return NextResponse.json({ success: false, error: 'Profissional não encontrado' }, { status: 404 })

    const body = await request.json()
    const { tipo, valor, descricao, convenioId, procedimentoId, vigencia_inicio, vigencia_fim, prioridade } = body
    const filial = await filialDaRegra(body.filialId, user.tenant.id)
    if (!filial.ok) return NextResponse.json({ success: false, error: FILIAL_INVALIDA }, { status: 400 })
    const filialId = filial.valor ?? null

    if (!tipo || valor === undefined || valor === null) {
      return NextResponse.json({ success: false, error: 'Tipo e valor são obrigatórios' }, { status: 400 })
    }

    if (!['PERCENTUAL', 'VALOR_FIXO', 'VALOR_HORA'].includes(tipo)) {
      return NextResponse.json({ success: false, error: 'Tipo de repasse inválido' }, { status: 400 })
    }

    if (tipo === 'PERCENTUAL' && Number(valor) > 100) {
      return NextResponse.json({ success: false, error: 'Percentual não pode exceder 100%' }, { status: 400 })
    }

    const inicio = vigencia_inicio ? new Date(vigencia_inicio) : new Date()
    const fim = vigencia_fim ? new Date(vigencia_fim) : null

    // Verificar conflito: mesmos critérios + vigência sobreposta
    const conflito = await prisma.regraRepasse.findFirst({
      where: {
        profissionalId,
        tenantId: user.tenant.id,
        ativo: true,
        convenioId: convenioId || null,
        procedimentoId: procedimentoId || null,
        filialId,
        AND: [
          { vigencia_inicio: { lte: fim || new Date('2099-12-31') } },
          {
            OR: [
              { vigencia_fim: null },
              { vigencia_fim: { gte: inicio } },
            ],
          },
        ],
      },
    })

    if (conflito) {
      return NextResponse.json({
        success: false,
        error: 'Já existe uma regra de repasse ativa com os mesmos critérios e vigência sobreposta',
      }, { status: 409 })
    }

    const regra = await prisma.regraRepasse.create({
      data: {
        tenantId: user.tenant.id,
        profissionalId,
        tipo,
        valor: new Prisma.Decimal(valor),
        descricao: descricao || null,
        convenioId: convenioId || null,
        procedimentoId: procedimentoId || null,
        filialId,
        vigencia_inicio: inicio,
        vigencia_fim: fim,
        prioridade: prioridade ?? 0,
        ativo: true,
      },
      include: {
        convenio: { select: { id: true, razao_social: true, nome_fantasia: true } },
        procedimento: { select: { id: true, nome: true, codigo: true } },
        filial: { select: { id: true, nome: true } },
      },
    })

    // Registrar histórico
    await prisma.regraRepasseHistorico.create({
      data: {
        regraRepasseId: regra.id,
        tenantId: user.tenant.id,
        tipo_alteracao: 'CRIACAO',
        descricao: `Regra criada: ${tipo} de ${valor}${tipo === 'PERCENTUAL' ? '%' : ' R$'}`,
        dados_anteriores: Prisma.JsonNull,
        dados_novos: { tipo, valor, convenioId, procedimentoId, filialId, vigencia_inicio: inicio, vigencia_fim: fim, prioridade } as Prisma.InputJsonValue,
        usuario_nome: user.name || user.email,
        usuario_id: user.id,
      },
    })

    return NextResponse.json({ success: true, data: regra }, { status: 201 })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/terapeutas/[id]/regras-repasse", acao: "POST" }, error);return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser(request)

    if (!user) return NextResponse.json({ success: false, error: 'Usuário não autenticado' }, { status: 401 })
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: 'Usuário sem clínica associada' }, { status: 403 })
    if (!await hasPermission(user, 'edit_professionals')) return NextResponse.json({ success: false, error: 'Sem permissão' }, { status: 403 })

    const { id: profissionalId } = await params
    const body = await request.json()
    const { regraId, tipo, valor, descricao, convenioId, procedimentoId, vigencia_inicio, vigencia_fim, prioridade } = body

    if (!regraId) return NextResponse.json({ success: false, error: 'ID da regra é obrigatório' }, { status: 400 })

    const regra = await prisma.regraRepasse.findFirst({
      where: { id: regraId, profissionalId, tenantId: user.tenant.id },
    })
    if (!regra) return NextResponse.json({ success: false, error: 'Regra não encontrada' }, { status: 404 })

    const filial = await filialDaRegra(body.filialId, user.tenant.id)
    if (!filial.ok) return NextResponse.json({ success: false, error: FILIAL_INVALIDA }, { status: 400 })
    const filialId = filial.valor === undefined ? regra.filialId : filial.valor

    if (tipo === 'PERCENTUAL' && Number(valor) > 100) {
      return NextResponse.json({ success: false, error: 'Percentual não pode exceder 100%' }, { status: 400 })
    }

    const inicio = vigencia_inicio ? new Date(vigencia_inicio) : regra.vigencia_inicio
    const fim = vigencia_fim ? new Date(vigencia_fim) : (vigencia_fim === null ? null : regra.vigencia_fim)

    // Mesma conferência do POST: editar não pode criar duas regras com os
    // mesmos critérios (agora com a filial) e vigência sobreposta
    const conflito = await prisma.regraRepasse.findFirst({
      where: {
        id: { not: regraId },
        profissionalId,
        tenantId: user.tenant.id,
        ativo: true,
        convenioId: convenioId !== undefined ? (convenioId || null) : regra.convenioId,
        procedimentoId: procedimentoId !== undefined ? (procedimentoId || null) : regra.procedimentoId,
        filialId,
        AND: [
          { vigencia_inicio: { lte: fim || new Date('2099-12-31') } },
          { OR: [{ vigencia_fim: null }, { vigencia_fim: { gte: inicio } }] },
        ],
      },
      select: { id: true },
    })
    if (conflito) {
      return NextResponse.json({
        success: false,
        error: 'Já existe uma regra de repasse ativa com os mesmos critérios e vigência sobreposta',
      }, { status: 409 })
    }

    const dadosAnteriores = {
      tipo: regra.tipo,
      valor: regra.valor,
      descricao: regra.descricao,
      convenioId: regra.convenioId,
      procedimentoId: regra.procedimentoId,
      filialId: regra.filialId,
      vigencia_inicio: regra.vigencia_inicio,
      vigencia_fim: regra.vigencia_fim,
      prioridade: regra.prioridade,
    }

    const atualizada = await prisma.regraRepasse.update({
      where: { id: regraId },
      data: {
        tipo: tipo ?? regra.tipo,
        valor: valor !== undefined ? new Prisma.Decimal(valor) : regra.valor,
        descricao: descricao !== undefined ? descricao : regra.descricao,
        convenioId: convenioId !== undefined ? (convenioId || null) : regra.convenioId,
        procedimentoId: procedimentoId !== undefined ? (procedimentoId || null) : regra.procedimentoId,
        filialId,
        vigencia_inicio: inicio,
        vigencia_fim: fim,
        prioridade: prioridade ?? regra.prioridade,
      },
      include: {
        convenio: { select: { id: true, razao_social: true, nome_fantasia: true } },
        procedimento: { select: { id: true, nome: true, codigo: true } },
        filial: { select: { id: true, nome: true } },
      },
    })

    await prisma.regraRepasseHistorico.create({
      data: {
        regraRepasseId: regraId,
        tenantId: user.tenant.id,
        tipo_alteracao: 'ALTERACAO',
        descricao: 'Regra de repasse atualizada',
        dados_anteriores: dadosAnteriores as Prisma.InputJsonValue,
        dados_novos: { tipo, valor, descricao, convenioId, procedimentoId, filialId, vigencia_inicio: inicio, vigencia_fim: fim, prioridade } as Prisma.InputJsonValue,
        usuario_nome: user.name || user.email,
        usuario_id: user.id,
      },
    })

    return NextResponse.json({ success: true, data: atualizada })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/terapeutas/[id]/regras-repasse", acao: "PUT" }, error);return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser(request)

    if (!user) return NextResponse.json({ success: false, error: 'Usuário não autenticado' }, { status: 401 })
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: 'Usuário sem clínica associada' }, { status: 403 })
    if (!await hasPermission(user, 'edit_professionals')) return NextResponse.json({ success: false, error: 'Sem permissão' }, { status: 403 })

    const { id: profissionalId } = await params
    const { searchParams } = new URL(request.url)
    const regraId = searchParams.get('regraId')

    if (!regraId) return NextResponse.json({ success: false, error: 'ID da regra é obrigatório' }, { status: 400 })

    const regra = await prisma.regraRepasse.findFirst({
      where: { id: regraId, profissionalId, tenantId: user.tenant.id },
    })
    if (!regra) return NextResponse.json({ success: false, error: 'Regra não encontrada' }, { status: 404 })

    await prisma.regraRepasse.update({ where: { id: regraId }, data: { ativo: false } })

    await prisma.regraRepasseHistorico.create({
      data: {
        regraRepasseId: regraId,
        tenantId: user.tenant.id,
        tipo_alteracao: 'DESATIVACAO',
        descricao: 'Regra de repasse desativada',
        dados_anteriores: { ativo: true } as Prisma.InputJsonValue,
        dados_novos: { ativo: false } as Prisma.InputJsonValue,
        usuario_nome: user.name || user.email,
        usuario_id: user.id,
      },
    })

    return NextResponse.json({ success: true, message: 'Regra de repasse desativada' })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/terapeutas/[id]/regras-repasse", acao: "DELETE" }, error);return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
