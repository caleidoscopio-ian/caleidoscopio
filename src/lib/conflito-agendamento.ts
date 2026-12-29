import { chaveDia, relogioNoFuso } from "@/lib/datas-fuso";

/**
 * Mensagem do conflito de horário do PROFISSIONAL (29/12/2026).
 *
 * Quando o agendamento que ocupa o horário é do MESMO paciente, a mensagem
 * genérica ("Profissional já possui agendamento") escondia o que de fato
 * aconteceu: a marcação já tinha sido feita antes. Dizer quando foi criada
 * evita marcar de novo. Quem criou não aparece porque o agendamento não guarda
 * o autor (decisão do usuário: não alterar o banco para isso).
 */

export interface AgendamentoOcupante {
  pacienteId: string;
  serieId: string | null;
  createdAt: Date;
}

/** "hoje às 13:24", "ontem às 09:10" ou "em 15/12/2026 às 13:24" — fuso da clínica */
export function quandoFoiCriado(criado: Date, agora: Date = new Date()): string {
  const hora = relogioNoFuso(criado).hhmm;
  const dia = chaveDia(criado);
  if (dia === chaveDia(agora)) return `hoje às ${hora}`;
  if (dia === chaveDia(new Date(agora.getTime() - 86_400_000))) return `ontem às ${hora}`;
  const [a, m, d] = dia.split("-");
  return `em ${d}/${m}/${a} às ${hora}`;
}

export function mensagemConflitoProfissional(
  ocupante: AgendamentoOcupante,
  pacienteId: string,
  padrao: string,
  agora: Date = new Date()
): string {
  if (ocupante.pacienteId !== pacienteId) return padrao;
  const oque = ocupante.serieId ? "série criada" : "agendamento criado";
  return `Este paciente já tem agendamento neste horário com este profissional (${oque} ${quandoFoiCriado(ocupante.createdAt, agora)}).`;
}
