import { prisma } from "@/lib/prisma";

// Valor do atendimento PARTICULAR (decisão de 26/12/2026).
//
// Antes o valor era digitado no agendamento, livre e opcional. Agora ele vem
// da Tabela de Valores do paciente (aba do prontuário) e é obrigatório: sem o
// procedimento na tabela, o agendamento particular é recusado com o caminho
// para corrigir.
//
// O valor encontrado é GRAVADO em `agendamento.valor_particular` no momento da
// marcação. É esse campo que todo o resto já lê (Financeiro, Pedido de Venda,
// relatórios, carimbo do valor cobrado) — e é ele que faz "mudar a tabela não
// mexe no que já foi marcado": só agendamento criado ou editado depois da
// mudança pega o valor novo.

export const CODIGO_SEM_VALOR_TABELA = "SEM_VALOR_TABELA_PACIENTE";

export type ResultadoValorParticular =
  | { ok: true; valor: number }
  | { ok: false; erro: string; codigo: string };

/** Valor ativo do procedimento na tabela do paciente, ou null */
export async function valorDaTabelaDoPaciente(
  tenantId: string,
  pacienteId: string,
  procedimentoId: string
): Promise<number | null> {
  const linha = await prisma.pacienteTabelaValor.findFirst({
    where: { tenantId, pacienteId, procedimentoId, ativo: true },
    select: { valor: true },
  });
  if (!linha) return null;
  const n = Number(linha.valor);
  return Number.isFinite(n) ? n : null;
}

/**
 * Valor que o agendamento particular vai gravar. Recusa sem procedimento
 * (não há o que procurar na tabela) e com procedimento fora da tabela.
 */
export async function resolverValorParticular(args: {
  tenantId: string;
  pacienteId: string;
  procedimentoId: string | null | undefined;
}): Promise<ResultadoValorParticular> {
  if (!args.procedimentoId) {
    return {
      ok: false,
      codigo: CODIGO_SEM_VALOR_TABELA,
      erro: "Atendimento particular precisa de procedimento: o valor vem da Tabela de Valores do paciente.",
    };
  }
  const valor = await valorDaTabelaDoPaciente(args.tenantId, args.pacienteId, args.procedimentoId);
  if (valor === null) {
    return {
      ok: false,
      codigo: CODIGO_SEM_VALOR_TABELA,
      erro: "Este procedimento não está na Tabela de Valores do paciente. Cadastre o valor no prontuário (aba Tabela de Valores) antes de agendar.",
    };
  }
  return { ok: true, valor };
}

/**
 * O paciente não tem convênio nenhum (nem o legado `convenioId`, nem
 * `PacienteConvenio`): todo atendimento dele é particular, venha o que vier
 * no corpo da requisição.
 */
export async function pacienteSemConvenio(tenantId: string, pacienteId: string): Promise<boolean> {
  const p = await prisma.paciente.findFirst({
    where: { id: pacienteId, tenantId },
    select: { convenioId: true, _count: { select: { convenios: true } } },
  });
  return !!p && !p.convenioId && p._count.convenios === 0;
}

/**
 * Lê a escolha "particular" do corpo. Cliente novo manda `particular`; cliente
 * antigo (aba aberta antes do deploy) manda `valor_particular` — preenchido
 * vale como particular. O valor digitado é ignorado: quem decide é a tabela.
 * `undefined` = o corpo não falou de particular (ex.: só mudança de status).
 */
export function particularDoCorpo(body: Record<string, unknown>): boolean | undefined {
  if (typeof body.particular === "boolean") return body.particular;
  if (body.valor_particular === undefined) return undefined;
  const v = body.valor_particular;
  return !(v === null || v === "");
}
