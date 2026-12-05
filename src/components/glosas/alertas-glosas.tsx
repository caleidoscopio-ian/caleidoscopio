"use client";

import { AlertTriangle, ArrowRight, CalendarClock, Link2 } from "lucide-react";
import { formatBRL } from "@/lib/preco-procedimento";
import { ActionButton } from "@/components/kit";
import { cn } from "@/lib/utils";
import type { GlosaAlertas, SituacaoGlosa } from "@/types/glosa";

/**
 * Alertas que impedem a glosa de passar batida: prazo de recurso vencido ou
 * vencendo, e glosa sem atendimento vinculado. Contam a clínica inteira (não
 * o período da tela) — um prazo vencendo não deixa de existir porque a glosa
 * é de três meses atrás.
 */
export function AlertasGlosas({
  alertas,
  onVer,
}: {
  alertas: GlosaAlertas;
  onVer: (situacao: SituacaoGlosa) => void;
}) {
  const itens: {
    situacao: SituacaoGlosa;
    qtd: number;
    valor: number;
    titulo: string;
    texto: string;
    icone: React.ReactNode;
    tom: string;
  }[] = [
    {
      situacao: "vencidas",
      qtd: alertas.vencidas_qtd,
      valor: alertas.vencidas_valor,
      titulo: `${formatBRL(alertas.vencidas_valor)} com prazo de recurso vencido`,
      texto: `${alertas.vencidas_qtd} ${alertas.vencidas_qtd === 1 ? "glosa pendente passou" : "glosas pendentes passaram"} do prazo. Confira se ainda há como recorrer ou registre como acatada.`,
      icone: <AlertTriangle />,
      tom: "border-danger/40 bg-danger-soft text-danger-ink",
    },
    {
      situacao: "vencendo",
      qtd: alertas.vencendo_qtd,
      valor: alertas.vencendo_valor,
      titulo: `${formatBRL(alertas.vencendo_valor)} vencem nos próximos 7 dias`,
      texto: `${alertas.vencendo_qtd} ${alertas.vencendo_qtd === 1 ? "glosa pendente precisa" : "glosas pendentes precisam"} de recurso até o fim do prazo.`,
      icone: <CalendarClock />,
      tom: "border-warning/40 bg-warning-soft text-warning-ink",
    },
    {
      situacao: "sem_vinculo",
      qtd: alertas.sem_vinculo_qtd,
      valor: alertas.sem_vinculo_valor,
      titulo: `${formatBRL(alertas.sem_vinculo_valor)} em glosas sem atendimento vinculado`,
      texto: `${alertas.sem_vinculo_qtd} ${alertas.sem_vinculo_qtd === 1 ? "guia glosada não casou" : "guias glosadas não casaram"} com um atendimento. Vincule para recorrer com os dados certos.`,
      icone: <Link2 />,
      tom: "border-violet/30 bg-violet-soft text-violet-ink",
    },
  ];

  const ativos = itens.filter((i) => i.qtd > 0);
  if (ativos.length === 0) return null;

  return (
    <div className="space-y-2.5">
      {ativos.map((a) => (
        <div
          key={a.situacao}
          role="status"
          className={cn(
            "flex flex-col gap-3 rounded-3xl border px-5 py-4 sm:flex-row sm:items-center sm:justify-between",
            a.tom
          )}
        >
          <div className="flex items-start gap-3 [&>svg]:mt-0.5 [&>svg]:size-5 [&>svg]:shrink-0">
            {a.icone}
            <div className="text-sm">
              <p className="font-semibold">{a.titulo}</p>
              <p className="mt-0.5 text-xs">{a.texto}</p>
            </div>
          </div>
          <ActionButton variant="secondary" size="sm" className="shrink-0 self-start sm:self-auto" onClick={() => onVer(a.situacao)}>
            Ver glosas
            <ArrowRight />
          </ActionButton>
        </div>
      ))}
    </div>
  );
}
