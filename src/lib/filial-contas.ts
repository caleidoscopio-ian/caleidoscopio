import type { Prisma } from "@prisma/client";

// Contas bancárias da filial (26/12/2026). Várias por filial, os quatro campos
// obrigatórios em cada uma. Salvas junto com a filial: o corpo traz a lista
// inteira (`contas`) e o servidor sincroniza — atualiza as que vieram com id,
// cria as novas e DESATIVA as que saíram da lista (nunca apaga).

export const LIMITES_CONTA = { banco: 50, agencia: 20, conta: 30, nome_conta: 100 } as const;

/** Banco é o NOME (vai assim no Pedido de Venda ao SAP): "Itaú", nunca "341" */
export const MSG_BANCO_SEM_NUMERO = "Informe só o nome do banco (ex.: Itaú), sem número";
export const bancoTemNumero = (banco: string) => /\d/.test(banco);

const ROTULOS: Record<keyof typeof LIMITES_CONTA, string> = {
  banco: "Banco",
  agencia: "Agência",
  conta: "Conta",
  nome_conta: "Nome da conta",
};

export interface ContaLida {
  id: string | null;
  banco: string;
  agencia: string;
  conta: string;
  nome_conta: string;
}

export class ErroContaBancaria extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ErroContaBancaria";
  }
}

/**
 * Lê `body.contas`. `undefined` = o corpo não falou de contas (não mexe).
 * Linha toda em branco é ignorada; linha pela metade é recusada — ou preenche
 * os quatro campos, ou não preenche nada.
 */
export function lerContasBancarias(bruto: unknown): ContaLida[] | undefined {
  if (bruto === undefined) return undefined;
  if (!Array.isArray(bruto)) throw new ErroContaBancaria("Contas bancárias: formato inválido");
  if (bruto.length > 30) throw new ErroContaBancaria("No máximo 30 contas por filial");

  const contas: ContaLida[] = [];
  bruto.forEach((item, i) => {
    if (!item || typeof item !== "object") throw new ErroContaBancaria(`Conta ${i + 1}: formato inválido`);
    const r = item as Record<string, unknown>;
    const valores = {} as Record<keyof typeof LIMITES_CONTA, string>;
    for (const campo of Object.keys(LIMITES_CONTA) as (keyof typeof LIMITES_CONTA)[]) {
      const v = r[campo];
      valores[campo] = typeof v === "string" || typeof v === "number" ? String(v).trim() : "";
    }
    const preenchidos = Object.values(valores).filter((v) => v !== "").length;
    if (preenchidos === 0) return; // linha em branco
    for (const campo of Object.keys(LIMITES_CONTA) as (keyof typeof LIMITES_CONTA)[]) {
      if (valores[campo] === "")
        throw new ErroContaBancaria(`Conta ${i + 1}: preencha Banco, Agência, Conta e Nome da conta (ou remova a conta)`);
      if (valores[campo].length > LIMITES_CONTA[campo])
        throw new ErroContaBancaria(`Conta ${i + 1}: ${ROTULOS[campo]} com no máximo ${LIMITES_CONTA[campo]} caracteres`);
    }
    if (bancoTemNumero(valores.banco)) throw new ErroContaBancaria(`Conta ${i + 1}: ${MSG_BANCO_SEM_NUMERO}`);
    contas.push({ id: typeof r.id === "string" && r.id ? r.id : null, ...valores });
  });
  return contas;
}

/**
 * Aplica a lista na filial, dentro da transação de quem chama. Id que não é
 * uma conta ATIVA desta filial é recusado — nunca reaproveitar conta de outra
 * filial ou clínica.
 */
export async function sincronizarContas(
  tx: Prisma.TransactionClient,
  tenantId: string,
  filialId: string,
  contas: ContaLida[]
): Promise<void> {
  const atuais = await tx.filialContaBancaria.findMany({
    where: { tenantId, filialId, ativo: true },
    select: { id: true, banco: true, agencia: true, conta: true, nome_conta: true },
  });
  const porId = new Map(atuais.map((c) => [c.id, c]));
  const mantidas = new Set<string>();

  for (const c of contas) {
    const dados = { banco: c.banco, agencia: c.agencia, conta: c.conta, nome_conta: c.nome_conta };
    if (c.id) {
      const atual = porId.get(c.id);
      if (!atual) throw new ErroContaBancaria("Conta bancária não encontrada nesta filial. Recarregue a tela.");
      mantidas.add(c.id);
      const mudou = (Object.keys(dados) as (keyof typeof dados)[]).some((k) => dados[k] !== atual[k]);
      if (mudou) await tx.filialContaBancaria.update({ where: { id: c.id }, data: dados });
    } else {
      await tx.filialContaBancaria.create({ data: { tenantId, filialId, ...dados } });
    }
  }

  const removidas = atuais.filter((c) => !mantidas.has(c.id)).map((c) => c.id);
  if (removidas.length > 0) {
    await tx.filialContaBancaria.updateMany({
      where: { tenantId, filialId, id: { in: removidas } },
      data: { ativo: false },
    });
  }
}

/** Include das contas ativas nas respostas de filial */
export const INCLUDE_CONTAS = {
  where: { ativo: true },
  orderBy: { createdAt: "asc" as const },
  select: { id: true, banco: true, agencia: true, conta: true, nome_conta: true },
} satisfies Prisma.Filial$contasBancariasArgs;
