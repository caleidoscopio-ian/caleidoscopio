import type { AgrupamentoPedidoSap, AmbienteSap, IntegracaoSap } from "@prisma/client";
import { TAMANHO_MAX_CODIGO_SAP } from "@/lib/sap/codigos";

/**
 * Configuração da integração SAP por clínica (página /configuracoes).
 *
 * Duas regras que não podem quebrar:
 * - **Senha e token nunca saem do servidor.** A tela recebe `senhaDefinida`,
 *   nunca o valor — nem cifrado.
 * - **Senha vazia no formulário = manter a atual.** Só `limparSenha: true`
 *   apaga. Assim salvar outro campo não derruba a credencial.
 */

export const AMBIENTES: AmbienteSap[] = ["HOMOLOGACAO", "PRODUCAO"];
export const AGRUPAMENTOS: AgrupamentoPedidoSap[] = ["POR_ATENDIMENTO", "POR_CLIENTE"];

/** O que a tela vê */
export interface ConfigSapPublica {
  existe: boolean;
  ativo: boolean;
  ambiente: AmbienteSap;
  url_homologacao: string | null;
  url_producao: string | null;
  tempo_limite_segundos: number;
  usuario: string | null;
  senhaDefinida: boolean;
  bpl_padrao: number | null;
  projeto_padrao: string | null;
  /** itemCode das linhas do Pedido de Venda (Item PV) */
  item_padrao: string | null;
  /** itemCode das linhas do Pedido de Compra (Item PC) */
  item_pedido_compra: string | null;
  usage_convenio: number | null;
  usage_particular: number | null;
  vencimento_padrao_dias: number;
  agrupamento: AgrupamentoPedidoSap;
  prefixo_referencia: string;
  ultimo_teste_em: string | null;
  ultimo_teste_ok: boolean | null;
  ultimo_teste_mensagem: string | null;
  atualizado_por_nome: string | null;
  updatedAt: string | null;
}

/** Padrões de uma configuração ainda não salva (mesmos defaults do schema) */
export const CONFIG_SAP_VAZIA: ConfigSapPublica = {
  existe: false,
  ativo: false,
  ambiente: "HOMOLOGACAO",
  url_homologacao: null,
  url_producao: null,
  tempo_limite_segundos: 30,
  usuario: null,
  senhaDefinida: false,
  bpl_padrao: null,
  projeto_padrao: null,
  item_padrao: null,
  item_pedido_compra: null,
  usage_convenio: null,
  usage_particular: null,
  vencimento_padrao_dias: 30,
  agrupamento: "POR_CLIENTE",
  prefixo_referencia: "CALEIDO",
  ultimo_teste_em: null,
  ultimo_teste_ok: null,
  ultimo_teste_mensagem: null,
  atualizado_por_nome: null,
  updatedAt: null,
};

export function configPublica(c: IntegracaoSap | null): ConfigSapPublica {
  if (!c) return CONFIG_SAP_VAZIA;
  return {
    existe: true,
    ativo: c.ativo,
    ambiente: c.ambiente,
    url_homologacao: c.url_homologacao,
    url_producao: c.url_producao,
    tempo_limite_segundos: c.tempo_limite_segundos,
    usuario: c.usuario,
    senhaDefinida: !!c.senha_cifrada,
    bpl_padrao: c.bpl_padrao,
    projeto_padrao: c.projeto_padrao,
    item_padrao: c.item_padrao,
    item_pedido_compra: c.item_pedido_compra,
    usage_convenio: c.usage_convenio,
    usage_particular: c.usage_particular,
    vencimento_padrao_dias: c.vencimento_padrao_dias,
    agrupamento: c.agrupamento,
    prefixo_referencia: c.prefixo_referencia,
    ultimo_teste_em: c.ultimo_teste_em?.toISOString() ?? null,
    ultimo_teste_ok: c.ultimo_teste_ok,
    ultimo_teste_mensagem: c.ultimo_teste_mensagem,
    atualizado_por_nome: c.atualizado_por_nome,
    updatedAt: c.updatedAt.toISOString(),
  };
}

/**
 * Reduz o que foi colado ao endereço BASE da API. É comum colar o endereço do
 * Swagger ou o da própria rota de login (aconteceu em 29/11/2026: a URL salva
 * terminava em `/api/auth/Login` e o teste chamava `.../api/auth/Login/api/auth/Login`
 * → 404). Pura e usada na gravação e na leitura, então o valor já salvo errado
 * também funciona.
 */
export function urlBaseSap(url: string): string {
  let u = url.trim().replace(/\/+$/, "");
  for (const sufixo of [/\/swagger(\/.*)?$/i, /\/api\/auth\/login$/i, /\/api$/i]) {
    u = u.replace(sufixo, "").replace(/\/+$/, "");
  }
  return u;
}

/** Endereço completo do login — o que o teste de conexão chama */
export const urlLoginSap = (base: string): string => `${urlBaseSap(base)}/api/auth/Login`;

/** URL base da API no ambiente em uso, sem barra no fim */
export function urlDoAmbiente(c: Pick<IntegracaoSap, "ambiente" | "url_homologacao" | "url_producao">): string | null {
  const url = c.ambiente === "PRODUCAO" ? c.url_producao : c.url_homologacao;
  return url ? urlBaseSap(url) : null;
}

export class ErroConfigSap extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErroConfigSap";
  }
}

/** Campos já validados para gravar (só os que vieram no corpo) */
export interface EntradaConfigSap {
  ativo?: boolean;
  ambiente?: AmbienteSap;
  url_homologacao?: string | null;
  url_producao?: string | null;
  tempo_limite_segundos?: number;
  usuario?: string | null;
  /** texto novo da senha; ausente/vazio = manter */
  senha?: string;
  limparSenha?: boolean;
  bpl_padrao?: number | null;
  projeto_padrao?: string | null;
  item_padrao?: string | null;
  item_pedido_compra?: string | null;
  usage_convenio?: number | null;
  usage_particular?: number | null;
  vencimento_padrao_dias?: number;
  agrupamento?: AgrupamentoPedidoSap;
  prefixo_referencia?: string;
}

const texto = (v: unknown, rotulo: string, max: number): string | null | undefined => {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "string") throw new ErroConfigSap(`${rotulo}: valor inválido`);
  const t = v.trim();
  if (!t) return null;
  if (t.length > max) throw new ErroConfigSap(`${rotulo}: no máximo ${max} caracteres`);
  return t;
};

const inteiro = (v: unknown, rotulo: string, min: number, max: number): number | null | undefined => {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new ErroConfigSap(`${rotulo}: inteiro entre ${min} e ${max}`);
  return n;
};

/**
 * URL da API: só https, sem usuário/senha embutidos. A rota é chamada pelo
 * servidor, então aceitar qualquer endereço abriria porta para o servidor
 * fazer requisições a lugares internos (SSRF) — restringir ao formato
 * esperado reduz esse risco; só admins editam.
 */
const url = (v: unknown, rotulo: string): string | null | undefined => {
  const t = texto(v, rotulo, 300);
  if (t === undefined || t === null) return t;
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    throw new ErroConfigSap(`${rotulo}: endereço inválido`);
  }
  if (u.protocol !== "https:") throw new ErroConfigSap(`${rotulo}: use um endereço https://`);
  if (u.username || u.password) throw new ErroConfigSap(`${rotulo}: não inclua usuário ou senha no endereço`);
  if (u.search || u.hash) throw new ErroConfigSap(`${rotulo}: informe só o endereço base, sem ? ou #`);
  return urlBaseSap(u.toString());
};

export function lerEntradaConfigSap(body: Record<string, unknown>): EntradaConfigSap {
  const e: EntradaConfigSap = {};
  if (body.ativo !== undefined) e.ativo = body.ativo === true;
  if (body.ambiente !== undefined) {
    if (!AMBIENTES.includes(body.ambiente as AmbienteSap)) throw new ErroConfigSap("Ambiente inválido");
    e.ambiente = body.ambiente as AmbienteSap;
  }
  if (body.agrupamento !== undefined) {
    if (!AGRUPAMENTOS.includes(body.agrupamento as AgrupamentoPedidoSap)) throw new ErroConfigSap("Agrupamento inválido");
    e.agrupamento = body.agrupamento as AgrupamentoPedidoSap;
  }
  const uh = url(body.url_homologacao, "URL de homologação");
  if (uh !== undefined) e.url_homologacao = uh;
  const up = url(body.url_producao, "URL de produção");
  if (up !== undefined) e.url_producao = up;

  const tl = inteiro(body.tempo_limite_segundos, "Tempo limite (segundos)", 5, 120);
  if (tl !== undefined && tl !== null) e.tempo_limite_segundos = tl;
  const vd = inteiro(body.vencimento_padrao_dias, "Vencimento padrão (dias)", 0, 365);
  if (vd !== undefined && vd !== null) e.vencimento_padrao_dias = vd;

  const us = texto(body.usuario, "Usuário", 120);
  if (us !== undefined) e.usuario = us;
  if (typeof body.senha === "string" && body.senha !== "") {
    if (body.senha.length > 200) throw new ErroConfigSap("Senha: no máximo 200 caracteres");
    e.senha = body.senha; // sem trim: espaço pode fazer parte da senha
  }
  if (body.limparSenha === true) e.limparSenha = true;

  // Centros de custo NÃO são padrão da clínica (decisão de 29/11/2026):
  // costingCode = código externo 2 do convênio (ou do paciente, se particular);
  // costingCode2 = código externo do procedimento. As colunas
  // centro_custo_padrao/centro_custo_2_padrao seguem no banco, sem uso.
  for (const [campo, rotulo] of [
    ["projeto_padrao", "Projeto padrão"],
    ["item_padrao", "Item PV"],
    ["item_pedido_compra", "Item PC"],
  ] as const) {
    const v = texto(body[campo], rotulo, TAMANHO_MAX_CODIGO_SAP);
    if (v !== undefined) e[campo] = v;
  }
  const bpl = inteiro(body.bpl_padrao, "Filial SAP padrão (BPL)", 0, 2_147_483_647);
  if (bpl !== undefined) e.bpl_padrao = bpl;
  const uc = inteiro(body.usage_convenio, "Utilização (convênio)", 0, 2_147_483_647);
  if (uc !== undefined) e.usage_convenio = uc;
  const upart = inteiro(body.usage_particular, "Utilização (particular)", 0, 2_147_483_647);
  if (upart !== undefined) e.usage_particular = upart;

  if (body.prefixo_referencia !== undefined) {
    const p = texto(body.prefixo_referencia, "Prefixo de referência", 20);
    if (!p) throw new ErroConfigSap("Prefixo de referência: obrigatório");
    if (!/^[A-Za-z0-9_-]+$/.test(p)) throw new ErroConfigSap("Prefixo de referência: só letras, números, - e _");
    e.prefixo_referencia = p;
  }
  return e;
}
