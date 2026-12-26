import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";

// Tabela de Valores do paciente — valor do atendimento PARTICULAR por
// procedimento (ver @/lib/tabela-valores-paciente). Um valor atual por
// procedimento; toda mudança vai para o histórico. Desativar não apaga:
// incluir o mesmo procedimento de novo reativa a linha.
//
// Permissão: ver = view_patients; alterar = edit_patients (decisão de 26/12/2026).

const VALOR_MAXIMO = 99_999_999.99;

type Usuario = NonNullable<Awaited<ReturnType<typeof getAuthenticatedUser>>>;

const INCLUDE_LINHA = {
  procedimento: { select: { id: true, nome: true, codigo: true, ativo: true } },
  historico: { orderBy: { createdAt: "desc" as const }, take: 20 },
} satisfies Prisma.PacienteTabelaValorInclude;

function erro(rota: string, acao: string, user: Usuario | null, error: unknown) {
  const { ref, classificacao } = registrarErroApi(
    { rota, acao, tenantId: user?.tenant?.id, usuarioId: user?.id },
    error
  );
  return NextResponse.json(
    { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
    { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
  );
}

/** Autentica, confere permissão e posse do paciente. 404 (não 403) para paciente de outra clínica. */
type Contexto =
  | { resposta: NextResponse; user: Usuario | null }
  | { resposta: null; user: Usuario; tenantId: string; pacienteId: string };

async function contexto(
  request: NextRequest,
  params: Promise<{ id: string }>,
  acao: "view_patients" | "edit_patients"
): Promise<Contexto> {
  const user = await getAuthenticatedUser(request);
  if (!user) return { resposta: NextResponse.json({ success: false, error: "Usuário não autenticado" }, { status: 401 }), user: null };
  if (!user.tenant?.id)
    return { resposta: NextResponse.json({ success: false, error: "Usuário sem clínica associada" }, { status: 403 }), user };
  if (!(await hasPermission(user, acao)))
    return { resposta: NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 }), user };
  const { id: pacienteId } = await params;
  const paciente = await prisma.paciente.findFirst({ where: { id: pacienteId, tenantId: user.tenant.id }, select: { id: true } });
  if (!paciente) return { resposta: NextResponse.json({ success: false, error: "Paciente não encontrado" }, { status: 404 }), user };
  return { resposta: null, user, tenantId: user.tenant.id, pacienteId };
}

/** Valor em reais vindo do corpo: número ≥ 0, no máximo 2 casas. null = inválido. */
function lerValor(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v.replace(",", ".")) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > VALOR_MAXIMO) return null;
  return Math.round(n * 100) / 100;
}

function lerObservacao(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().slice(0, 500);
  return t === "" ? null : t;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  let user: Usuario | null = null;
  try {
    const c = await contexto(request, params, "view_patients");
    user = c.user;
    if (c.resposta) return c.resposta;

    const inativos = new URL(request.url).searchParams.get("inativos") === "1";
    const linhas = await prisma.pacienteTabelaValor.findMany({
      where: { tenantId: c.tenantId, pacienteId: c.pacienteId, ...(inativos ? {} : { ativo: true }) },
      include: INCLUDE_LINHA,
      orderBy: [{ ativo: "desc" }, { procedimento: { nome: "asc" } }],
    });
    return NextResponse.json({ success: true, data: linhas });
  } catch (error) {
    return erro("/api/pacientes/[id]/tabela-valores", "GET", user, error);
  }
}

/** Inclui um procedimento. Já ativo → 409; inativo → reativa com o valor novo. */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  let user: Usuario | null = null;
  try {
    const c = await contexto(request, params, "edit_patients");
    user = c.user;
    if (c.resposta) return c.resposta;
    const { tenantId, pacienteId } = c;
    const autorUser = c.user;

    const body = (await request.json()) as Record<string, unknown>;
    const procedimentoId = typeof body.procedimentoId === "string" ? body.procedimentoId : "";
    const valor = lerValor(body.valor);
    const observacao = lerObservacao(body.observacao);
    if (!procedimentoId) return NextResponse.json({ success: false, error: "Selecione o procedimento" }, { status: 400 });
    if (valor === null) return NextResponse.json({ success: false, error: "Informe um valor válido" }, { status: 400 });

    const procedimento = await prisma.procedimento.findFirst({
      where: { id: procedimentoId, tenantId, ativo: true },
      select: { id: true },
    });
    if (!procedimento) return NextResponse.json({ success: false, error: "Procedimento não encontrado" }, { status: 404 });

    const autor = { id: autorUser.id, nome: autorUser.name || autorUser.email };
    const existente = await prisma.pacienteTabelaValor.findFirst({
      where: { tenantId, pacienteId, procedimentoId },
      select: { id: true, ativo: true, valor: true },
    });
    if (existente?.ativo) {
      return NextResponse.json(
        { success: false, error: "Este procedimento já está na tabela do paciente. Edite o valor na linha dele." },
        { status: 409 }
      );
    }

    const linha = await prisma.$transaction(async (tx) => {
      const gravada = existente
        ? await tx.pacienteTabelaValor.update({
            where: { id: existente.id },
            data: { valor, observacao, ativo: true, atualizado_por: autor.id, atualizado_por_nome: autor.nome },
          })
        : await tx.pacienteTabelaValor.create({
            data: { tenantId, pacienteId, procedimentoId, valor, observacao, atualizado_por: autor.id, atualizado_por_nome: autor.nome },
          });
      await tx.pacienteTabelaValorHistorico.create({
        data: {
          tenantId,
          tabelaValorId: gravada.id,
          tipo_alteracao: existente ? "REATIVACAO" : "CRIACAO",
          valor_anterior: existente ? existente.valor : null,
          valor_novo: valor,
          observacao,
          usuario_id: autor.id,
          usuario_nome: autor.nome,
        },
      });
      return tx.pacienteTabelaValor.findUniqueOrThrow({ where: { id: gravada.id }, include: INCLUDE_LINHA });
    });

    return NextResponse.json({ success: true, data: linha }, { status: existente ? 200 : 201 });
  } catch (error) {
    return erro("/api/pacientes/[id]/tabela-valores", "POST", user, error);
  }
}

/** Muda o valor de uma linha ativa. Agendamentos já marcados não mudam. */
export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  let user: Usuario | null = null;
  try {
    const c = await contexto(request, params, "edit_patients");
    user = c.user;
    if (c.resposta) return c.resposta;
    const { tenantId, pacienteId } = c;
    const autorUser = c.user;

    const body = (await request.json()) as Record<string, unknown>;
    const linhaId = typeof body.linhaId === "string" ? body.linhaId : "";
    const valor = lerValor(body.valor);
    const observacao = lerObservacao(body.observacao);
    if (!linhaId) return NextResponse.json({ success: false, error: "Linha não informada" }, { status: 400 });
    if (valor === null) return NextResponse.json({ success: false, error: "Informe um valor válido" }, { status: 400 });

    const atual = await prisma.pacienteTabelaValor.findFirst({
      where: { id: linhaId, tenantId, pacienteId },
      select: { id: true, ativo: true, valor: true, observacao: true },
    });
    if (!atual) return NextResponse.json({ success: false, error: "Linha não encontrada" }, { status: 404 });
    if (!atual.ativo)
      return NextResponse.json({ success: false, error: "Linha desativada. Inclua o procedimento de novo para reativar." }, { status: 400 });

    const autor = { id: autorUser.id, nome: autorUser.name || autorUser.email };
    const linha = await prisma.$transaction(async (tx) => {
      await tx.pacienteTabelaValor.update({
        where: { id: atual.id },
        data: { valor, observacao, atualizado_por: autor.id, atualizado_por_nome: autor.nome },
      });
      await tx.pacienteTabelaValorHistorico.create({
        data: {
          tenantId,
          tabelaValorId: atual.id,
          tipo_alteracao: "ALTERACAO",
          valor_anterior: atual.valor,
          valor_novo: valor,
          observacao,
          usuario_id: autor.id,
          usuario_nome: autor.nome,
        },
      });
      return tx.pacienteTabelaValor.findUniqueOrThrow({ where: { id: atual.id }, include: INCLUDE_LINHA });
    });

    return NextResponse.json({ success: true, data: linha });
  } catch (error) {
    return erro("/api/pacientes/[id]/tabela-valores", "PUT", user, error);
  }
}

/** Desativa (nunca apaga). O procedimento deixa de poder ser agendado como particular. */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  let user: Usuario | null = null;
  try {
    const c = await contexto(request, params, "edit_patients");
    user = c.user;
    if (c.resposta) return c.resposta;
    const { tenantId, pacienteId } = c;
    const autorUser = c.user;

    const linhaId = new URL(request.url).searchParams.get("linhaId") ?? "";
    const atual = await prisma.pacienteTabelaValor.findFirst({
      where: { id: linhaId, tenantId, pacienteId },
      select: { id: true, ativo: true, valor: true },
    });
    if (!atual) return NextResponse.json({ success: false, error: "Linha não encontrada" }, { status: 404 });
    if (!atual.ativo) return NextResponse.json({ success: true, data: null });

    const autor = { id: autorUser.id, nome: autorUser.name || autorUser.email };
    await prisma.$transaction([
      prisma.pacienteTabelaValor.update({
        where: { id: atual.id },
        data: { ativo: false, atualizado_por: autor.id, atualizado_por_nome: autor.nome },
      }),
      prisma.pacienteTabelaValorHistorico.create({
        data: {
          tenantId,
          tabelaValorId: atual.id,
          tipo_alteracao: "DESATIVACAO",
          valor_anterior: atual.valor,
          valor_novo: null,
          usuario_id: autor.id,
          usuario_nome: autor.nome,
        },
      }),
    ]);
    return NextResponse.json({ success: true, data: null });
  } catch (error) {
    return erro("/api/pacientes/[id]/tabela-valores", "DELETE", user, error);
  }
}
