import { chaveDia, parseFimPeriodo } from "@/lib/datas-fuso";

/** Prazo padrão para recorrer de glosa quando o convênio não diz outro */
export const PRAZO_RECURSO_PADRAO_DIAS = 30;

/** Dias a partir de uma glosa "Pendente" em que o prazo vira alerta */
export const DIAS_ALERTA_PRAZO = 7;

function somarDiasCivis(chave: string, dias: number): string {
  const [a, m, d] = chave.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

/**
 * Data-limite do recurso: o FIM do dia (fuso da clínica) que cai `dias` depois
 * da base (emissão do demonstrativo). Dia civil, não 24h corridas — "30 dias"
 * para a operadora é até o fim do 30º dia.
 */
export function calcularPrazoRecurso(base: Date, dias: number): Date {
  return parseFimPeriodo(somarDiasCivis(chaveDia(base), dias));
}

/** Dias corridos até o prazo, por calendário (0 = vence hoje, negativo = vencido) */
export function diasParaPrazo(prazo: Date, agora: Date = new Date()): number {
  const [a1, m1, d1] = chaveDia(agora).split("-").map(Number);
  const [a2, m2, d2] = chaveDia(prazo).split("-").map(Number);
  return Math.round((Date.UTC(a2, m2 - 1, d2) - Date.UTC(a1, m1 - 1, d1)) / 86_400_000);
}
