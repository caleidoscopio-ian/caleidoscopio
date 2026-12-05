"use client";

import type { DiagnosticoSap } from "@/lib/sap/cliente";

const PRE =
  "max-h-[24rem] overflow-auto rounded-2xl bg-surface-sunken p-4 text-[0.75rem] leading-relaxed whitespace-pre-wrap break-all text-ink-2";

/** Corpo de resposta JSON fica indentado; texto cru fica como veio */
function formatarCorpo(texto: string | null): string {
  if (!texto) return "(corpo vazio)";
  try {
    return JSON.stringify(JSON.parse(texto), null, 2);
  } catch {
    return texto;
  }
}

/**
 * O que foi enviado ao SAP e o que voltou. Senha e token chegam aqui já
 * mascarados (`@/lib/sap/cliente`) — esta peça só exibe.
 */
export function DiagnosticoSapView({ diagnostico }: { diagnostico: DiagnosticoSap }) {
  const { requisicao: rq, resposta: rs } = diagnostico;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="min-w-0 space-y-2">
        <p className="text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase">Enviado</p>
        <pre className={PRE}>
          {`${rq.metodo} ${rq.url}\n\n` +
            Object.entries(rq.cabecalhos).map(([k, v]) => `${k}: ${v}`).join("\n") +
            `\n\n${JSON.stringify(rq.corpo, null, 2)}`}
        </pre>
      </div>
      <div className="min-w-0 space-y-2">
        <p className="text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase">Recebido</p>
        <pre className={PRE}>
          {`Status: ${rs.status ?? "sem resposta"}${rs.statusTexto ? ` ${rs.statusTexto}` : ""}\n` +
            `Tempo: ${rs.duracaoMs} ms\n` +
            `Content-Type: ${rs.tipoConteudo ?? "—"}\n\n` +
            formatarCorpo(rs.corpo)}
        </pre>
      </div>
    </div>
  );
}
