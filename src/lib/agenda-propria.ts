import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/auth/server";

/**
 * ÚNICA fonte da regra "quem vê e usa qual agenda" (unificada em 29/12/2026).
 *
 * Sem "Agenda: ver de todos" (`view_all_schedules`) a pessoa fica restrita à
 * agenda do PRÓPRIO profissional. A mesma resposta governa:
 *
 *   - o que a agenda lista             GET /api/agendamentos
 *   - em qual agenda marca/edita/exclui POST, /batch, PUT e DELETE de agendamentos
 *   - quais profissionais a agenda oferece  GET /api/terapeutas?paraMarcacao=true
 *   - com quem inicia sessão e o dashboard  @/lib/pacientes-da-agenda
 *
 * Antes cada um desses lugares tinha a sua cópia da conta (permissão + "qual é
 * o meu profissional"). Mudança nesta regra se faz AQUI.
 *
 * Por que marcar também é restrito: quem não vê a agenda do outro via a grade
 * dele vazia ("Livre") e o servidor recusava por conflito — caso real, a
 * recepção tentou marcar de novo uma série de 52 terças que já existia. Para
 * marcar para os outros, o perfil precisa de "ver de todos" (ex.: Secretaria).
 */

type Usuario = Parameters<typeof hasPermission>[0];

export interface EscopoAgenda {
  /** true = sem "Agenda: ver de todos": só a própria agenda */
  restrito: boolean;
  /**
   * Profissional do usuário logado (null = usuário sem agenda própria).
   * Vem preenchido mesmo sem restrição: a Iniciar Sessão usa para saber quem
   * é o terapeuta.
   */
  profissionalId: string | null;
}

export const MSG_SO_AGENDA_PROPRIA =
  'Seu perfil só marca na sua própria agenda. Para marcar para outros profissionais, o perfil precisa de "Agenda: ver de todos" (ex.: Secretaria).';

export async function escopoAgenda(user: Usuario): Promise<EscopoAgenda> {
  const tenantId = user.tenant.id;
  const [podeVerTodas, proprio] = await Promise.all([
    hasPermission(user, "view_all_schedules"),
    prisma.profissional.findFirst({
      where: { usuarioId: user.id, tenantId, ativo: true },
      select: { id: true },
    }),
  ]);
  return { restrito: !podeVerTodas, profissionalId: proprio?.id ?? null };
}

/**
 * O escopo permite mexer na agenda de todos estes profissionais? Id vazio é
 * ignorado (ex.: `body.profissionalId` ausente num PUT que não troca o
 * profissional). Restrito sem profissional próprio não mexe em agenda nenhuma.
 */
export function podeUsarAgenda(escopo: EscopoAgenda, profissionalIds: (string | null | undefined)[]): boolean {
  if (!escopo.restrito) return true;
  return profissionalIds.every((id) => !id || id === escopo.profissionalId);
}
