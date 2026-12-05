import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { registrarErroApi } from "@/lib/erro-prisma";

/**
 * Filial "Matriz" (decisão de 05/12/2026).
 *
 * Toda clínica tem pelo menos uma unidade: sem nenhuma filial a agenda
 * travava (o formulário exige filial) e o BPL do SAP, que vem da filial do
 * atendimento, não teria de onde sair. Por isso:
 *
 * - Clínica SEM NENHUMA filial ganha a "Matriz" no primeiro acesso
 *   (`garantirMatriz`). Nome editável depois — a clínica pode chamar de
 *   "Espaço Singular Matriz", "Sede"...
 * - Clínica que já tem filiais NÃO ganha nada sozinha: quem sabe qual unidade
 *   é a sede marca pela tela (`definirMatriz`).
 * - No máximo UMA matriz por clínica, garantido no banco: `matriz_chave` é
 *   `@unique` e vale o tenantId só na matriz (null nas demais).
 * - A matriz não pode ser excluída nem desativada (rotas de filiais conferem).
 */

export const NOME_MATRIZ_PADRAO = "Matriz";

const ehUnicoViolado = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/**
 * Cria a Matriz se a clínica não tem NENHUMA filial (ativa ou não). Idempotente
 * e à prova de duas sessões ao mesmo tempo (a segunda bate no índice único e
 * desiste). Nunca derruba quem chamou: falha vira log.
 */
export async function garantirMatriz(tenantId: string): Promise<void> {
  try {
    const existe = await prisma.filial.count({ where: { tenantId } });
    if (existe > 0) return;
    await prisma.filial.create({
      data: { tenantId, nome: NOME_MATRIZ_PADRAO, ativo: true, matriz: true, matriz_chave: tenantId },
    });
  } catch (e) {
    if (ehUnicoViolado(e)) return; // outra sessão criou no mesmo instante
    registrarErroApi({ rota: "garantirMatriz", acao: "criar", tenantId }, e);
  }
}

export class ErroMatriz extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = "ErroMatriz";
  }
}

/** Torna `filialId` a matriz da clínica (e a anterior deixa de ser), numa transação. */
export async function definirMatriz(tenantId: string, filialId: string): Promise<void> {
  const alvo = await prisma.filial.findFirst({ where: { id: filialId, tenantId }, select: { id: true, ativo: true, matriz: true } });
  if (!alvo) throw new ErroMatriz("Filial não encontrada", 404);
  if (!alvo.ativo) throw new ErroMatriz("Ative a filial antes de defini-la como matriz.");
  if (alvo.matriz) return;
  await prisma.$transaction([
    // tenant-ok: filtrado por tenantId
    prisma.filial.updateMany({ where: { tenantId, matriz: true }, data: { matriz: false, matriz_chave: null } }),
    // tenant-ok: alvo validado acima contra o tenant
    prisma.filial.update({ where: { id: alvo.id }, data: { matriz: true, matriz_chave: tenantId } }),
  ]);
}
