"use client";

import { Plus, Trash2 } from "lucide-react";
import { useFieldArray, type Control, type FieldValues } from "react-hook-form";
import { z } from "zod";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { MSG_BANCO_SEM_NUMERO, bancoTemNumero } from "@/lib/filial-contas";

/**
 * Contas bancárias da filial (26/12/2026). Uma peça só para "Nova filial" e
 * "Editar filial". Várias contas; em cada uma os quatro campos são
 * obrigatórios — ou preenche tudo, ou não preenche nada (linha em branco é
 * descartada ao salvar). O servidor confere de novo (@/lib/filial-contas).
 */

export interface ContaForm {
  id?: string;
  banco: string;
  agencia: string;
  conta: string;
  nome_conta: string;
}

const CAMPOS: { nome: keyof Omit<ContaForm, "id">; rotulo: string; placeholder: string; max: number }[] = [
  { nome: "banco", rotulo: "Banco", placeholder: "Ex.: Itaú", max: 50 },
  { nome: "agencia", rotulo: "Agência", placeholder: "Ex.: 1234-5", max: 20 },
  { nome: "conta", rotulo: "Conta", placeholder: "Ex.: 12345-6", max: 30 },
  { nome: "nome_conta", rotulo: "Nome da conta", placeholder: "Titular da conta", max: 100 },
];

const contaSchema = z
  .object({
    id: z.string().optional(),
    banco: z.string().max(50, "No máximo 50 caracteres"),
    agencia: z.string().max(20, "No máximo 20 caracteres"),
    conta: z.string().max(30, "No máximo 30 caracteres"),
    nome_conta: z.string().max(100, "No máximo 100 caracteres"),
  })
  .superRefine((c, ctx) => {
    const vazios = CAMPOS.filter((f) => c[f.nome].trim() === "");
    // tudo em branco = linha descartada; pela metade = marca o que falta
    if (vazios.length === 0 || vazios.length === CAMPOS.length) return;
    for (const f of vazios) ctx.addIssue({ code: "custom", path: [f.nome], message: "Obrigatório" });
  })
  // o nome vai no Pedido de Venda ao SAP: número do banco não
  .refine((c) => !bancoTemNumero(c.banco), { path: ["banco"], message: MSG_BANCO_SEM_NUMERO });

/** Campo `contas` do schema dos dois formulários */
export const contasSchema = z.array(contaSchema);

/** Contas gravadas → valores do formulário */
export function contasIniciais(
  contas?: { id: string; banco: string; agencia: string; conta: string; nome_conta: string }[] | null
): ContaForm[] {
  return (contas ?? []).map((c) => ({ id: c.id, banco: c.banco, agencia: c.agencia, conta: c.conta, nome_conta: c.nome_conta }));
}

/** Descarta linhas em branco antes de enviar */
export function contasParaEnvio(contas: ContaForm[] | undefined): ContaForm[] {
  return (contas ?? []).filter((c) => CAMPOS.some((f) => c[f.nome].trim() !== ""));
}

type ComContas = { contas: ContaForm[] };

export function SecaoDadosBancarios<T extends FieldValues & ComContas>({ control }: { control: Control<T> }) {
  // O formulário de cada diálogo tem outros campos; aqui só interessa `contas`
  const ctrl = control as unknown as Control<ComContas>;
  const { fields, append, remove } = useFieldArray({ control: ctrl, name: "contas", keyName: "chave" });

  return (
    <section className="space-y-3 pt-1">
      <h3 className="text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase">Dados bancários</h3>

      {fields.map((linha, i) => (
        <div key={linha.chave} className="space-y-3">
          {fields.length > 1 && i > 0 && <div className="border-t border-hairline" />}
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-ink-2">Conta {i + 1}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 text-ink-3 hover:text-danger-ink"
              onClick={() => remove(i)}
              aria-label={`Remover conta ${i + 1}`}
            >
              <Trash2 className="mr-1 h-4 w-4" />
              Remover
            </Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {CAMPOS.map((c) => (
              <FormField
                key={c.nome}
                control={ctrl}
                name={`contas.${i}.${c.nome}`}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{c.rotulo}</FormLabel>
                    <FormControl>
                      <Input maxLength={c.max} placeholder={c.placeholder} {...field} value={field.value ?? ""} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ))}
          </div>
        </div>
      ))}

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => append({ banco: "", agencia: "", conta: "", nome_conta: "" })}
      >
        <Plus className="mr-1 h-4 w-4" />
        Adicionar conta
      </Button>
    </section>
  );
}
