import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";
import { cifrar, decifrar, ErroCripto } from "@/lib/cripto";
import { configPublica, urlDoAmbiente } from "@/lib/sap/config";
import { loginSap } from "@/lib/sap/cliente";

/**
 * POST — "Testar conexão": faz login no SAP com a configuração SALVA do
 * ambiente em uso. Registra o resultado (data, ok, mensagem) e, se der certo,
 * guarda o token cifrado com a validade — a Fase 2 reaproveita.
 */
export async function POST(request: NextRequest) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Usuário não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem clínica associada" }, { status: 403 });
    if (!(await hasPermission(user, "edit_configuracoes")))
      return NextResponse.json({ success: false, error: "Sem permissão para testar a conexão" }, { status: 403 });

    const tenantId = user.tenant.id;
    const config = await prisma.integracaoSap.findUnique({ where: { tenantId } });
    const urlBase = config ? urlDoAmbiente(config) : null;
    if (!config || !urlBase || !config.usuario || !config.senha_cifrada) {
      return NextResponse.json(
        { success: false, error: "Salve a URL do ambiente em uso, o usuário e a senha antes de testar." },
        { status: 400 }
      );
    }

    let senha: string;
    try {
      senha = decifrar(config.senha_cifrada);
    } catch (e) {
      if (e instanceof ErroCripto) return NextResponse.json({ success: false, error: e.message }, { status: 400 });
      throw e;
    }

    const resultado = await loginSap({
      urlBase,
      usuario: config.usuario,
      senha,
      tempoLimiteMs: config.tempo_limite_segundos * 1000,
    });

    const agora = new Date();
    const mensagem = resultado.ok
      ? `Conectado ao ambiente de ${config.ambiente === "PRODUCAO" ? "produção" : "homologação"}. Token válido até ${resultado.expiraEm.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`
      : resultado.mensagem;

    const salvo = await prisma.integracaoSap.update({
      where: { tenantId },
      data: {
        ultimo_teste_em: agora,
        ultimo_teste_ok: resultado.ok,
        ultimo_teste_mensagem: mensagem.slice(0, 500),
        ...(resultado.ok
          ? { token_cifrado: cifrar(resultado.token), token_expira_em: resultado.expiraEm }
          : { token_cifrado: null, token_expira_em: null }),
      },
    });

    // `diagnostico` já vem sem senha nem token (mascarados em @/lib/sap/cliente)
    return NextResponse.json({
      success: true,
      ok: resultado.ok,
      mensagem,
      diagnostico: resultado.diagnostico,
      data: configPublica(salvo),
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/configuracoes/sap/testar", acao: "POST", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
