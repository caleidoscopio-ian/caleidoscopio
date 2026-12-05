import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

/**
 * Cifragem de segredos guardados no banco (senha e token de integrações).
 *
 * AES-256-GCM: confidencialidade + integridade (um valor adulterado no banco
 * falha ao decifrar em vez de virar lixo silencioso). A chave NUNCA fica no
 * banco nem no código: vem de `CONFIG_SECRET_KEY` (32 bytes em base64), na
 * Vercel. Sem a chave, gravar segredo falha — nunca cai para texto puro.
 *
 * Formato gravado: `v1:<iv base64>:<tag base64>:<texto cifrado base64>`.
 * O prefixo de versão permite trocar o algoritmo no futuro sem ambiguidade.
 *
 * Gerar uma chave: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
 */

const VERSAO = "v1";

export class ErroCripto extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErroCripto";
  }
}

function chave(): Buffer {
  const b64 = process.env.CONFIG_SECRET_KEY;
  if (!b64) {
    throw new ErroCripto(
      "Chave de criptografia não configurada (CONFIG_SECRET_KEY). Peça ao responsável técnico para configurá-la antes de salvar senhas."
    );
  }
  const k = Buffer.from(b64, "base64");
  if (k.length !== 32) throw new ErroCripto("CONFIG_SECRET_KEY inválida: precisa ter 32 bytes em base64");
  return k;
}

/** Diz se a chave está configurada — para a tela avisar antes de tentar salvar */
export function criptoDisponivel(): boolean {
  try {
    chave();
    return true;
  } catch {
    return false;
  }
}

export function cifrar(texto: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", chave(), iv);
  const cifrado = Buffer.concat([c.update(texto, "utf8"), c.final()]);
  const tag = c.getAuthTag();
  return [VERSAO, iv.toString("base64"), tag.toString("base64"), cifrado.toString("base64")].join(":");
}

export function decifrar(valor: string): string {
  const partes = valor.split(":");
  if (partes.length !== 4 || partes[0] !== VERSAO) throw new ErroCripto("Valor cifrado em formato desconhecido");
  const [, ivB64, tagB64, dadosB64] = partes;
  try {
    const d = createDecipheriv("aes-256-gcm", chave(), Buffer.from(ivB64, "base64"));
    d.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([d.update(Buffer.from(dadosB64, "base64")), d.final()]).toString("utf8");
  } catch (e) {
    if (e instanceof ErroCripto) throw e;
    // Chave trocada ou valor adulterado: não devolver lixo
    throw new ErroCripto("Não foi possível decifrar o valor salvo (a chave mudou?). Informe a senha novamente.");
  }
}
