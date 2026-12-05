import type { EstadoDocumentoSap } from "@prisma/client";
import type { TomStatus } from "@/components/kit/status-pill";

/**
 * Como o pedido aparece na tela (colunas Status PV / Status PC).
 * Sem dependência de servidor — a tabela importa daqui.
 *
 * Significado dos textos do SAP, definido pelo usuário em 29/11/2026:
 *   "Fechado" → Pago · "Aberto" → Aberto. Outro texto aparece como veio.
 */
const SIGNIFICADO_STATUS_SAP: Record<string, { rotulo: string; tom: TomStatus }> = {
  fechado: { rotulo: "Pago", tom: "success" },
  aberto: { rotulo: "Aberto", tom: "info" },
};

export interface PedidoSapResumo {
  documentoId: string;
  /** número do envio */
  numero: number;
  /** `comments` enviado (CALEIDO-000123) */
  referencia: string;
  docNum: number | null;
  estado: EstadoDocumentoSap;
  statusSap: string | null;
  cancelado: boolean;
}

export const referenciaDoEnvio = (prefixo: string, numero: number) => `${prefixo}-${String(numero).padStart(6, "0")}`;

export function rotuloStatusSap(p: Pick<PedidoSapResumo, "estado" | "statusSap" | "cancelado">): {
  rotulo: string;
  tom: TomStatus;
  /** precisa de alguém confirmar no SAP (pedido pode ou não ter sido criado) */
  verificar: boolean;
} {
  if (p.estado === "INCERTO" || p.estado === "ENVIANDO") return { rotulo: "Verificar no SAP", tom: "warning", verificar: true };
  if (p.estado === "ERRO") return { rotulo: "Erro no envio", tom: "danger", verificar: false };
  if (p.cancelado) return { rotulo: "Cancelado", tom: "danger", verificar: false };
  if (!p.statusSap) return { rotulo: "Enviado", tom: "neutral", verificar: false };
  const s = SIGNIFICADO_STATUS_SAP[p.statusSap.trim().toLowerCase()];
  return s ? { ...s, verificar: false } : { rotulo: p.statusSap, tom: "neutral", verificar: false };
}
