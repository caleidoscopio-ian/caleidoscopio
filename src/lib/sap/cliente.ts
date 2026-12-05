import { urlBaseSap, urlLoginSap } from "@/lib/sap/config";

/**
 * Cliente da API ServiceSAP (Módulo 30).
 *
 * Por enquanto só o login — usado pelo "Testar conexão" de /configuracoes.
 * A Fase 2 acrescenta pedidos de venda/compra e conciliação aqui, seguindo o
 * plano (`.claude/plans/MODULO-30-INTEGRACAO-SAP.md` §4 e §6): nunca repetir
 * POST de pedido sozinho; timeout vira estado INCERTO, não erro.
 *
 * Nunca logar usuário, senha ou token. O `diagnostico` devolvido à tela
 * mascara a senha e o token — mostra só o tamanho.
 */

/** O que foi enviado e o que voltou, para conferir na tela (sem segredo) */
export interface DiagnosticoSap {
  requisicao: {
    metodo: string;
    url: string;
    cabecalhos: Record<string, string>;
    /** login: { usuario, senha mascarada } · pedido: o payload enviado */
    corpo: unknown;
  };
  resposta: {
    status: number | null;
    statusTexto: string | null;
    tipoConteudo: string | null;
    duracaoMs: number;
    /** corpo como veio (até 2.000 caracteres), com token mascarado */
    corpo: string | null;
  };
}

export type ResultadoLoginSap = (
  | { ok: true; token: string; expiraEm: Date }
  | { ok: false; tipo: "credenciais" | "resposta" | "indisponivel"; mensagem: string; status?: number }
) & { diagnostico: DiagnosticoSap };

const mascarar = (valor: string) => `•••• (${valor.length} caracteres)`;

/** Troca o valor de qualquer campo "token" do corpo por uma máscara */
function corpoSemSegredo(texto: string): string {
  return texto
    .replace(/("token"\s*:\s*")([^"]*)(")/gi, (_, a: string, v: string, c: string) => `${a}${mascarar(v)}${c}`)
    .slice(0, 2000);
}

/** `ProblemDetails` (login) ou `ErrorResponse` (demais rotas) → texto legível */
function mensagemDoErro(corpo: unknown): string | null {
  if (!corpo || typeof corpo !== "object") return null;
  const c = corpo as Record<string, unknown>;
  const partes = [c.title, c.detail, c.message].filter((v): v is string => typeof v === "string" && v.trim() !== "");
  return partes.length ? partes.join(" — ").slice(0, 300) : null;
}

export async function loginSap(args: {
  urlBase: string;
  usuario: string;
  senha: string;
  tempoLimiteMs: number;
}): Promise<ResultadoLoginSap> {
  const url = urlLoginSap(args.urlBase);
  // Mesmo Accept que o Swagger manda (text/plain), aceitando JSON também
  const cabecalhos = { "Content-Type": "application/json", Accept: "text/plain, application/json" };
  const diagnostico: DiagnosticoSap = {
    requisicao: {
      metodo: "POST",
      url,
      cabecalhos,
      corpo: { usuario: args.usuario, senha: mascarar(args.senha) },
    },
    resposta: { status: null, statusTexto: null, tipoConteudo: null, duracaoMs: 0, corpo: null },
  };

  const inicio = Date.now();
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: cabecalhos,
      body: JSON.stringify({ usuario: args.usuario, senha: args.senha }),
      signal: AbortSignal.timeout(args.tempoLimiteMs),
      cache: "no-store",
    });
  } catch (e) {
    diagnostico.resposta.duracaoMs = Date.now() - inicio;
    const tempo = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    diagnostico.resposta.corpo = e instanceof Error ? `(sem resposta: ${e.name})` : "(sem resposta)";
    return {
      ok: false,
      tipo: "indisponivel",
      mensagem: tempo
        ? `O SAP não respondeu em ${Math.round(args.tempoLimiteMs / 1000)} segundos.`
        : "Não foi possível alcançar o endereço da API. Confira a URL e se o serviço está no ar.",
      diagnostico,
    };
  }

  // Lê como texto: com Accept text/plain o corpo pode vir sem content-type JSON
  const texto = await res.text().catch(() => "");
  diagnostico.resposta = {
    status: res.status,
    statusTexto: res.statusText || null,
    tipoConteudo: res.headers.get("content-type"),
    duracaoMs: Date.now() - inicio,
    corpo: texto ? corpoSemSegredo(texto) : null,
  };
  let corpo: unknown = null;
  try {
    corpo = texto ? JSON.parse(texto) : null;
  } catch {
    corpo = null;
  }

  if (res.status === 401 || res.status === 400) {
    return {
      ok: false,
      tipo: "credenciais",
      status: res.status,
      mensagem: `O SAP recusou o login (${res.status}). ${mensagemDoErro(corpo) ?? "Confira usuário e senha."}`,
      diagnostico,
    };
  }
  if (res.status === 404) {
    return {
      ok: false,
      tipo: "resposta",
      status: 404,
      mensagem: `Endereço não encontrado (404) em ${url}. Confira a URL base: deve terminar em /service-sap, sem /api nem /swagger.`,
      diagnostico,
    };
  }
  if (!res.ok) {
    return {
      ok: false,
      tipo: "resposta",
      status: res.status,
      mensagem: `O SAP respondeu com erro ${res.status}. ${mensagemDoErro(corpo) ?? ""}`.trim(),
      diagnostico,
    };
  }

  const c = (corpo ?? {}) as { token?: unknown; expiresAtUtc?: unknown };
  const expira = typeof c.expiresAtUtc === "string" ? new Date(c.expiresAtUtc) : null;
  if (typeof c.token !== "string" || !c.token || !expira || isNaN(expira.getTime())) {
    return {
      ok: false,
      tipo: "resposta",
      status: res.status,
      mensagem: "O SAP respondeu, mas sem token ou validade no formato esperado (veja o corpo da resposta abaixo).",
      diagnostico,
    };
  }
  return { ok: true, token: c.token, expiraEm: expira, diagnostico };
}

export type ResultadoEnvioSap = (
  | { ok: true; docNum: string }
  | {
      ok: false;
      /**
       * auth     = 401, token recusado (seguro repetir após novo login)
       * recusado = 400/422, o SAP validou e não criou
       * incerto  = sem resposta / 5xx: o pedido PODE ter sido criado — nunca repetir sozinho
       * resposta = outra resposta inesperada
       */
      tipo: "auth" | "recusado" | "incerto" | "resposta";
      mensagem: string;
    }
) & { diagnostico: DiagnosticoSap };

export type ResultadoStatusSap = (
  | { ok: true; docNum: string; cancelado: boolean | null; status: string | null }
  | {
      ok: false;
      /** auth = 401 (relogar e repetir) · nao_encontrado = 404 · indisponivel = rede/5xx após as tentativas */
      tipo: "auth" | "nao_encontrado" | "indisponivel" | "resposta";
      mensagem: string;
    }
) & { diagnostico: DiagnosticoSap };

const TENTATIVAS_GET = 2;

/**
 * Status de um pedido no SAP (Gerar Conciliação):
 *   PV → GET /api/ConciliationFinance/Orders/{docNum}
 *   PC → GET /api/ConciliationFinance/PurchaseOrders/{docNum}
 * Resposta `{ docNum, cancelado, status }`; `status` é texto livre (gravar cru).
 * GET é leitura: repetir uma vez em falha de rede/5xx é seguro (ao contrário do POST).
 */
export async function consultarStatusSap(args: {
  urlBase: string;
  tipo: "PV" | "PC";
  token: string;
  docNum: number;
  tempoLimiteMs: number;
}): Promise<ResultadoStatusSap> {
  const url = `${urlBaseSap(args.urlBase)}/api/ConciliationFinance/${args.tipo === "PV" ? "Orders" : "PurchaseOrders"}/${args.docNum}`;
  const cabecalhos = { Accept: "text/plain, application/json", Authorization: `Bearer ${args.token}` };
  const diagnostico: DiagnosticoSap = {
    requisicao: {
      metodo: "GET",
      url,
      cabecalhos: { ...cabecalhos, Authorization: `Bearer ${mascarar(args.token)}` },
      corpo: null,
    },
    resposta: { status: null, statusTexto: null, tipoConteudo: null, duracaoMs: 0, corpo: null },
  };

  let res: Response | null = null;
  const inicio = Date.now();
  for (let tentativa = 1; tentativa <= TENTATIVAS_GET; tentativa++) {
    try {
      res = await fetch(url, {
        method: "GET",
        headers: cabecalhos,
        signal: AbortSignal.timeout(args.tempoLimiteMs),
        cache: "no-store",
      });
      if (res.status < 500) break;
    } catch (e) {
      res = null;
      diagnostico.resposta.corpo = e instanceof Error ? `(sem resposta: ${e.name})` : "(sem resposta)";
    }
  }
  diagnostico.resposta.duracaoMs = Date.now() - inicio;
  if (!res) {
    return { ok: false, tipo: "indisponivel", mensagem: "O SAP não respondeu à consulta.", diagnostico };
  }

  const texto = await res.text().catch(() => "");
  diagnostico.resposta = {
    status: res.status,
    statusTexto: res.statusText || null,
    tipoConteudo: res.headers.get("content-type"),
    duracaoMs: Date.now() - inicio,
    corpo: texto ? corpoSemSegredo(texto) : null,
  };
  let corpo: unknown = null;
  try {
    corpo = texto ? JSON.parse(texto) : null;
  } catch {
    corpo = null;
  }

  if (res.status === 401) return { ok: false, tipo: "auth", mensagem: "O SAP recusou o token (401).", diagnostico };
  if (res.status === 404) {
    return {
      ok: false,
      tipo: "nao_encontrado",
      mensagem: `Pedido ${args.docNum} não encontrado no SAP${args.tipo === "PV" ? " (Pedido de Venda)" : " (Pedido de Compra)"}.`,
      diagnostico,
    };
  }
  if (res.status >= 500) {
    // Medido em 29/11/2026: docNum inexistente NÃO dá o 404 do Swagger — vem
    // 502 {"error":true,"message":"Resposta inválida do SAP."}. Então 5xx aqui
    // pode ser "não existe" ou "SAP fora do ar"; a mensagem diz as duas coisas.
    const c = (corpo ?? {}) as Record<string, unknown>;
    const detalhe = typeof c.message === "string" ? ` (${c.message.slice(0, 200)})` : "";
    return {
      ok: false,
      tipo: "indisponivel",
      mensagem: `O SAP respondeu com erro ${res.status}${detalhe}. Pode ser que o pedido ${args.docNum} não exista neste ambiente, ou que o SAP esteja instável — confira o número.`,
      diagnostico,
    };
  }
  if (!res.ok) {
    return {
      ok: false,
      tipo: "resposta",
      mensagem: `Resposta inesperada do SAP (${res.status}). ${mensagemDoErro(corpo) ?? ""}`.trim(),
      diagnostico,
    };
  }

  const c = (corpo ?? {}) as { docNum?: unknown; cancelado?: unknown; status?: unknown };
  return {
    ok: true,
    docNum: c.docNum !== undefined && c.docNum !== null ? String(c.docNum) : String(args.docNum),
    cancelado: typeof c.cancelado === "boolean" ? c.cancelado : null,
    status: typeof c.status === "string" ? c.status : null,
    diagnostico,
  };
}

/** POST de Pedido de Venda (`/api/Orders`) ou de Compra (`/api/PurchaseOrders`) */
export async function enviarPedidoSap(args: {
  urlBase: string;
  tipo: "PV" | "PC";
  token: string;
  payload: unknown;
  tempoLimiteMs: number;
}): Promise<ResultadoEnvioSap> {
  const url = `${urlBaseSap(args.urlBase)}/api/${args.tipo === "PV" ? "Orders" : "PurchaseOrders"}`;
  const cabecalhos = {
    "Content-Type": "application/json",
    Accept: "text/plain, application/json",
    Authorization: `Bearer ${args.token}`,
  };
  const diagnostico: DiagnosticoSap = {
    requisicao: {
      metodo: "POST",
      url,
      cabecalhos: { ...cabecalhos, Authorization: `Bearer ${mascarar(args.token)}` },
      corpo: args.payload as Record<string, string>,
    },
    resposta: { status: null, statusTexto: null, tipoConteudo: null, duracaoMs: 0, corpo: null },
  };

  const inicio = Date.now();
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: cabecalhos,
      body: JSON.stringify(args.payload),
      signal: AbortSignal.timeout(args.tempoLimiteMs),
      cache: "no-store",
    });
  } catch (e) {
    diagnostico.resposta.duracaoMs = Date.now() - inicio;
    diagnostico.resposta.corpo = e instanceof Error ? `(sem resposta: ${e.name})` : "(sem resposta)";
    return {
      ok: false,
      tipo: "incerto",
      mensagem:
        "O SAP não respondeu. O pedido PODE ter sido criado — confira no SAP pelo campo comments antes de enviar de novo.",
      diagnostico,
    };
  }

  const texto = await res.text().catch(() => "");
  diagnostico.resposta = {
    status: res.status,
    statusTexto: res.statusText || null,
    tipoConteudo: res.headers.get("content-type"),
    duracaoMs: Date.now() - inicio,
    corpo: texto ? corpoSemSegredo(texto) : null,
  };
  let corpo: unknown = null;
  try {
    corpo = texto ? JSON.parse(texto) : null;
  } catch {
    corpo = null;
  }

  if (res.status === 401) {
    return { ok: false, tipo: "auth", mensagem: "O SAP recusou o token (401).", diagnostico };
  }
  if (res.status === 400 || res.status === 422) {
    const c = (corpo ?? {}) as Record<string, unknown>;
    const detalhe = [c.error, c.message, mensagemDoErro(corpo)].find((v): v is string => typeof v === "string" && v.trim() !== "");
    return {
      ok: false,
      tipo: "recusado",
      mensagem: `O SAP recusou o pedido (${res.status})${detalhe ? `: ${detalhe.slice(0, 300)}` : "."}`,
      diagnostico,
    };
  }
  if (res.status >= 500) {
    return {
      ok: false,
      tipo: "incerto",
      mensagem: `O SAP respondeu com erro ${res.status}. O pedido PODE ter sido criado — confira no SAP antes de enviar de novo.`,
      diagnostico,
    };
  }
  if (!res.ok) {
    return { ok: false, tipo: "resposta", mensagem: `Resposta inesperada do SAP (${res.status}).`, diagnostico };
  }

  const docNum = (corpo as { docNum?: unknown } | null)?.docNum;
  if (typeof docNum !== "number" && typeof docNum !== "string") {
    return {
      ok: false,
      tipo: "incerto",
      mensagem: "O SAP respondeu sucesso, mas sem docNum. Confira no SAP pelo campo comments.",
      diagnostico,
    };
  }
  return { ok: true, docNum: String(docNum), diagnostico };
}
