import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission, isAdminUser } from "@/lib/auth/server";
import { agendaRestrita } from "@/lib/agenda-propria";
import { escopoFilialDoUsuario, intersecaoFilial } from "@/lib/filial-pessoa";
import {
  ESPECIALIDADE_CLINICA_LABELS,
  FUNCAO_ADMINISTRATIVA_LABELS,
  CONSELHO_LABELS,
} from "@/lib/profissional-constants";
import { TipoVinculoProfissional, EspecialidadeClinica, FuncaoAdministrativa, ConselhoProfissional } from "@prisma/client";
import { resolverProfissionalIdsDaFilial } from "@/lib/filial-profissionais";
import { registrarErroApi } from "@/lib/erro-prisma";
import { ErroCodigoSap, lerCodigoSap } from "@/lib/sap/codigos";
import { propagarIdentidadeAoManager } from "@/lib/sincronizar-usuario-manager";
import { normalizarEmail, normalizarEmailOpcional } from "@/lib/email";

// Deriva o texto legado de "especialidade" a partir dos campos estruturados
function derivarEspecialidadeLegado(
  tipoVinculo: TipoVinculoProfissional | null | undefined,
  especialidadeClinica: EspecialidadeClinica | null | undefined,
  funcaoAdministrativa: FuncaoAdministrativa | null | undefined,
  nomeCustomizado?: string | null
): string | null {
  if (tipoVinculo === "FUNCIONARIO_ADMINISTRATIVO") {
    return funcaoAdministrativa ? FUNCAO_ADMINISTRATIVA_LABELS[funcaoAdministrativa] : null;
  }
  if (tipoVinculo === "PROFISSIONAL_CLINICO") {
    // "Outra" com especialidade cadastrada pela clínica exibe o nome digitado
    if (especialidadeClinica === "OUTRA" && nomeCustomizado) return nomeCustomizado;
    return especialidadeClinica ? ESPECIALIDADE_CLINICA_LABELS[especialidadeClinica] : null;
  }
  return null;
}

// Resolve a especialidade customizada da clínica: reaproveita a existente
// (casando sem diferenciar maiúsculas) ou cria uma nova. Só se aplica quando a
// especialidade escolhida é OUTRA — nos demais casos o vínculo é limpo.
async function resolverEspecialidadeCustomizada(
  tenantId: string,
  especialidadeClinica: EspecialidadeClinica | null | undefined,
  especialidadeCustomizadaId: string | null | undefined,
  especialidadeCustomizadaNome: string | null | undefined
): Promise<{ id: string | null; nome: string | null }> {
  if (especialidadeClinica !== "OUTRA") return { id: null, nome: null };

  if (especialidadeCustomizadaId) {
    const existente = await prisma.especialidadeCustomizada.findFirst({
      where: { id: especialidadeCustomizadaId, tenantId },
      select: { id: true, nome: true },
    });
    if (existente) return existente;
  }

  const nome = especialidadeCustomizadaNome?.trim();
  if (!nome) return { id: null, nome: null };

  const jaExiste = await prisma.especialidadeCustomizada.findFirst({
    where: { tenantId, nome: { equals: nome, mode: "insensitive" } },
    select: { id: true, nome: true, ativo: true },
  });

  if (jaExiste) {
    if (!jaExiste.ativo) {
      await prisma.especialidadeCustomizada.update({
        where: { id: jaExiste.id },
        data: { ativo: true },
      });
    }
    return { id: jaExiste.id, nome: jaExiste.nome };
  }

  return prisma.especialidadeCustomizada.create({
    data: { tenantId, nome },
    select: { id: true, nome: true },
  });
}

// Deriva o texto legado de "registro_profissional" a partir dos campos estruturados
function derivarRegistroLegado(
  conselho: ConselhoProfissional | null | undefined,
  numeroRegistro: string | null | undefined,
  ufRegistro: string | null | undefined
): string | null {
  if (!conselho || !numeroRegistro) return null;
  const base = `${CONSELHO_LABELS[conselho]} ${numeroRegistro}`;
  return ufRegistro ? `${base} - ${ufRegistro}` : base;
}

// API para buscar terapeutas/profissionais da clínica do usuário logado
export async function GET(request: NextRequest) {
  try {
    console.log("🔍 API Terapeutas - Iniciando busca com autenticação...");

    // Autenticar usuário
    const user = await getAuthenticatedUser(request);

    if (!user) {
      console.error('❌ API Terapeutas GET - Falha na autenticação');
      return NextResponse.json(
        {
          success: false,
          error: "Usuário não autenticado",
          details: "Token inválido ou Sistema 1 não está respondendo. Verifique se o Sistema 1 está rodando em localhost:3000"
        },
        { status: 401 }
      );
    }

    if (!user.tenant || !user.tenant.id) {
      console.error('❌ API Terapeutas - Usuário sem tenant associado');
      return NextResponse.json(
        {
          success: false,
          error: "Usuário não está associado a uma clínica"
        },
        { status: 403 }
      );
    }

    // Verificar permissão
    if (!await hasPermission(user, 'view_professionals')) {
      console.error(`❌ API Terapeutas - Permissão negada para role: ${user.role}`);
      return NextResponse.json(
        {
          success: false,
          error: "Sem permissão para visualizar terapeutas"
        },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const isAdmin = isAdminUser(user);
    const filialIdParam = searchParams.get('filialId');
    // Não-admin fica restrito às PRÓPRIAS filiais (Módulo 26: a pessoa pode
    // operar em mais de uma); admin filtra via query param.
    const escopoFilial = await escopoFilialDoUsuario(user.tenant.id, user.id, isAdmin);
    const filiaisVisiveis = intersecaoFilial(
      escopoFilial,
      filialIdParam ? [filialIdParam] : null
    );

    // "atende=true" → apenas quem tem agenda própria (grade de horários, taxa de
    // ocupação, marcação de agendamento). Uma recepcionista tem permissão total
    // na agenda via RBAC, mas não é atendente — são eixos independentes.
    // tipo_vinculo em branco conta como NÃO atende: só entra quem foi classificado.
    const apenasAtendentes = searchParams.get('atende') === 'true';

    // "paraMarcacao=true" (agenda): sem "Agenda: ver de todos" a pessoa só
    // marca na própria agenda, então só o próprio profissional é oferecido
    // (@/lib/agenda-propria). As telas administrativas não mandam o parâmetro.
    const restricaoAgenda =
      searchParams.get('paraMarcacao') === 'true'
        ? await agendaRestrita(user, user.tenant.id)
        : ({ restrita: false } as const);

    console.log(`🔍 Buscando terapeutas para clínica: ${user.tenant.name} (${user.tenant.id})`);

    // Aqui a pergunta É "quais profissionais pertencem a esta filial", que é
    // exatamente o que `resolverProfissionalIdsDaFilial` responde. Diferente do
    // filtro de AGENDAMENTO, que desde o Módulo 26 usa `agendamento.filialId`.
    const profissionalIdsDaFilial = filiaisVisiveis
      ? await resolverProfissionalIdsDaFilial(user.tenant.id, filiaisVisiveis)
      : null;

    // Buscar profissionais APENAS da clínica do usuário (isolamento multi-tenant)
    const profissionais = await prisma.profissional.findMany({
      where: {
        tenantId: user.tenant.id, // 🔒 CRÍTICO: Filtrar por tenant
        ativo: true,
        ...(profissionalIdsDaFilial ? { id: { in: profissionalIdsDaFilial } } : {}),
        ...(apenasAtendentes
          ? { tipo_vinculo: TipoVinculoProfissional.PROFISSIONAL_CLINICO }
          : {}),
        ...(restricaoAgenda.restrita
          ? { AND: [{ id: { in: restricaoAgenda.profissionalId ? [restricaoAgenda.profissionalId] : [] } }] }
          : {}),
      },
      select: {
        id: true,
        nome: true,
        cpf: true,
        telefone: true,
        email: true,
        especialidade: true,
        registro_profissional: true,
        tipo_vinculo: true,
        especialidade_clinica: true,
        especialidadeCustomizada: { select: { id: true, nome: true } },
        funcao_administrativa: true,
        conselho: true,
        numero_registro: true,
        uf_registro: true,
        codigo_fornecedor_sap: true,
        salas_acesso: true,
        usuarioId: true,
        createdAt: true,
        updatedAt: true,
        filiais: {
          select: { filialId: true, principal: true },
        },
      },
      orderBy: {
        nome: "asc",
      },
    });

    console.log(`✅ Encontrados ${profissionais.length} terapeutas para clínica "${user.tenant.name}"`);

    // Resolver a filial de cada profissional para exibição/agrupamento:
    // 1ª fonte — UsuarioRole.filialId (gerenciado na página /usuarios)
    // 2ª fonte — ProfissionalFilial (compat), priorizando o vínculo "principal"
    const usuarioIdsPresentes = profissionais
      .map((p) => p.usuarioId)
      .filter((id): id is string => !!id);
    const rolesAtivos = usuarioIdsPresentes.length > 0
      ? await prisma.usuarioRole.findMany({
          where: { tenantId: user.tenant.id, ativo: true, usuarioId: { in: usuarioIdsPresentes }, filialId: { not: null } },
          select: { usuarioId: true, filialId: true },
        })
      : [];
    const filialPorUsuario = new Map(rolesAtivos.map((r) => [r.usuarioId, r.filialId as string]));

    // Converter campos para formato esperado pelo frontend
    const terapeutasFormatados = profissionais.map(profissional => {
      const filialViaRole = profissional.usuarioId ? filialPorUsuario.get(profissional.usuarioId) : undefined;
      const filialViaVinculo = profissional.filiais.find((f) => f.principal)?.filialId || profissional.filiais[0]?.filialId;
      const filialIdResolvido = filialViaRole || filialViaVinculo || null;
      // Todas as unidades da pessoa (perfil + vínculos), a principal primeiro:
      // quem atende em duas filiais aparece nas duas seções da lista
      const filialIds = [
        ...new Set(
          [filialIdResolvido, ...profissional.filiais.map((f) => f.filialId)].filter((x): x is string => !!x)
        ),
      ];

      return {
        id: profissional.id,
        name: profissional.nome,
        cpf: profissional.cpf || "",
        phone: profissional.telefone,
        email: profissional.email,
        specialty: profissional.especialidade,
        professionalRegistration: profissional.registro_profissional,
        tipoVinculo: profissional.tipo_vinculo,
        especialidadeClinica: profissional.especialidade_clinica,
        especialidadeCustomizadaId: profissional.especialidadeCustomizada?.id ?? null,
        especialidadeCustomizadaNome: profissional.especialidadeCustomizada?.nome ?? null,
        funcaoAdministrativa: profissional.funcao_administrativa,
        conselho: profissional.conselho,
        numeroRegistro: profissional.numero_registro,
        ufRegistro: profissional.uf_registro,
        codigoFornecedorSap: profissional.codigo_fornecedor_sap,
        roomAccess: profissional.salas_acesso,
        usuarioId: profissional.usuarioId,
        filialId: filialIdResolvido,
        filialIds,
        createdAt: profissional.createdAt.toISOString(),
        updatedAt: profissional.updatedAt.toISOString(),
      };
    });

    return NextResponse.json({
      success: true,
      data: terapeutasFormatados,
      total: terapeutasFormatados.length,
      tenant: {
        id: user.tenant.id,
        name: user.tenant.name
      }
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/terapeutas", acao: "GET" }, error);

    if (error instanceof Error) {
      if (error.message === 'Usuário não autenticado') {
        return NextResponse.json(
          { success: false, error: "Sessão expirada. Faça login novamente." },
          { status: 401 }
        );
      }
    }

    return NextResponse.json(
      {
        success: false,
        error: classificacao.mensagem ?? "Erro interno do servidor",
        details: error instanceof Error ? error.message : "Erro desconhecido", ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

// API para criar novo terapeuta/profissional
/**
 * Código de fornecedor no SAP (Módulo 30) — opcional; não repete na clínica:
 * dois profissionais com o mesmo fornecedor fariam o repasse de um sair para o outro.
 */
async function lerFornecedorSap(
  body: Record<string, unknown>,
  tenantId: string,
  excetoId?: string
): Promise<{ valor: string | null | undefined } | { erro: string; status: number }> {
  let valor: string | null | undefined;
  try {
    valor = lerCodigoSap(body.codigoFornecedorSap, "Código de fornecedor SAP");
  } catch (e) {
    if (e instanceof ErroCodigoSap) return { erro: e.message, status: 400 };
    throw e;
  }
  if (valor) {
    const emUso = await prisma.profissional.findFirst({
      where: { tenantId, ativo: true, codigo_fornecedor_sap: valor, ...(excetoId ? { id: { not: excetoId } } : {}) },
      select: { nome: true },
    });
    if (emUso) return { erro: `O código de fornecedor SAP "${valor}" já está no cadastro de ${emUso.nome}`, status: 409 };
  }
  return { valor };
}

export async function POST(request: NextRequest) {
  try {
    console.log("📝 API Terapeutas - Criando novo terapeuta com autenticação...");

    // Autenticar usuário
    const user = await getAuthenticatedUser(request);

    if (!user) {
      console.error('❌ API Terapeutas POST - Falha na autenticação');
      return NextResponse.json(
        {
          success: false,
          error: "Usuário não autenticado",
          details: "Token inválido ou Sistema 1 não está respondendo. Verifique se o Sistema 1 está rodando em localhost:3000"
        },
        { status: 401 }
      );
    }

    if (!user.tenant || !user.tenant.id) {
      console.error('❌ API Terapeutas - Usuário sem tenant associado');
      return NextResponse.json(
        {
          success: false,
          error: "Usuário não está associado a uma clínica"
        },
        { status: 403 }
      );
    }

    // Verificar permissão
    if (!await hasPermission(user, 'create_professionals')) {
      console.error(`❌ API Terapeutas - Permissão negada para role: ${user.role}`);
      return NextResponse.json(
        {
          success: false,
          error: "Sem permissão para criar terapeutas"
        },
        { status: 403 }
      );
    }

    const body = await request.json();
    const {
      name,
      cpf,
      phone,
      email: emailBruto,
      roomAccess,
      filialId,
      tipoVinculo,
      especialidadeClinica,
      especialidadeCustomizadaId,
      especialidadeCustomizadaNome,
      funcaoAdministrativa,
      conselho,
      numeroRegistro,
      ufRegistro,
    } = body;
    // E-mail sempre em minúsculas (mesmo formato do login no Manager)
    const email = typeof emailBruto === "string" ? normalizarEmail(emailBruto) : emailBruto;

    // Validações básicas
    if (!name) {
      return NextResponse.json(
        { error: "Nome é obrigatório" },
        { status: 400 }
      );
    }

    // Tipo de vínculo: default resiliente para PROFISSIONAL_CLINICO se não enviado
    const tipoVinculoFinal = tipoVinculo || "PROFISSIONAL_CLINICO";
    const customizada = await resolverEspecialidadeCustomizada(
      user.tenant.id,
      especialidadeClinica,
      especialidadeCustomizadaId,
      especialidadeCustomizadaNome
    );
    const especialidadeLegado = derivarEspecialidadeLegado(
      tipoVinculoFinal,
      especialidadeClinica,
      funcaoAdministrativa,
      customizada.nome
    );
    const registroLegado = derivarRegistroLegado(conselho, numeroRegistro, ufRegistro);

    // Verificar se já existe profissional com este CPF na mesma clínica
    if (cpf) {
      const existingProfessional = await prisma.profissional.findFirst({
        where: {
          tenantId: user.tenant.id, // 🔒 CRÍTICO: Verificar apenas na clínica do usuário
          cpf: cpf,
          ativo: true,
        },
      });

      if (existingProfessional) {
        return NextResponse.json(
          { error: "Já existe um terapeuta com este CPF cadastrado nesta clínica" },
          { status: 409 }
        );
      }
    }

    // Verificar se já existe profissional com este email na mesma clínica
    if (email) {
      const existingEmail = await prisma.profissional.findFirst({
        where: {
          tenantId: user.tenant.id,
          email: { equals: email, mode: "insensitive" },
          ativo: true,
        },
      });

      if (existingEmail) {
        return NextResponse.json(
          { error: "Já existe um terapeuta com este email cadastrado nesta clínica" },
          { status: 409 }
        );
      }
    }

    const fornecedorSap = await lerFornecedorSap(body, user.tenant.id);
    if ("erro" in fornecedorSap) return NextResponse.json({ error: fornecedorSap.erro }, { status: fornecedorSap.status });

    console.log(`📝 Criando terapeuta "${name}" para clínica "${user.tenant.name}"`);

    // Criar novo profissional associado à clínica do usuário
    const newProfessional = await prisma.profissional.create({
      data: {
        tenantId: user.tenant.id, // 🔒 CRÍTICO: Associar ao tenant do usuário
        nome: name,
        cpf: cpf,
        telefone: phone,
        email: email,
        especialidade: especialidadeLegado,
        registro_profissional: registroLegado,
        tipo_vinculo: tipoVinculoFinal,
        especialidade_clinica: especialidadeClinica || null,
        especialidadeCustomizadaId: customizada.id,
        funcao_administrativa: funcaoAdministrativa || null,
        conselho: conselho || null,
        numero_registro: numeroRegistro || null,
        uf_registro: ufRegistro || null,
        codigo_fornecedor_sap: fornecedorSap.valor ?? null,
        salas_acesso: roomAccess || [],
        ativo: true,
      },
    });

    console.log(`✅ Terapeuta "${name}" criado com sucesso para clínica "${user.tenant.name}"`);

    // Vincular à filial se informada
    if (filialId) {
      await prisma.profissionalFilial.create({
        data: {
          profissionalId: newProfessional.id,
          filialId,
          principal: true,
        },
      });
    }

    // Converter para formato do frontend
    const professionalFormatted = {
      id: newProfessional.id,
      name: newProfessional.nome,
      cpf: newProfessional.cpf || "",
      phone: newProfessional.telefone,
      email: newProfessional.email,
      specialty: newProfessional.especialidade,
      professionalRegistration: newProfessional.registro_profissional,
      tipoVinculo: newProfessional.tipo_vinculo,
      especialidadeClinica: newProfessional.especialidade_clinica,
      funcaoAdministrativa: newProfessional.funcao_administrativa,
      conselho: newProfessional.conselho,
      numeroRegistro: newProfessional.numero_registro,
      ufRegistro: newProfessional.uf_registro,
      codigoFornecedorSap: newProfessional.codigo_fornecedor_sap,
      roomAccess: newProfessional.salas_acesso,
      createdAt: newProfessional.createdAt.toISOString(),
      updatedAt: newProfessional.updatedAt.toISOString(),
    };

    return NextResponse.json({
      success: true,
      data: professionalFormatted,
      tenant: {
        id: user.tenant.id,
        name: user.tenant.name
      }
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/terapeutas", acao: "POST" }, error);

    if (error instanceof Error) {
      if (error.message === 'Usuário não autenticado') {
        return NextResponse.json(
          { success: false, error: "Sessão expirada. Faça login novamente." },
          { status: 401 }
        );
      }
    }

    return NextResponse.json(
      {
        success: false,
        error: classificacao.mensagem ?? "Erro interno do servidor",
        details: error instanceof Error ? error.message : "Erro desconhecido", ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

// API para atualizar terapeuta/profissional
export async function PUT(request: NextRequest) {
  try {
    console.log("✏️ API Terapeutas - Atualizando terapeuta com autenticação...");

    // Autenticar usuário
    const user = await getAuthenticatedUser(request);

    if (!user) {
      console.error('❌ API Terapeutas PUT - Falha na autenticação');
      return NextResponse.json(
        {
          success: false,
          error: "Usuário não autenticado",
          details: "Token inválido ou Sistema 1 não está respondendo. Verifique se o Sistema 1 está rodando em localhost:3000"
        },
        { status: 401 }
      );
    }

    if (!user.tenant || !user.tenant.id) {
      console.error('❌ API Terapeutas - Usuário sem tenant associado');
      return NextResponse.json(
        {
          success: false,
          error: "Usuário não está associado a uma clínica"
        },
        { status: 403 }
      );
    }

    // Verificar permissão
    if (!await hasPermission(user, 'edit_professionals')) {
      console.error(`❌ API Terapeutas - Permissão negada para role: ${user.role}`);
      return NextResponse.json(
        {
          success: false,
          error: "Sem permissão para editar terapeutas"
        },
        { status: 403 }
      );
    }

    const body = await request.json();
    const {
      id,
      name,
      cpf,
      phone,
      email: emailBruto,
      roomAccess,
      tipoVinculo,
      especialidadeClinica,
      especialidadeCustomizadaId,
      especialidadeCustomizadaNome,
      funcaoAdministrativa,
      conselho,
      numeroRegistro,
      ufRegistro,
    } = body;
    // E-mail sempre em minúsculas (mesmo formato do login no Manager)
    const email = typeof emailBruto === "string" ? normalizarEmail(emailBruto) : emailBruto;

    // Validações básicas
    if (!id || !name) {
      return NextResponse.json(
        { error: "ID e nome são obrigatórios" },
        { status: 400 }
      );
    }

    // Verificar se o profissional existe e pertence à clínica do usuário
    const existingProfessional = await prisma.profissional.findFirst({
      where: {
        id: id,
        tenantId: user.tenant.id, // 🔒 CRÍTICO: Verificar tenant
        ativo: true,
      },
    });

    if (!existingProfessional) {
      return NextResponse.json(
        { error: "Terapeuta não encontrado ou não pertence a esta clínica" },
        { status: 404 }
      );
    }

    // Verificar se CPF já existe em outro profissional da mesma clínica
    if (cpf && cpf !== existingProfessional.cpf) {
      const duplicateCpf = await prisma.profissional.findFirst({
        where: {
          tenantId: user.tenant.id,
          cpf: cpf,
          ativo: true,
          id: { not: id },
        },
      });

      if (duplicateCpf) {
        return NextResponse.json(
          { error: "Já existe outro terapeuta com este CPF nesta clínica" },
          { status: 409 }
        );
      }
    }

    // Verificar se email já existe em outro profissional da mesma clínica
    if (email && email !== normalizarEmailOpcional(existingProfessional.email)) {
      const duplicateEmail = await prisma.profissional.findFirst({
        where: {
          tenantId: user.tenant.id,
          email: { equals: email, mode: "insensitive" },
          ativo: true,
          id: { not: id },
        },
      });

      if (duplicateEmail) {
        return NextResponse.json(
          { error: "Já existe outro terapeuta com este email nesta clínica" },
          { status: 409 }
        );
      }
    }

    // Profissional com login vinculado: e-mail e nome vivem no Manager (fonte da
    // verdade). Grava lá PRIMEIRO; se o Manager recusar, nada é salvo aqui.
    const emailInformado = email;
    let emailFinal = emailInformado;
    if (existingProfessional.usuarioId) {
      const emailMudou =
        emailInformado !== undefined &&
        (emailInformado || null) !== normalizarEmailOpcional(existingProfessional.email);
      const nomeMudou = name !== existingProfessional.nome;

      if (emailMudou) {
        if (!emailInformado) {
          return NextResponse.json(
            { error: "O e-mail de login não pode ficar em branco" },
            { status: 400 }
          );
        }
        // Trocar o e-mail troca a credencial de acesso — exige gestão de usuários
        if (!await hasPermission(user, "edit_usuarios")) {
          return NextResponse.json(
            { error: "Sem permissão para alterar o e-mail de login deste usuário" },
            { status: 403 }
          );
        }
      }

      const propagacao = await propagarIdentidadeAoManager(
        existingProfessional.usuarioId,
        {
          ...(emailMudou ? { email: emailInformado } : {}),
          ...(nomeMudou ? { name } : {}),
        },
        user.token
      );
      if (!propagacao.ok) {
        return NextResponse.json(
          { error: propagacao.error },
          { status: propagacao.status }
        );
      }
      // Grava localmente o valor exatamente como ficou no Manager
      if (emailMudou && propagacao.usuario) emailFinal = propagacao.usuario.email;
    }

    console.log(`✏️ Atualizando terapeuta "${name}" na clínica "${user.tenant.name}"`);

    // Deriva os campos legados somente quando a classificação estrutural for enviada,
    // sem sobrescrever o que já existia caso o PUT seja parcial.
    const tipoVinculoParaDerivar = tipoVinculo !== undefined ? tipoVinculo : existingProfessional.tipo_vinculo;
    const especialidadeParaDerivar = especialidadeClinica !== undefined
      ? especialidadeClinica
      : existingProfessional.especialidade_clinica;
    // Só recalcula o vínculo com a especialidade customizada quando a
    // especialidade foi enviada — PUT parcial não deve limpar o que já existe
    const customizada = especialidadeClinica !== undefined
      ? await resolverEspecialidadeCustomizada(
          user.tenant.id,
          especialidadeClinica,
          especialidadeCustomizadaId,
          especialidadeCustomizadaNome
        )
      : null;
    const nomeCustomizadoAtual = customizada
      ? customizada.nome
      : (await prisma.especialidadeCustomizada.findFirst({
          where: { id: existingProfessional.especialidadeCustomizadaId ?? "", tenantId: user.tenant.id },
          select: { nome: true },
        }))?.nome ?? null;
    const especialidadeLegado = (tipoVinculo !== undefined || especialidadeClinica !== undefined || funcaoAdministrativa !== undefined)
      ? derivarEspecialidadeLegado(
          tipoVinculoParaDerivar,
          especialidadeParaDerivar,
          funcaoAdministrativa !== undefined ? funcaoAdministrativa : existingProfessional.funcao_administrativa,
          nomeCustomizadoAtual
        )
      : undefined;
    const registroLegado = (conselho !== undefined || numeroRegistro !== undefined || ufRegistro !== undefined)
      ? derivarRegistroLegado(
          conselho !== undefined ? conselho : existingProfessional.conselho,
          numeroRegistro !== undefined ? numeroRegistro : existingProfessional.numero_registro,
          ufRegistro !== undefined ? ufRegistro : existingProfessional.uf_registro
        )
      : undefined;

    const fornecedorSap = await lerFornecedorSap(body, user.tenant.id, id);
    if ("erro" in fornecedorSap) return NextResponse.json({ error: fornecedorSap.erro }, { status: fornecedorSap.status });

    // Atualizar profissional — só sobrescreve campos enviados explicitamente no body
    const updatedProfessional = await prisma.profissional.update({
      where: { id: id },
      data: {
        nome: name,
        cpf: cpf,
        telefone: phone,
        email: emailFinal,
        ...(tipoVinculo !== undefined ? { tipo_vinculo: tipoVinculo } : {}),
        ...(especialidadeClinica !== undefined ? { especialidade_clinica: especialidadeClinica || null } : {}),
        ...(customizada ? { especialidadeCustomizadaId: customizada.id } : {}),
        ...(funcaoAdministrativa !== undefined ? { funcao_administrativa: funcaoAdministrativa || null } : {}),
        ...(conselho !== undefined ? { conselho: conselho || null } : {}),
        ...(numeroRegistro !== undefined ? { numero_registro: numeroRegistro || null } : {}),
        ...(ufRegistro !== undefined ? { uf_registro: ufRegistro || null } : {}),
        ...(especialidadeLegado !== undefined ? { especialidade: especialidadeLegado } : {}),
        ...(registroLegado !== undefined ? { registro_profissional: registroLegado } : {}),
        ...(fornecedorSap.valor !== undefined ? { codigo_fornecedor_sap: fornecedorSap.valor } : {}),
        salas_acesso: roomAccess || [],
      },
    });

    console.log(`✅ Terapeuta "${name}" atualizado com sucesso`);

    // Converter para formato do frontend
    const professionalFormatted = {
      id: updatedProfessional.id,
      name: updatedProfessional.nome,
      cpf: updatedProfessional.cpf || "",
      phone: updatedProfessional.telefone,
      email: updatedProfessional.email,
      specialty: updatedProfessional.especialidade,
      professionalRegistration: updatedProfessional.registro_profissional,
      tipoVinculo: updatedProfessional.tipo_vinculo,
      especialidadeClinica: updatedProfessional.especialidade_clinica,
      funcaoAdministrativa: updatedProfessional.funcao_administrativa,
      conselho: updatedProfessional.conselho,
      numeroRegistro: updatedProfessional.numero_registro,
      ufRegistro: updatedProfessional.uf_registro,
      codigoFornecedorSap: updatedProfessional.codigo_fornecedor_sap,
      roomAccess: updatedProfessional.salas_acesso,
      createdAt: updatedProfessional.createdAt.toISOString(),
      updatedAt: updatedProfessional.updatedAt.toISOString(),
    };

    return NextResponse.json({
      success: true,
      data: professionalFormatted,
      tenant: {
        id: user.tenant.id,
        name: user.tenant.name
      }
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/terapeutas", acao: "PUT" }, error);

    return NextResponse.json(
      {
        success: false,
        error: classificacao.mensagem ?? "Erro interno do servidor",
        details: error instanceof Error ? error.message : "Erro desconhecido", ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

// API para deletar terapeuta/profissional (soft delete)
export async function DELETE(request: NextRequest) {
  try {
    console.log("🗑️ API Terapeutas - Deletando terapeuta com autenticação...");

    // Autenticar usuário
    const user = await getAuthenticatedUser(request);

    if (!user) {
      console.error('❌ API Terapeutas DELETE - Falha na autenticação');
      return NextResponse.json(
        {
          success: false,
          error: "Usuário não autenticado",
          details: "Token inválido ou Sistema 1 não está respondendo. Verifique se o Sistema 1 está rodando em localhost:3000"
        },
        { status: 401 }
      );
    }

    if (!user.tenant || !user.tenant.id) {
      console.error('❌ API Terapeutas - Usuário sem tenant associado');
      return NextResponse.json(
        {
          success: false,
          error: "Usuário não está associado a uma clínica"
        },
        { status: 403 }
      );
    }

    // Verificar permissão
    if (!await hasPermission(user, 'delete_professionals')) {
      console.error(`❌ API Terapeutas - Permissão negada para role: ${user.role}`);
      return NextResponse.json(
        {
          success: false,
          error: "Sem permissão para deletar terapeutas"
        },
        { status: 403 }
      );
    }

    const url = new URL(request.url);
    const id = url.searchParams.get('id');

    if (!id) {
      return NextResponse.json(
        { error: "ID do terapeuta é obrigatório" },
        { status: 400 }
      );
    }

    // Verificar se o profissional existe e pertence à clínica do usuário
    const existingProfessional = await prisma.profissional.findFirst({
      where: {
        id: id,
        tenantId: user.tenant.id, // 🔒 CRÍTICO: Verificar tenant
        ativo: true,
      },
    });

    if (!existingProfessional) {
      return NextResponse.json(
        { error: "Terapeuta não encontrado ou não pertence a esta clínica" },
        { status: 404 }
      );
    }

    console.log(`🗑️ Desativando terapeuta "${existingProfessional.nome}" na clínica "${user.tenant.name}"`);

    // Soft delete - apenas marcar como inativo
    await prisma.profissional.update({
      where: { id: id },
      data: { ativo: false },
    });

    console.log(`✅ Terapeuta "${existingProfessional.nome}" desativado com sucesso`);

    return NextResponse.json({
      success: true,
      message: "Terapeuta removido com sucesso",
      tenant: {
        id: user.tenant.id,
        name: user.tenant.name
      }
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/terapeutas", acao: "DELETE" }, error);

    return NextResponse.json(
      {
        success: false,
        error: classificacao.mensagem ?? "Erro interno do servidor",
        details: error instanceof Error ? error.message : "Erro desconhecido", ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}