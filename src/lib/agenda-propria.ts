import { prisma } from "@/lib/prisma";
import { hasPermission } from "@/lib/auth/server";

/**
 * Quem pode marcar na agenda de QUAL profissional (29/12/2026).
 *
 * Sem "Agenda: ver de todos" (`view_all_schedules`) a pessoa só enxerga a
 * própria agenda — e por isso também só pode marcar nela. Antes ela marcava
 * para qualquer profissional, mas a grade mostrava a agenda do outro VAZIA
 * (os agendamentos dele não eram listados para ela): caso real, a recepção
 * tentou marcar de novo uma série de 52 terças que já existia, porque a tela
 * dizia "Livre" e o servidor dizia "já existe agendamento". Para marcar para os outros, o perfil precisa
 * de "ver de todos" (ex.: Secretaria).
 */

type Usuario = Parameters<typeof hasPermission>[0];

export const MSG_SO_AGENDA_PROPRIA =
  'Seu perfil só marca na sua própria agenda. Para marcar para outros profissionais, o perfil precisa de "Agenda: ver de todos" (ex.: Secretaria).';

/** Sem "ver de todos": restrita à agenda do próprio profissional (`profissionalId` null = usuário sem agenda própria) */
export async function agendaRestrita(
  user: Usuario,
  tenantId: string
): Promise<{ restrita: false } | { restrita: true; profissionalId: string | null }> {
  if (await hasPermission(user, "view_all_schedules")) return { restrita: false };
  const proprio = await prisma.profissional.findFirst({
    where: { usuarioId: user.id, tenantId, ativo: true },
    select: { id: true },
  });
  return { restrita: true, profissionalId: proprio?.id ?? null };
}

/** O usuário pode marcar/alterar agendamento de todos estes profissionais? */
export async function podeUsarAgendaDe(user: Usuario, tenantId: string, profissionalIds: (string | null | undefined)[]) {
  const r = await agendaRestrita(user, tenantId);
  if (!r.restrita) return true;
  return profissionalIds.every((id) => !id || id === r.profissionalId);
}
