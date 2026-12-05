import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getAuthenticatedUser, hasPermission } from "@/lib/auth/server";
import { registrarErroApi } from "@/lib/erro-prisma";
import type { DocumentoSapHistorico } from "@/types/financeiro";

const POR_PAGINA = 20;

/**
 * GET ?tipo=PV|PC&estado=ERRO&page=1 — histórico de envios ao SAP (evidência:
 * o que foi criado, o que deu erro e por quê, quem enviou e quais atendimentos
 * foram em cada pedido). Só leitura.
 */
export async function GET(request: NextRequest) {
  let user: Awaited<ReturnType<typeof getAuthenticatedUser>> = null;
  try {
    user = await getAuthenticatedUser(request);
    if (!user) return NextResponse.json({ success: false, error: "Não autenticado" }, { status: 401 });
    if (!user.tenant?.id) return NextResponse.json({ success: false, error: "Sem clínica associada" }, { status: 403 });
    if (!(await hasPermission(user, "view_reports")))
      return NextResponse.json({ success: false, error: "Sem permissão" }, { status: 403 });
    const tenantId = user.tenant.id;

    const sp = new URL(request.url).searchParams;
    const tipo = sp.get("tipo");
    const estado = sp.get("estado");
    const page = Math.max(1, parseInt(sp.get("page") ?? "1") || 1);

    const where: Prisma.SapDocumentoWhereInput = {
      tenantId,
      ...(tipo === "PV" || tipo === "PC" ? { tipo } : {}),
      ...(estado === "ENVIADO" || estado === "ERRO" || estado === "INCERTO" || estado === "ENVIANDO" ? { estado } : {}),
    };

    const [total, docs] = await Promise.all([
      prisma.sapDocumento.count({ where }),
      prisma.sapDocumento.findMany({
        where,
        orderBy: { numero: "desc" },
        skip: (page - 1) * POR_PAGINA,
        take: POR_PAGINA,
        select: {
          id: true, numero: true, referencia: true, tipo: true, ambiente: true, parceiro_nome: true, card_code: true,
          valor_total: true, estado: true, doc_num: true, status_sap: true, cancelado: true, status_consultado_em: true,
          erro: true, enviado_por_nome: true, enviado_em: true,
          itens: {
            where: { tenantId },
            orderBy: { linha: "asc" },
            select: {
              valor: true,
              ativo: true,
              agendamento: {
                select: { data_hora: true, paciente: { select: { nome: true } }, procedimento: { select: { nome: true } } },
              },
            },
          },
        },
      }),
    ]);

    const data: DocumentoSapHistorico[] = docs.map((d) => ({
      id: d.id,
      numero: d.numero,
      referencia: d.referencia,
      tipo: d.tipo,
      ambiente: d.ambiente,
      parceiro: d.parceiro_nome,
      cardCode: d.card_code,
      total: Number(d.valor_total),
      estado: d.estado,
      docNum: d.doc_num,
      statusSap: d.status_sap,
      cancelado: d.cancelado,
      statusConsultadoEm: d.status_consultado_em?.toISOString() ?? null,
      erro: d.erro,
      enviadoPor: d.enviado_por_nome,
      enviadoEm: d.enviado_em.toISOString(),
      itens: d.itens.map((i) => ({
        descricao: `${i.agendamento.paciente.nome} · ${i.agendamento.data_hora.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}${i.agendamento.procedimento ? ` · ${i.agendamento.procedimento.nome}` : ""}`,
        valor: Number(i.valor),
        ativo: i.ativo,
      })),
    }));

    return NextResponse.json({ success: true, data, total, page, porPagina: POR_PAGINA });
  } catch (error) {
    const { ref, classificacao } = registrarErroApi(
      { rota: "/api/financeiro/sap/documentos", acao: "GET", tenantId: user?.tenant?.id, usuarioId: user?.id },
      error
    );
    return NextResponse.json(
      { success: false, error: classificacao.mensagem ?? "Erro interno do servidor", details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
