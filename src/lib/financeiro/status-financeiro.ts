import type { OrigemStatusFinanceiro, StatusFinanceiro } from "@prisma/client";
import type { TomStatus } from "@/components/kit/status-pill";

/**
 * Status financeiro do atendimento (Módulo 30 — página Financeiro).
 *
 * É separado do status da agenda e só tem sentido quando o atendimento está
 * ATENDIDO. Todo atendimento finalizado começa "Em aberto".
 *
 *   convênio:   Em aberto ─(manual)─► DS ─(XML)─► Conciliado
 *                                              └─► Glosado ─(glosa recuperada/acatada)─► Conciliado
 *   particular: Em aberto ─(manual: pagou)─► Finalizado
 *
 * Manualmente qualquer status pode ir para qualquer outro (decisão de
 * 29/11/2026), sempre com registro de quem fez. As regras automáticas estão em
 * `@/lib/financeiro/mudar-status` e nunca mexem em quem já saiu do caminho
 * delas (ver `DE_ONDE_*`).
 *
 * Arquivo sem dependência de servidor — a tela importa daqui.
 */

export const STATUS_FINANCEIRO: StatusFinanceiro[] = ["EM_ABERTO", "DS", "CONCILIADO", "GLOSADO", "FINALIZADO"];

export const ROTULO_STATUS_FINANCEIRO: Record<StatusFinanceiro, string> = {
  EM_ABERTO: "Em aberto",
  DS: "DS",
  CONCILIADO: "Conciliado",
  GLOSADO: "Glosado",
  FINALIZADO: "Finalizado",
};

export const DESCRICAO_STATUS_FINANCEIRO: Record<StatusFinanceiro, string> = {
  EM_ABERTO: "Atendimento finalizado, nada feito ainda.",
  DS: "Convênio: enviado no demonstrativo de serviço, aguardando o XML.",
  CONCILIADO: "Convênio: o XML confirmou o pagamento, ou a glosa foi recuperada/acatada.",
  GLOSADO: "Convênio: o XML glosou, total ou em parte.",
  FINALIZADO: "Particular: pago pelo paciente ou responsável.",
};

export const TOM_STATUS_FINANCEIRO: Record<StatusFinanceiro, TomStatus> = {
  EM_ABERTO: "warning",
  DS: "info",
  CONCILIADO: "success",
  GLOSADO: "danger",
  FINALIZADO: "violet",
};

export const ROTULO_ORIGEM_STATUS: Record<OrigemStatusFinanceiro, string> = {
  MANUAL: "Alteração manual",
  XML: "Demonstrativo (XML)",
  GLOSA: "Gestão de glosas",
};

export function ehStatusFinanceiro(v: unknown): v is StatusFinanceiro {
  return typeof v === "string" && (STATUS_FINANCEIRO as string[]).includes(v);
}
