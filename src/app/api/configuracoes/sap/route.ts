import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";
import { cifrar, criptoDisponivel, ErroCripto } from "@/lib/cripto";
import { configPublica, ErroConfigSap, lerEntradaConfigSap, urlDoAmbiente } from "@/lib/sap/config";

/**
 * GET/PUT da configuração da integração SAP da clínica (/configuracoes).
 * A senha nunca volta para a tela — só `senhaDefinida`.
 */

export async function GET(request: NextRequest) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Usuário não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem clínica associada" }, { status: 403 });
    if (!(await hasPermission(user, "view_configuracoes")))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });

    const config = await prisma.integracaoSap.findUnique({ where: { tenantId: user.tenant.id } });
    return NextResponse.json({
      success: true,
      data: configPublica(config),
      criptoDisponivel: criptoDisponivel(),
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/configuracoes/sap", acao: "GET", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Usuário não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem clínica associada" }, { status: 403 });
    if (!(await hasPermission(user, "edit_configuracoes")))
      return NextResponse.json({ success: false, error: "Sem permissão para alterar as configurações" }, { status: 403 });

    const tenantId = user.tenant.id;
    const body = (await request.json()) as Record<string, unknown>;

    let entrada;
    try {
      entrada = lerEntradaConfigSap(body);
    } catch (e) {
      if (e instanceof ErroConfigSap) return NextResponse.json({ success: false, error: e.message }, { status: 400 });
      throw e;
    }

    const atual = await prisma.integracaoSap.findUnique({ where: { tenantId } });
    const { senha, limparSenha, ...campos } = entrada;

    // Senha: nova → cifra; limpar → apaga; ausente → mantém
    let senhaCifrada: string | null | undefined;
    if (senha) {
      try {
        senhaCifrada = cifrar(senha);
      } catch (e) {
        if (e instanceof ErroCripto) return NextResponse.json({ success: false, error: e.message }, { status: 400 });
        throw e;
      }
    } else if (limparSenha) {
      senhaCifrada = null;
    }

    // Como fica depois de salvar — para validar a ativação
    const final = {
      ambiente: campos.ambiente ?? atual?.ambiente ?? "HOMOLOGACAO",
      url_homologacao: campos.url_homologacao !== undefined ? campos.url_homologacao : atual?.url_homologacao ?? null,
      url_producao: campos.url_producao !== undefined ? campos.url_producao : atual?.url_producao ?? null,
      usuario: campos.usuario !== undefined ? campos.usuario : atual?.usuario ?? null,
      senha: senhaCifrada !== undefined ? senhaCifrada : atual?.senha_cifrada ?? null,
      ativo: campos.ativo ?? atual?.ativo ?? false,
    };
    if (final.ativo) {
      const faltando = [
        !urlDoAmbiente(final) && `URL de ${final.ambiente === "PRODUCAO" ? "produção" : "homologação"}`,
        !final.usuario && "usuário",
        !final.senha && "senha",
      ].filter(Boolean);
      if (faltando.length) {
        return NextResponse.json(
          { success: false, error: `Para ativar a integração, preencha: ${faltando.join(", ")}.` },
          { status: 400 }
        );
      }
    }

    // Mudou credencial ou destino → token antigo e resultado do teste não valem mais
    const mudouAcesso =
      senhaCifrada !== undefined ||
      (campos.usuario !== undefined && campos.usuario !== atual?.usuario) ||
      (campos.ambiente !== undefined && campos.ambiente !== atual?.ambiente) ||
      (campos.url_homologacao !== undefined && campos.url_homologacao !== atual?.url_homologacao) ||
      (campos.url_producao !== undefined && campos.url_producao !== atual?.url_producao);

    const dados: Prisma.IntegracaoSapUncheckedUpdateInput = {
      ...campos,
      ...(senhaCifrada !== undefined ? { senha_cifrada: senhaCifrada } : {}),
      ...(mudouAcesso
        ? { token_cifrado: null, token_expira_em: null, ultimo_teste_em: null, ultimo_teste_ok: null, ultimo_teste_mensagem: null }
        : {}),
      atualizado_por: user.id,
      atualizado_por_nome: user.name || user.email,
    };

    const salvo = await prisma.integracaoSap.upsert({
      where: { tenantId },
      update: dados,
      create: { ...(dados as Prisma.IntegracaoSapUncheckedCreateInput), tenantId },
    });

    return NextResponse.json({ success: true, data: configPublica(salvo), criptoDisponivel: criptoDisponivel() });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/configuracoes/sap", acao: "PUT", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
