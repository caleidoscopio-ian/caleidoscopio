import type { Prisma } from "@prisma/client";
import type { Glosa } from "@/types/glosa";
import { diasParaPrazo } from "@/lib/glosas/prazo";

/**
 * Montagem única da glosa para a API. A glosa pode existir SEM atendimento
 * (guia glosada do demonstrativo que não casou): aí paciente e data vêm do
 * paciente provável e da guia de origem. Antes cada rota montava a sua cópia
 * e todas assumiam `glosa.agendamento` presente.
 */
export const INCLUDE_GLOSA = {
  agendamento: {
    select: {
      data_hora: true,
      paciente: { select: { id: true, nome: true } },
      profissional: { select: { id: true, nome: true } },
      procedimento: { select: { id: true, nome: true, codigo: true } },
    },
  },
  paciente: { select: { id: true, nome: true } },
  convenio: { select: { id: true, razao_social: true, nome_fantasia: true } },
  demonstrativoGuia: {
    select: {
      numero_carteira: true,
      senha: true,
      numero_guia_prestador: true,
      data_realizacao: true,
      demonstrativo: { select: { operadora_nome: true } },
    },
  },
} satisfies Prisma.GlosaInclude;

export type GlosaComInclude = Prisma.GlosaGetPayload<{ include: typeof INCLUDE_GLOSA }>;

const num = (v: unknown) => Number(v ?? 0);

export function montarGlosa(g: GlosaComInclude, agora: Date = new Date()): Glosa {
  const ag = g.agendamento;
  const guia = g.demonstrativoGuia;
  return {
    id: g.id,
    tenantId: g.tenantId,
    agendamentoId: g.agendamentoId,
    sem_vinculo: !g.agendamentoId,
    data_atendimento: ag?.data_hora.toISOString() ?? guia?.data_realizacao?.toISOString() ?? null,
    paciente: ag?.paciente ?? g.paciente ?? { id: "", nome: "Paciente não identificado" },
    paciente_identificado: !!(ag?.paciente ?? g.paciente),
    profissional: ag?.profissional ?? null,
    procedimento: ag?.procedimento ?? null,
    convenio: g.convenio ? { id: g.convenio.id, nome: g.convenio.nome_fantasia || g.convenio.razao_social } : null,
    valor_cobrado: num(g.valor_cobrado),
    valor_glosado: num(g.valor_glosado),
    valor_recuperado: g.valor_recuperado !== null ? num(g.valor_recuperado) : null,
    categoria: g.categoria as Glosa["categoria"],
    codigo_glosa: g.codigo_glosa,
    motivo: g.motivo,
    status: g.status as Glosa["status"],
    data_glosa: g.data_glosa.toISOString(),
    data_recurso: g.data_recurso?.toISOString() ?? null,
    data_resolucao: g.data_resolucao?.toISOString() ?? null,
    observacoes: g.observacoes,
    prazo_recurso: g.prazo_recurso?.toISOString() ?? null,
    dias_para_prazo: g.prazo_recurso ? diasParaPrazo(g.prazo_recurso, agora) : null,
    guia: guia
      ? {
          operadora_nome: guia.demonstrativo.operadora_nome,
          numero_carteira: guia.numero_carteira,
          senha: guia.senha,
          numero_guia_prestador: guia.numero_guia_prestador,
        }
      : null,
  };
}
