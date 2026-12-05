import type { IntegracaoSap } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { cifrar, decifrar, ErroCripto } from "@/lib/cripto";
import { urlDoAmbiente } from "@/lib/sap/config";
import { loginSap, type DiagnosticoSap } from "@/lib/sap/cliente";

/** Margem antes do vencimento: token que vence em menos que isso é renovado */
const MARGEM_MS = 2 * 60 * 1000;

export type ResultadoToken =
  | { ok: true; token: string }
  | { ok: false; mensagem: string; diagnostico?: DiagnosticoSap };

/**
 * Token do SAP para a clínica. Reaproveita o token cifrado do banco enquanto
 * válido (Vercel é serverless — não há memória entre requisições); senão faz
 * login e grava o novo. `forcarLogin` após um 401.
 */
export async function tokenSap(config: IntegracaoSap, forcarLogin = false): Promise<ResultadoToken> {
  if (!forcarLogin && config.token_cifrado && config.token_expira_em && config.token_expira_em.getTime() > Date.now() + MARGEM_MS) {
    try {
      return { ok: true, token: decifrar(config.token_cifrado) };
    } catch {
      // token ilegível (chave trocada): segue para novo login
    }
  }

  const urlBase = urlDoAmbiente(config);
  if (!urlBase || !config.usuario || !config.senha_cifrada) {
    return { ok: false, mensagem: "Preencha e salve URL, usuário e senha do ambiente em uso em Configurações." };
  }
  let senha: string;
  try {
    senha = decifrar(config.senha_cifrada);
  } catch (e) {
    return { ok: false, mensagem: e instanceof ErroCripto ? e.message : "Não foi possível ler a senha salva." };
  }

  const r = await loginSap({ urlBase, usuario: config.usuario, senha, tempoLimiteMs: config.tempo_limite_segundos * 1000 });
  if (!r.ok) return { ok: false, mensagem: `Login no SAP falhou: ${r.mensagem}`, diagnostico: r.diagnostico };

  await prisma.integracaoSap.update({
    where: { tenantId: config.tenantId },
    data: { token_cifrado: cifrar(r.token), token_expira_em: r.expiraEm },
  });
  return { ok: true, token: r.token };
}
