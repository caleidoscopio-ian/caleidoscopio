import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { calcularPrecoProcedimento } from "@/lib/preco-procedimento";
import { parseInicioPeriodo, parseFimPeriodo } from "@/lib/datas-fuso";
import type { GlosaAlertas, GlosaResumo } from "@/types/glosa";
import { INCLUDE_GLOSA, montarGlosa } from "@/lib/glosas/montar";
import { calcularPrazoRecurso, DIAS_ALERTA_PRAZO, PRAZO_RECURSO_PADRAO_DIAS } from "@/lib/glosas/prazo";
import { fimDoDia, inicioDoDia } from "@/lib/datas-fuso";
import { Prisma } from "@prisma/client";
import { registrarErroApi } from "@/lib/erro-prisma";
import { statusPelaGlosaRegistrada, statusSemDerrubar } from "@/lib/financeiro/mudar-status";

function toNum(v: unknown): number {
  return Number(v ?? 0);
}

export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem tenant" }, { status: 403 });
    if (!await hasPermission(user, "view_convenios"))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });

    const { searchParams } = new URL(request.url);
    const dataInicioParam = searchParams.get("dataInicio");
    const dataFimParam = searchParams.get("dataFim");
    const statusParam = searchParams.get("status");
    const categoriaParam = searchParams.get("categoria");
    const convenioIdParam = searchParams.get("convenioId");
    const buscaParam = searchParams.get("busca") ?? "";
    // Atalhos dos alertas: ignoram o período — o que importa é o prazo, não a data da glosa
    const situacaoParam = searchParams.get("situacao");
    const situacao = ["vencendo", "vencidas", "sem_vinculo"].includes(situacaoParam ?? "") ? situacaoParam : null;
    const hoje = inicioDoDia();
    const limiteAlerta = fimDoDia(new Date(Date.now() + DIAS_ALERTA_PRAZO * 86_400_000));
    const page = Math.max(1, parseInt(searchParams.get("page") ?? "1"));
    const pageSize = Math.min(200, Math.max(1, parseInt(searchParams.get("pageSize") ?? "50")));

    const where: Prisma.GlosaWhereInput = {
      tenantId: user.tenant.id,
      ...(!situacao && dataInicioParam && dataFimParam ? {
        data_glosa: {
          gte: parseInicioPeriodo(dataInicioParam),
          lte: parseFimPeriodo(dataFimParam),
        },
      } : {}),
      ...(statusParam ? { status: { in: statusParam.split(",") as Prisma.EnumStatusGlosaFilter["in"] } } : {}),
      ...(categoriaParam ? { categoria: categoriaParam as Prisma.EnumCategoriaGlosaFilter["equals"] } : {}),
      ...(convenioIdParam ? { convenioId: convenioIdParam } : {}),
      ...(buscaParam ? {
        OR: [
          { agendamento: { paciente: { nome: { contains: buscaParam, mode: "insensitive" } } } },
          { paciente: { nome: { contains: buscaParam, mode: "insensitive" } } },
        ],
      } : {}),
      ...(situacao === "vencendo" ? { status: "PENDENTE", prazo_recurso: { gte: hoje, lte: limiteAlerta } } : {}),
      ...(situacao === "vencidas" ? { status: "PENDENTE", prazo_recurso: { lt: hoje } } : {}),
      ...(situacao === "sem_vinculo" ? { agendamentoId: null, status: { in: ["PENDENTE", "EM_RECURSO"] } } : {}),
    };

    const [total, glosas] = await Promise.all([
      prisma.glosa.count({ where }),
      prisma.glosa.findMany({
        where,
        include: INCLUDE_GLOSA,
        orderBy: situacao ? { prazo_recurso: "asc" } : { data_glosa: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    // Resumo sobre todos (não só a página)
    const todas = await prisma.glosa.findMany({
      where,
      select: {
        status: true,
        valor_glosado: true,
        valor_recuperado: true,
        valor_cobrado: true,
      },
    });

    let valorGlosado = 0, valorRecuperado = 0, valorEmRecurso = 0, pendentes = 0;
    let resolvidoGlosado = 0, resolvidoRecuperado = 0;
    for (const g of todas) {
      const vg = toNum(g.valor_glosado);
      const vr = toNum(g.valor_recuperado);
      valorGlosado += vg;
      if (g.status === "EM_RECURSO") valorEmRecurso += vg;
      if (g.status === "PENDENTE") pendentes++;
      if (g.status === "RECUPERADA" || g.status === "PARCIAL" || g.status === "NEGADA") {
        resolvidoGlosado += vg;
        resolvidoRecuperado += vr;
        valorRecuperado += vr;
      }
    }

    // Taxa de glosa: glosado ÷ faturado (ATENDIDO no período com convenio)
    let valorFaturado = 0;
    if (dataInicioParam && dataFimParam) {
      const atendidos = await prisma.agendamento.findMany({
        where: {
          paciente: { tenantId: user.tenant.id },
          status: "ATENDIDO",
          data_hora: {
            gte: parseInicioPeriodo(dataInicioParam),
            lte: parseFimPeriodo(dataFimParam),
          },
        },
        select: {
          procedimentoId: true,
          paciente: { select: { convenioId: true } },
          procedimento: { select: { valor: true, valor_particular: true } },
        },
      });

      const pares = new Set<string>();
      for (const ag of atendidos) {
        const cId = ag.paciente?.convenioId;
        const pId = ag.procedimentoId;
        if (cId && pId) pares.add(`${cId}|${pId}`);
      }
      const tabelaMap = new Map<string, unknown>();
      if (pares.size > 0) {
        const cIds = [...new Set([...pares].map((p) => p.split("|")[0]))];
        const pIds = [...new Set([...pares].map((p) => p.split("|")[1]))];
        const entradas = await prisma.convenioTabela.findMany({
          where: { convenioId: { in: cIds }, procedimentoId: { in: pIds } },
          select: { convenioId: true, procedimentoId: true, valor_convenio: true },
        });
        for (const e of entradas) tabelaMap.set(`${e.convenioId}|${e.procedimentoId}`, e.valor_convenio);
      }
      for (const ag of atendidos) {
        const cId = ag.paciente?.convenioId ?? null;
        const pId = ag.procedimentoId;
        const entrada = cId && pId ? tabelaMap.get(`${cId}|${pId}`) : null;
        const p = calcularPrecoProcedimento({
          procedimentoId: pId,
          procedimento: ag.procedimento
            ? { valor: ag.procedimento.valor as unknown as number | null, valor_particular: ag.procedimento.valor_particular as unknown as number | null }
            : null,
          temConvenio: !!cId,
          tabelaConvenio: entrada ? [{ procedimentoId: pId, valor_convenio: entrada as unknown as number | null }] : null,
        });
        if (p.valor !== null) valorFaturado += p.valor;
      }
    }

    // Alertas da clínica inteira (sem filtro): pendente vencendo/vencida e sem vínculo
    const abertas = await prisma.glosa.findMany({
      where: { tenantId: user.tenant.id, status: { in: ["PENDENTE", "EM_RECURSO"] } },
      select: { status: true, prazo_recurso: true, agendamentoId: true, valor_glosado: true },
    });
    const alertas: GlosaAlertas = {
      vencidas_qtd: 0, vencidas_valor: 0, vencendo_qtd: 0, vencendo_valor: 0, sem_vinculo_qtd: 0, sem_vinculo_valor: 0,
    };
    for (const g of abertas) {
      const v = toNum(g.valor_glosado);
      if (!g.agendamentoId) { alertas.sem_vinculo_qtd++; alertas.sem_vinculo_valor += v; }
      if (g.status !== "PENDENTE" || !g.prazo_recurso) continue;
      if (g.prazo_recurso < hoje) { alertas.vencidas_qtd++; alertas.vencidas_valor += v; }
      else if (g.prazo_recurso <= limiteAlerta) { alertas.vencendo_qtd++; alertas.vencendo_valor += v; }
    }

    const resumo: GlosaResumo = {
      total_glosas: total,
      valor_glosado_total: valorGlosado,
      valor_recuperado_total: valorRecuperado,
      valor_em_recurso: valorEmRecurso,
      pendentes,
      taxa_recuperacao: resolvidoGlosado > 0 ? resolvidoRecuperado / resolvidoGlosado : 0,
      taxa_glosa: valorFaturado > 0 ? valorGlosado / valorFaturado : 0,
      alertas,
    };

    return NextResponse.json({
      success: true,
      data: glosas.map((g) => montarGlosa(g)),
      total,
      page,
      pageSize,
      resumo,
      periodo: {
        inicio: dataInicioParam ? parseInicioPeriodo(dataInicioParam).toISOString() : "",
        fim: dataFimParam ? parseFimPeriodo(dataFimParam).toISOString() : "",
      },
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/glosas", acao: "GET" }, error);
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem tenant" }, { status: 403 });
    if (!await hasPermission(user, "create_convenios"))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });

    const body = await request.json() as {
      agendamentoId: string;
      valor_cobrado: number;
      valor_glosado: number;
      categoria: string;
      codigo_glosa?: string;
      motivo: string;
      data_glosa: string;
      observacoes?: string;
    };

    const { agendamentoId, valor_cobrado, valor_glosado, categoria, codigo_glosa, motivo, data_glosa, observacoes } = body;

    if (!agendamentoId || !valor_cobrado || !valor_glosado || !categoria || !motivo || !data_glosa)
      return NextResponse.json({ success: false, error: "Campos obrigatórios ausentes" }, { status: 400 });

    // Verificar que o agendamento pertence ao tenant
    const agendamento = await prisma.agendamento.findFirst({
      where: { id: agendamentoId, paciente: { tenantId: user.tenant.id } },
      select: { id: true, pacienteId: true, paciente: { select: { convenioId: true, convenio: { select: { prazo_recurso_dias: true } } } } },
    });
    if (!agendamento)
      return NextResponse.json({ success: false, error: "Agendamento não encontrado" }, { status: 404 });

    const glosa = await prisma.glosa.create({
      data: {
        tenantId: user.tenant.id,
        agendamentoId,
        pacienteId: agendamento.pacienteId,
        convenioId: agendamento.paciente?.convenioId ?? null,
        prazo_recurso: calcularPrazoRecurso(
          new Date(data_glosa),
          agendamento.paciente?.convenio?.prazo_recurso_dias ?? PRAZO_RECURSO_PADRAO_DIAS
        ),
        valor_cobrado,
        valor_glosado,
        categoria: categoria as Prisma.GlosaCreateInput["categoria"],
        codigo_glosa: codigo_glosa ?? null,
        motivo,
        data_glosa: new Date(data_glosa),
        observacoes: observacoes ?? null,
      },
      include: INCLUDE_GLOSA,
    });

    await prisma.glosaHistorico.create({
      data: {
        glosaId: glosa.id,
        tenantId: user.tenant.id,
        status_anterior: null,
        status_novo: "PENDENTE",
        titulo: "Glosa registrada",
        descricao: `Glosa registrada: ${CATEGORIA_LABEL[categoria as keyof typeof CATEGORIA_LABEL] ?? categoria} — ${motivo.slice(0, 100)}`,
        usuario_nome: user.name || user.email,
        usuario_id: user.id,
      },
    });

    // Glosa registrada no atendimento → Glosado
    const statusFin = await statusSemDerrubar(
      { rota: "/api/glosas", acao: "POST", tenantId: user.tenant.id, usuarioId: user.id },
      () =>
        statusPelaGlosaRegistrada({
          tenantId: user.tenant!.id,
          agendamentoId: agendamento.id,
          autor: { id: user.id, nome: user.name || user.email },
          observacao: "Glosa registrada manualmente",
        })
    );

    return NextResponse.json(
      {
        success: true,
        data: montarGlosa(glosa),
        ...(statusFin.ok ? {} : { aviso: `O status financeiro do atendimento não foi atualizado (ref ${statusFin.ref}).` }),
      },
      { status: 201 }
    );
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/glosas", acao: "POST" }, error);
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

const CATEGORIA_LABEL: Record<string, string> = {
  ADMINISTRATIVA: "Administrativa", TECNICA: "Técnica", LINEAR: "Linear",
  DUPLICIDADE: "Duplicidade", TABELA: "Tabela/Valor", PRAZO: "Prazo",
  DOCUMENTACAO: "Documentação", OUTROS: "Outros",
};
