/**
 * Códigos de identificação no SAP nos cadastros (Módulo 30, Fase 1).
 *
 * Todos opcionais. Regras comuns às rotas de pacientes, convênios,
 * procedimentos, profissionais e filiais:
 *
 * - `undefined` = o campo não veio na requisição (edição parcial: não mexe);
 *   `null` = limpar; texto = gravar, sem espaços nas pontas.
 * - Código que identifica um parceiro no SAP (cliente ou fornecedor) não pode
 *   repetir dentro da clínica — dois pacientes com o mesmo `cardCode` fariam o
 *   faturamento de um sair no nome do outro. Item (procedimento) e filial
 *   PODEM repetir: vários procedimentos podem usar o mesmo item genérico e
 *   duas unidades podem faturar pela mesma filial do SAP (perguntas 3 e 4).
 */

export const TAMANHO_MAX_CODIGO_SAP = 50;

export class ErroCodigoSap extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErroCodigoSap";
  }
}

/** Lê um código-texto do corpo. Lança `ErroCodigoSap` se for inválido. */
export function lerCodigoSap(
  valor: unknown,
  rotulo: string,
  max: number = TAMANHO_MAX_CODIGO_SAP
): string | null | undefined {
  if (valor === undefined) return undefined;
  if (valor === null) return null;
  if (typeof valor !== "string" && typeof valor !== "number") {
    throw new ErroCodigoSap(`${rotulo}: valor inválido`);
  }
  const texto = String(valor).trim();
  if (texto === "") return null;
  if (texto.length > max) {
    throw new ErroCodigoSap(`${rotulo}: no máximo ${max} caracteres`);
  }
  return texto;
}

/** Lê o número da filial no SAP (`bpL_IDAssignedToInvoice`, inteiro). */
export function lerBplSap(valor: unknown): number | null | undefined {
  if (valor === undefined) return undefined;
  if (valor === null || valor === "") return null;
  const n = Number(valor);
  if (!Number.isInteger(n) || n < 0 || n > 2_147_483_647) {
    throw new ErroCodigoSap("Filial no SAP (BPL): informe um número inteiro");
  }
  return n;
}

/**
 * Lê vários códigos de uma vez e devolve só os que vieram (para espalhar no
 * `data` do Prisma). Ex.: `lerCodigosSap(body, { codigo_externo_1: "Código Externo 1" })`.
 */
export function lerCodigosSap<K extends string>(
  body: Record<string, unknown>,
  campos: Record<K, string>
): Partial<Record<K, string | null>> {
  const saida: Partial<Record<K, string | null>> = {};
  for (const [campo, rotulo] of Object.entries(campos) as [K, string][]) {
    const v = lerCodigoSap(body[campo], rotulo);
    if (v !== undefined) saida[campo] = v;
  }
  return saida;
}
