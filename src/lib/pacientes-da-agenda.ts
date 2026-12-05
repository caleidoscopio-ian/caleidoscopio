import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";

/**
 * SES-01 — o terapeuta só inicia sessão com paciente DA SUA AGENDA.
 *
 * O vínculo terapeuta ↔ paciente é o agendamento, não o "terapeuta
 * responsável" do cadastro (0 de 263 pacientes da Espaço Singular têm esse
 * campo preenchido). Vale qualquer agendamento no nome do profissional, de
 * qualquer data, EXCETO cancelado: cancelar e remarcar no nome de outro é
 * exatamente como a clínica passa um atendimento para outro terapeuta (ata de
 * 17/11/2026). Falta continua valendo — o paciente segue sendo dele.
 *
 * Quem vê todas as agendas (`view_all_schedules`: admin, coordenação) vê
 * todos os pacientes — a mesma regra da agenda.
 */

type Usuario = NonNullable<Awaited<ReturnType<typeof getAuthenticatedUser>>>;

export type EscopoPacientesSessao =
  | { restrito: false; profissionalId: string | null }
  | { restrito: true; profissionalId: string | null };

/** Agendamento que vincula o paciente ao profissional */
export const agendamentoQueVincula = (profissionalId: string): Prisma.agendamentoWhereInput => ({
  profissionalId,
  status: { not: "CANCELADO" },
});

export async function escopoPacientesSessao(user: Usuario): Promise<EscopoPacientesSessao> {
  const tenantId = user.tenant!.id;
  const [podeVerTodas, profissional] = await Promise.all([
    hasPermission(user, "view_all_schedules"),
    prisma.profissional.findFirst({
      where: { usuarioId: user.id, tenantId, ativo: true },
      select: { id: true },
    }),
  ]);
  return { restrito: !podeVerTodas, profissionalId: profissional?.id ?? null };
}

/**
 * Filtro de paciente para a lista de Iniciar Sessão. Restrito sem
 * profissional vinculado → nenhum paciente (`id: { in: [] }`), nunca "todos".
 */
export function filtroPacientesDoEscopo(escopo: EscopoPacientesSessao): Prisma.pacienteWhereInput {
  if (!escopo.restrito) return {};
  if (!escopo.profissionalId) return { id: { in: [] } };
  return { agendamentos: { some: agendamentoQueVincula(escopo.profissionalId) } };
}

export type ResultadoProfissionalSessao =
  | { ok: true; profissionalId: string }
  | { ok: false; status: number; error: string };

/**
 * Resolve QUEM é o terapeuta da sessão e confere se pode atender o paciente.
 * Chamar com paciente já validado contra o tenant.
 *
 * - Usuário com profissional próprio → é ele. Se for restrito, o paciente
 *   precisa estar na agenda dele.
 * - Sem profissional próprio, mas vê todas as agendas (admin) → o profissional
 *   do agendamento mais recente do paciente. Antes era "qualquer profissional
 *   ativo da clínica", e a sessão aparecia no nome de quem não atendeu.
 */
export async function profissionalDaSessao(
  user: Usuario,
  pacienteId: string,
  /** Sessão aberta pelo "Iniciar Atendimento" da agenda */
  agendamentoId?: string | null
): Promise<ResultadoProfissionalSessao> {
  const tenantId = user.tenant!.id;
  const escopo = await escopoPacientesSessao(user);

  // Iniciada a partir de um agendamento: o terapeuta da sessão é o do
  // agendamento — inclusive quando quem clicou foi a coordenação.
  if (agendamentoId) {
    const agendamento = await prisma.agendamento.findFirst({
      where: { id: agendamentoId, pacienteId, paciente: { tenantId }, status: { not: "CANCELADO" } },
      select: { profissionalId: true, hora_chegada: true },
    });
    if (!agendamento) {
      // 404: não confirmar se o id existe em outra clínica ou de outro paciente
      return { ok: false, status: 404, error: "Agendamento não encontrado para este paciente" };
    }
    // Atendimento pela agenda só com o paciente presente (check-in feito)
    if (!agendamento.hora_chegada) {
      return {
        ok: false,
        status: 409,
        error: "O check-in deste paciente ainda não foi feito. A recepção precisa registrar a chegada.",
      };
    }
    if (agendamento.profissionalId !== escopo.profissionalId && escopo.restrito) {
      return {
        ok: false,
        status: 403,
        error: "Este agendamento é de outro profissional. Para atendê-lo, ele precisa estar no seu nome.",
      };
    }
    return { ok: true, profissionalId: agendamento.profissionalId };
  }

  if (escopo.profissionalId) {
    if (escopo.restrito) {
      const naAgenda = await prisma.agendamento.findFirst({
        where: { pacienteId, paciente: { tenantId }, ...agendamentoQueVincula(escopo.profissionalId) },
        select: { id: true },
      });
      if (!naAgenda) {
        return {
          ok: false,
          status: 403,
          error:
            "Este paciente não está na sua agenda. Para atendê-lo, o agendamento precisa estar no seu nome.",
        };
      }
    }
    return { ok: true, profissionalId: escopo.profissionalId };
  }

  if (escopo.restrito) {
    return {
      ok: false,
      status: 403,
      error: "Seu usuário não está vinculado a um profissional. Peça à administração para completar o cadastro.",
    };
  }

  const ultimo = await prisma.agendamento.findFirst({
    where: { pacienteId, paciente: { tenantId }, status: { not: "CANCELADO" }, profissional: { ativo: true } },
    orderBy: { data_hora: "desc" },
    select: { profissionalId: true },
  });
  if (ultimo) return { ok: true, profissionalId: ultimo.profissionalId };

  return {
    ok: false,
    status: 400,
    error:
      "Não foi possível definir o terapeuta desta sessão: o paciente não tem agendamento e seu usuário não está vinculado a um profissional.",
  };
}
