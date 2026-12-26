import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { isValidCNPJ } from "@/lib/masks";
import { registrarErroApi } from "@/lib/erro-prisma";
import { ErroCodigoSap, lerBplSap, lerCodigosSap } from "@/lib/sap/codigos";
import {
  ErroContaBancaria,
  INCLUDE_CONTAS,
  lerContasBancarias,
  sincronizarContas,
  type ContaLida,
} from "@/lib/filial-contas";
import { garantirMatriz } from "@/lib/filial-matriz";

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user)
      return NextResponse.json(
        { success: false, error: "Usuário não autenticado" },
        { status: 401 },
      );
    if (!user.tenant?.id)
      return NextResponse.json(
        { success: false, error: "Usuário sem clínica associada" },
        { status: 403 },
      );
    if (!(await hasPermission(user, "view_filiais")))
      return NextResponse.json(
        { success: false, error: "Sem permissão" },
        { status: 403 },
      );

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search") || "";
    const apenasAtivas = searchParams.get("ativas") === "true";

    await garantirMatriz(user.tenant.id);

    const filiais = await prisma.filial.findMany({
      where: {
        tenantId: user.tenant.id,
        ...(apenasAtivas ? { ativo: true } : {}),
        ...(search ? { nome: { contains: search, mode: "insensitive" } } : {}),
      },
      include: {
        contasBancarias: INCLUDE_CONTAS,
        _count: {
          select: {
            salas: true,
            pacientes: true,
            profissionais: true,
            convenios: true,
            procedimentos: true,
          },
        },
      },
      orderBy: [{ matriz: "desc" }, { nome: "asc" }],
    });

    return NextResponse.json({
      success: true,
      data: filiais,
      total: filiais.length,
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/filiais", acao: "GET" },
      error,
    );
    return NextResponse.json(
      {
        success: false,
        error: classificacao.mensagem ?? "Erro interno do servidor",
        details: classificacao.detalhe,
        ref,
      },
      {
        status:
          classificacao.mensagem && classificacao.categoria !== "conexao"
            ? 400
            : 500,
      },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user)
      return NextResponse.json(
        { success: false, error: "Usuário não autenticado" },
        { status: 401 },
      );
    if (!user.tenant?.id)
      return NextResponse.json(
        { success: false, error: "Usuário sem clínica associada" },
        { status: 403 },
      );
    if (!(await hasPermission(user, "create_filiais")))
      return NextResponse.json(
        { success: false, error: "Sem permissão" },
        { status: 403 },
      );

    const body = await request.json();
    const {
      nome,
      razao_social,
      cnpj,
      cnes,
      tipo_estabelecimento,
      cidade,
      endereco,
      cep,
      logradouro,
      numero,
      complemento,
      bairro,
      estado,
      telefone,
      email,
      cor,
    } = body;

    if (!nome?.trim()) {
      return NextResponse.json(
        { success: false, error: "Nome é obrigatório" },
        { status: 400 },
      );
    }

    if (cnpj && !isValidCNPJ(cnpj)) {
      return NextResponse.json(
        { success: false, error: "CNPJ inválido" },
        { status: 400 },
      );
    }

    // Verificar nome único por tenant
    const existente = await prisma.filial.findFirst({
      where: {
        tenantId: user.tenant.id,
        nome: { equals: nome.trim(), mode: "insensitive" },
      },
    });
    if (existente) {
      return NextResponse.json(
        { success: false, error: "Já existe uma filial com este nome" },
        { status: 409 },
      );
    }

    // Verificar CNPJ único por tenant (quando informado)
    if (cnpj) {
      const cnpjNumeros = cnpj.replace(/\D/g, "");
      const cnpjExistente = await prisma.filial.findFirst({
        where: { tenantId: user.tenant.id, cnpj: cnpjNumeros },
      });
      if (cnpjExistente) {
        return NextResponse.json(
          { success: false, error: "Já existe uma filial com este CNPJ" },
          { status: 409 },
        );
      }
    }

    // Integração SAP (Módulo 30) — opcionais. PODEM repetir entre filiais:
    // duas unidades podem faturar pela mesma filial do SAP (pergunta 3).
    let camposSap: Record<string, string | number | null>;
    // Contas bancárias (várias por filial) — @/lib/filial-contas
    let contas: ContaLida[] | undefined;
    try {
      const bpl = lerBplSap(body.sap_bpl_id);
      camposSap = {
        ...lerCodigosSap(body, {
          sap_centro_custo: "Centro de custo SAP",
          sap_centro_custo_2: "Centro de custo SAP 2",
          sap_projeto: "Projeto SAP",
        }),
        ...(bpl !== undefined ? { sap_bpl_id: bpl } : {}),
      };
      contas = lerContasBancarias(body.contas);
    } catch (e) {
      if (e instanceof ErroCodigoSap || e instanceof ErroContaBancaria)
        return NextResponse.json(
          { success: false, error: e.message },
          { status: 400 },
        );
      throw e;
    }

    const filial = await prisma.filial.create({
      data: {
        tenantId: user.tenant.id,
        ...camposSap,
        nome: nome.trim(),
        razao_social: razao_social?.trim() || null,
        cnpj: cnpj ? cnpj.replace(/\D/g, "") : null,
        cnes: cnes?.trim() || null,
        tipo_estabelecimento: tipo_estabelecimento?.trim() || null,
        cidade: cidade?.trim() || null,
        endereco: endereco?.trim() || null,
        cep: cep ? cep.replace(/\D/g, "") : null,
        logradouro: logradouro?.trim() || null,
        numero: numero?.trim() || null,
        complemento: complemento?.trim() || null,
        bairro: bairro?.trim() || null,
        estado: estado || null,
        telefone: telefone?.trim() || null,
        email: email?.trim() || null,
        cor: cor || null,
        ativo: true,
        ...(contas && contas.length > 0
          ? {
              contasBancarias: {
                create: contas.map((c) => ({
                  tenantId: user.tenant!.id,
                  banco: c.banco,
                  agencia: c.agencia,
                  conta: c.conta,
                  nome_conta: c.nome_conta,
                })),
              },
            }
          : {}),
      },
      include: {
        contasBancarias: INCLUDE_CONTAS,
        _count: {
          select: {
            salas: true,
            pacientes: true,
            profissionais: true,
            convenios: true,
            procedimentos: true,
          },
        },
      },
    });

    return NextResponse.json({ success: true, data: filial }, { status: 201 });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/filiais", acao: "POST" },
      error,
    );
    return NextResponse.json(
      {
        success: false,
        error: classificacao.mensagem ?? "Erro interno do servidor",
        details: classificacao.detalhe,
        ref,
      },
      {
        status:
          classificacao.mensagem && classificacao.categoria !== "conexao"
            ? 400
            : 500,
      },
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user)
      return NextResponse.json(
        { success: false, error: "Usuário não autenticado" },
        { status: 401 },
      );
    if (!user.tenant?.id)
      return NextResponse.json(
        { success: false, error: "Usuário sem clínica associada" },
        { status: 403 },
      );
    if (!(await hasPermission(user, "edit_filiais")))
      return NextResponse.json(
        { success: false, error: "Sem permissão" },
        { status: 403 },
      );

    const body = await request.json();
    const {
      id,
      nome,
      razao_social,
      cnpj,
      cnes,
      tipo_estabelecimento,
      cidade,
      endereco,
      cep,
      logradouro,
      numero,
      complemento,
      bairro,
      estado,
      telefone,
      email,
      cor,
      ativo,
    } = body;

    if (!id)
      return NextResponse.json(
        { success: false, error: "ID é obrigatório" },
        { status: 400 },
      );
    if (!nome?.trim())
      return NextResponse.json(
        { success: false, error: "Nome é obrigatório" },
        { status: 400 },
      );

    if (cnpj && !isValidCNPJ(cnpj)) {
      return NextResponse.json(
        { success: false, error: "CNPJ inválido" },
        { status: 400 },
      );
    }

    const existente = await prisma.filial.findFirst({
      where: { id, tenantId: user.tenant.id },
    });
    if (!existente)
      return NextResponse.json(
        { success: false, error: "Filial não encontrada" },
        { status: 404 },
      );
    if (existente.matriz && ativo === false) {
      return NextResponse.json(
        {
          success: false,
          error:
            "A matriz não pode ser desativada. Defina outra filial como matriz antes.",
        },
        { status: 400 },
      );
    }

    // Verificar nome único (excluindo a própria filial)
    const conflito = await prisma.filial.findFirst({
      where: {
        tenantId: user.tenant.id,
        nome: { equals: nome.trim(), mode: "insensitive" },
        NOT: { id },
      },
    });
    if (conflito)
      return NextResponse.json(
        { success: false, error: "Já existe uma filial com este nome" },
        { status: 409 },
      );

    // Verificar CNPJ único (excluindo a própria filial)
    if (cnpj) {
      const cnpjNumeros = cnpj.replace(/\D/g, "");
      const cnpjConflito = await prisma.filial.findFirst({
        where: { tenantId: user.tenant.id, cnpj: cnpjNumeros, NOT: { id } },
      });
      if (cnpjConflito)
        return NextResponse.json(
          { success: false, error: "Já existe uma filial com este CNPJ" },
          { status: 409 },
        );
    }

    // Integração SAP (Módulo 30) — opcionais. PODEM repetir entre filiais:
    // duas unidades podem faturar pela mesma filial do SAP (pergunta 3).
    let camposSap: Record<string, string | number | null>;
    // Contas bancárias (várias por filial) — @/lib/filial-contas
    let contas: ContaLida[] | undefined;
    try {
      const bpl = lerBplSap(body.sap_bpl_id);
      camposSap = {
        ...lerCodigosSap(body, {
          sap_centro_custo: "Centro de custo SAP",
          sap_centro_custo_2: "Centro de custo SAP 2",
          sap_projeto: "Projeto SAP",
        }),
        ...(bpl !== undefined ? { sap_bpl_id: bpl } : {}),
      };
      contas = lerContasBancarias(body.contas);
    } catch (e) {
      if (e instanceof ErroCodigoSap || e instanceof ErroContaBancaria)
        return NextResponse.json(
          { success: false, error: e.message },
          { status: 400 },
        );
      throw e;
    }

    const tenantId = user.tenant.id;
    const filial = await prisma.$transaction(async (tx) => {
      await tx.filial.update({
        where: { id },
        data: {
          ...camposSap,
          nome: nome.trim(),
          razao_social: razao_social?.trim() || null,
          cnpj: cnpj ? cnpj.replace(/\D/g, "") : null,
          cnes: cnes?.trim() || null,
          tipo_estabelecimento: tipo_estabelecimento?.trim() || null,
          cidade: cidade?.trim() || null,
          endereco: endereco?.trim() || null,
          cep: cep ? cep.replace(/\D/g, "") : null,
          logradouro: logradouro?.trim() || null,
          numero: numero?.trim() || null,
          complemento: complemento?.trim() || null,
          bairro: bairro?.trim() || null,
          estado: estado || null,
          telefone: telefone?.trim() || null,
          email: email?.trim() || null,
          cor: cor || null,
          ativo: ativo !== undefined ? ativo : existente.ativo,
        },
      });
      // Lista de contas veio no corpo → sincroniza na mesma transação
      if (contas) await sincronizarContas(tx, tenantId, id, contas);
      return tx.filial.findUniqueOrThrow({
        where: { id },
        include: {
          contasBancarias: INCLUDE_CONTAS,
          _count: {
            select: {
              salas: true,
              pacientes: true,
              profissionais: true,
              convenios: true,
              procedimentos: true,
            },
          },
        },
      });
    });

    return NextResponse.json({ success: true, data: filial });
  } catch (error) {
    if (error instanceof ErroContaBancaria)
      return NextResponse.json(
        { success: false, error: error.message },
        { status: 400 },
      );
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/filiais", acao: "PUT" },
      error,
    );
    return NextResponse.json(
      {
        success: false,
        error: classificacao.mensagem ?? "Erro interno do servidor",
        details: classificacao.detalhe,
        ref,
      },
      {
        status:
          classificacao.mensagem && classificacao.categoria !== "conexao"
            ? 400
            : 500,
      },
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user)
      return NextResponse.json(
        { success: false, error: "Usuário não autenticado" },
        { status: 401 },
      );
    if (!user.tenant?.id)
      return NextResponse.json(
        { success: false, error: "Usuário sem clínica associada" },
        { status: 403 },
      );
    if (!(await hasPermission(user, "delete_filiais")))
      return NextResponse.json(
        { success: false, error: "Sem permissão" },
        { status: 403 },
      );

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id)
      return NextResponse.json(
        { success: false, error: "ID é obrigatório" },
        { status: 400 },
      );

    const filial = await prisma.filial.findFirst({
      where: { id, tenantId: user.tenant.id },
      include: {
        _count: {
          select: {
            salas: true,
            pacientes: true,
            regrasRepasse: true,
            contasBancarias: true,
          },
        },
      },
    });
    if (!filial)
      return NextResponse.json(
        { success: false, error: "Filial não encontrada" },
        { status: 404 },
      );
    if (filial.matriz) {
      return NextResponse.json(
        {
          success: false,
          error:
            "A matriz não pode ser excluída. Defina outra filial como matriz antes.",
        },
        { status: 400 },
      );
    }

    // Soft delete — desativar em vez de apagar se tiver dados vinculados.
    // Regra de repasse conta: apagar a filial dela é barrado no banco (Restrict)
    if (
      filial._count.salas > 0 ||
      filial._count.pacientes > 0 ||
      filial._count.regrasRepasse > 0 ||
      filial._count.contasBancarias > 0
    ) {
      await prisma.filial.update({ where: { id }, data: { ativo: false } });
      return NextResponse.json({
        success: true,
        message: "Filial desativada (possui dados vinculados)",
      });
    }

    await prisma.filial.delete({ where: { id } });
    return NextResponse.json({
      success: true,
      message: "Filial removida com sucesso",
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/filiais", acao: "DELETE" },
      error,
    );
    return NextResponse.json(
      {
        success: false,
        error: classificacao.mensagem ?? "Erro interno do servidor",
        details: classificacao.detalhe,
        ref,
      },
      {
        status:
          classificacao.mensagem && classificacao.categoria !== "conexao"
            ? 400
            : 500,
      },
    );
  }
}
