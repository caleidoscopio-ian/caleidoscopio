import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { parseDemonstrativo, TissParseError } from "@/lib/tiss";
import {
  conciliarGuias,
  diaDaGuia,
  normalizarCarteira,
  type AtendimentoIndexavel,
} from "@/lib/tiss/conciliacao";
import { chaveDia, parseFimPeriodo, parseInicioPeriodo } from "@/lib/datas-fuso";
import { sincronizarGlosasDoDemonstrativo } from "@/lib/glosas/da-guia";
import { statusPeloXml, statusSemDerrubar } from "@/lib/financeiro/mudar-status";
import { Prisma } from "@prisma/client";
import { registrarErroApi } from "@/lib/erro-prisma";

function toNum(v: unknown): number { return Number(v ?? 0); }

// GET — lista demonstrativos importados
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem tenant" }, { status: 403 });
    if (!await hasPermission(user, "view_convenios"))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });

    const demonstrativos = await prisma.demonstrativoImportacao.findMany({
      where: { tenantId: user.tenant.id },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    return NextResponse.json({
      success: true,
      data: demonstrativos.map((d) => ({
        id: d.id,
        nome_arquivo: d.nome_arquivo,
        tipo_demonstrativo: d.tipo_demonstrativo,
        numero_demonstrativo: d.numero_demonstrativo,
        operadora_nome: d.operadora_nome,
        data_emissao: d.data_emissao?.toISOString() ?? null,
        valor_informado_total: toNum(d.valor_informado_total),
        valor_liberado_total: toNum(d.valor_liberado_total),
        valor_glosa_total: toNum(d.valor_glosa_total),
        total_guias: d.total_guias,
        guias_conciliadas: d.guias_conciliadas,
        guias_nao_encontradas: d.guias_nao_encontradas,
        importado_por_nome: d.importado_por_nome,
        createdAt: d.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/glosas/demonstrativos", acao: "GET" }, error);
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}

// POST — upload + parse + conciliação + persistência
export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem tenant" }, { status: 403 });
    if (!await hasPermission(user, "create_convenios"))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });

    const formData = await request.formData();
    const file = formData.get("file");
    const convenioId = formData.get("convenioId");

    if (!file || typeof file === "string")
      return NextResponse.json({ success: false, error: "Arquivo XML é obrigatório" }, { status: 400 });

    // Convênio vindo do formulário: confere que é desta clínica antes de
    // gravar — um id de outra clínica criaria vínculo cross-tenant
    let convenioIdValido: string | null = null;
    if (typeof convenioId === "string" && convenioId) {
      const convenio = await prisma.convenio.findFirst({
        where: { id: convenioId, tenantId: user.tenant.id },
        select: { id: true },
      });
      if (!convenio)
        return NextResponse.json({ success: false, error: "Convênio não encontrado" }, { status: 404 });
      convenioIdValido = convenio.id;
    }

    const buffer = Buffer.from(await file.arrayBuffer());

    // 1. Parse TISS
    let demonstrativo;
    try {
      demonstrativo = parseDemonstrativo(buffer);
    } catch (e) {
    registrarErroApi({ rota: "/api/glosas/demonstrativos", acao: "POST" }, e);
      if (e instanceof TissParseError)
        return NextResponse.json({ success: false, error: e.message }, { status: 422 });
      throw e;
    }

    if (demonstrativo.guias.length === 0)
      return NextResponse.json({ success: false, error: "Nenhuma guia encontrada no demonstrativo" }, { status: 422 });

    // 2. Candidatos a match
    // 2a. Atendimentos com senha/guia (chaves primárias)
    const atendimentosDb = await prisma.agendamento.findMany({
      where: {
        paciente: { tenantId: user.tenant.id },
        OR: [
          { senha_autorizacao: { not: null } },
          { numero_guia: { not: null } },
        ],
      },
      select: { id: true, senha_autorizacao: true, numero_guia: true },
    });
    const atendimentosPorId = new Map<string, AtendimentoIndexavel>(
      atendimentosDb.map((a) => [a.id, { agendamentoId: a.id, senha: a.senha_autorizacao, numero_guia: a.numero_guia }])
    );

    // 2b. Carteirinha + dia (reserva): pacientes cuja carteirinha aparece no
    // arquivo, e os atendimentos deles nos dias que o arquivo cobre
    const carteirasDoArquivo = new Set(
      demonstrativo.guias.map((g) => normalizarCarteira(g.numero_carteira)).filter((c): c is string => !!c)
    );
    const diasDoArquivo = demonstrativo.guias
      .map((g) => diaDaGuia(g.data_realizacao))
      .filter((d): d is string => !!d)
      .sort();
    if (carteirasDoArquivo.size > 0 && diasDoArquivo.length > 0) {
      const pacientes = await prisma.paciente.findMany({
        where: {
          tenantId: user.tenant.id,
          OR: [
            { matricula: { not: null } },
            { convenios: { some: { numero_carteirinha: { not: null } } } },
          ],
        },
        select: { id: true, matricula: true, convenios: { select: { numero_carteirinha: true } } },
      });
      const carteirasPorPaciente = new Map<string, string[]>();
      for (const p of pacientes) {
        const cs = [p.matricula, ...p.convenios.map((c) => c.numero_carteirinha)]
          .map(normalizarCarteira)
          .filter((c): c is string => !!c && carteirasDoArquivo.has(c));
        if (cs.length > 0) carteirasPorPaciente.set(p.id, [...new Set(cs)]);
      }

      if (carteirasPorPaciente.size > 0) {
        const atendimentosDoPeriodo = await prisma.agendamento.findMany({
          where: {
            paciente: { tenantId: user.tenant.id },
            pacienteId: { in: [...carteirasPorPaciente.keys()] },
            // Cancelado e falta não viram cobrança: não podem receber guia
            status: { notIn: ["CANCELADO", "FALTOU"] },
            data_hora: {
              gte: parseInicioPeriodo(diasDoArquivo[0]),
              lte: parseFimPeriodo(diasDoArquivo[diasDoArquivo.length - 1]),
            },
          },
          select: { id: true, pacienteId: true, data_hora: true, senha_autorizacao: true, numero_guia: true },
        });
        for (const a of atendimentosDoPeriodo) {
          const existente = atendimentosPorId.get(a.id);
          atendimentosPorId.set(a.id, {
            agendamentoId: a.id,
            senha: existente?.senha ?? a.senha_autorizacao,
            numero_guia: existente?.numero_guia ?? a.numero_guia,
            carteiras: carteirasPorPaciente.get(a.pacienteId) ?? [],
            dia: chaveDia(a.data_hora),
          });
        }
      }
    }

    // 3. Conciliar
    const conc = conciliarGuias(demonstrativo.guias, [...atendimentosPorId.values()]);

    // 4. Idempotência: remover importação anterior do mesmo demonstrativo
    if (demonstrativo.numero_demonstrativo) {
      await prisma.demonstrativoImportacao.deleteMany({
        where: {
          tenantId: user.tenant.id,
          numero_demonstrativo: demonstrativo.numero_demonstrativo,
          tipo_demonstrativo: demonstrativo.tipo_demonstrativo,
        },
      });
    }

    // 5. Persistir importação + guias
    const importacao = await prisma.demonstrativoImportacao.create({
      data: {
        tenantId: user.tenant.id,
        convenioId: convenioIdValido,
        nome_arquivo: file.name || "demonstrativo.xml",
        tipo_demonstrativo: demonstrativo.tipo_demonstrativo,
        numero_demonstrativo: demonstrativo.numero_demonstrativo,
        operadora_nome: demonstrativo.operadora_nome,
        registro_ans: demonstrativo.registro_ans,
        data_emissao: demonstrativo.data_emissao ? new Date(demonstrativo.data_emissao) : null,
        valor_informado_total: demonstrativo.valor_informado_total,
        valor_processado_total: demonstrativo.valor_processado_total,
        valor_liberado_total: demonstrativo.valor_liberado_total,
        valor_glosa_total: demonstrativo.valor_glosa_total,
        total_guias: conc.total_guias,
        guias_conciliadas: conc.guias_conciliadas,
        guias_nao_encontradas: conc.guias_nao_encontradas,
        importado_por: user.id,
        importado_por_nome: user.name || user.email,
        guias: {
          create: conc.guias.map((g) => ({
            tenantId: user.tenant!.id,
            agendamentoId: g.agendamentoId,
            numero_guia_prestador: g.numero_guia_prestador,
            numero_guia_operadora: g.numero_guia_operadora,
            senha: g.senha,
            numero_carteira: g.numero_carteira,
            data_realizacao: g.data_realizacao ? new Date(g.data_realizacao) : null,
            valor_informado: g.valor_informado,
            valor_processado: g.valor_processado,
            valor_liberado: g.valor_liberado,
            valor_glosa: g.valor_glosa,
            situacao: g.situacao,
            codigo_glosa: g.codigo_glosa,
            descricao_glosa: g.descricao_glosa,
            status_conciliacao: g.status_conciliacao as Prisma.DemonstrativoGuiaCreateInput["status_conciliacao"],
          })),
        },
      },
    });

    // 6. Toda guia GLOSADA vira glosa no Detalhamento — casada ou não. A sem
    //    atendimento fica marcada para vincular; nenhuma some dos números.
    const sinc = await sincronizarGlosasDoDemonstrativo(prisma, {
      tenantId: user.tenant.id,
      demonstrativoId: importacao.id,
      convenioId: convenioIdValido,
      usuario: { id: user.id, nome: user.name || user.email },
    });
    const glosasGeradas = sinc.criadas;

    // 7. Status financeiro: guia casada → Conciliado; com glosa → Glosado
    //    (só quem está Em aberto/DS — reimportar não desfaz correção manual)
    const statusFin = await statusSemDerrubar(
      { rota: "/api/glosas/demonstrativos", acao: "POST", tenantId: user.tenant.id, usuarioId: user.id },
      () =>
        statusPeloXml({
          tenantId: user!.tenant!.id,
          guias: conc.guias,
          autor: { id: user!.id, nome: user!.name || user!.email },
          descricao: `Demonstrativo ${demonstrativo.numero_demonstrativo ?? file.name ?? ""}`.trim(),
        })
    );

    return NextResponse.json({
      success: true,
      data: {
        id: importacao.id,
        operadora_nome: demonstrativo.operadora_nome,
        tipo_demonstrativo: demonstrativo.tipo_demonstrativo,
        total_guias: conc.total_guias,
        guias_conciliadas: conc.guias_conciliadas,
        guias_com_glosa: conc.guias_com_glosa,
        guias_nao_encontradas: conc.guias_nao_encontradas,
        guias_ambiguas: conc.guias_ambiguas,
        por_criterio: conc.por_criterio,
        glosas_geradas: glosasGeradas,
        valor_glosa_total: demonstrativo.valor_glosa_total,
        status_financeiro: statusFin.ok
          ? statusFin.valor
          : { erro: `Os atendimentos não tiveram o status financeiro atualizado (ref ${statusFin.ref}).` },
      },
    }, { status: 201 });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/glosas/demonstrativos", acao: "POST" }, error);
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno ao processar o arquivo", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
