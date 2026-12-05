"use client";

import { Link2 } from "lucide-react";

/**
 * Seção "Integração SAP" dos formulários de cadastro (Módulo 30, Fase 1).
 * Mesma cara nos cinco cadastros — pacientes, convênios, procedimentos,
 * profissionais e filiais. Os campos (FormField) vêm como filhos, no padrão
 * de cada formulário.
 */
export function SecaoIntegracaoSap({
  descricao,
  children,
}: {
  /** O que este código identifica no SAP (ex.: "o convênio como cliente") */
  descricao: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-3 rounded-2xl bg-surface-muted p-4">
      <div className="flex items-start gap-2">
        <Link2 className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
        <div>
          <h3 className="text-[0.95rem] font-semibold text-ink">Integração SAP</h3>
          <p className="text-xs text-ink-3">
            {descricao} Opcional — o envio ao SAP avisa o que estiver faltando.
          </p>
        </div>
      </div>
      {children}
    </section>
  );
}
