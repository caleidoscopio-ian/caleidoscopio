/**
 * PDF do resultado de uma sessão de avaliação (AVA-03).
 *
 * Desenhado com primitivas do jsPDF (texto, tabela, retângulo), não com
 * captura de tela: o arquivo sai nítido em qualquer impressora, pesa pouco e
 * não depende do tema (claro/escuro) de quem exportou. Os números vêm das
 * mesmas funções de `@/lib/resultado-avaliacao` que alimentam a tela.
 */

import { carregarLogo } from "@/lib/relatorios/exportacao";
import {
  NA,
  formatarPercentual,
  type DesempenhoAtividade,
  type FaixaEscala,
  type LinhaDistribuicao,
  type Resumo,
} from "@/lib/resultado-avaliacao";

export interface ContextoPdfAvaliacao {
  clinica?: string | null;
  avaliacao: string;
  paciente: string;
  profissional: string;
  dataHora: string;
  status: string;
  resumo: Resumo;
  faixas: FaixaEscala[];
  distribuicao: LinhaDistribuicao[];
  /** Uma seção por nível (ou uma só, "Avaliação completa", sem níveis) */
  niveis: { rotulo: string; atividades: DesempenhoAtividade[] }[];
  observacoes?: string | null;
}

// Rampa ordinal do modo claro (mesma de `.viz-escala`): papel é sempre claro
const RAMPA: [number, number, number][] = [
  [0x86, 0xb6, 0xef],
  [0x55, 0x98, 0xe7],
  [0x2a, 0x78, 0xd6],
  [0x1c, 0x5c, 0xab],
  [0x10, 0x42, 0x81],
];
const CINZA_NA: [number, number, number] = [0x9a, 0xa3, 0xbb];
const TRILHO: [number, number, number] = [0xee, 0xf1, 0xf8];

function corRgb(faixa: FaixaEscala, faixas: FaixaEscala[]): [number, number, number] {
  if (faixa.valor === NA) return CINZA_NA;
  const n = faixas.filter((f) => f.valor !== NA).length;
  const passo = n <= 1 ? 4 : Math.round((faixa.posicao * 4) / (n - 1));
  return RAMPA[passo];
}

export async function exportarResultadoAvaliacaoPDF(ctx: ContextoPdfAvaliacao): Promise<void> {
  const { default: jsPDF } = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const largura = doc.internal.pageSize.getWidth();
  const MARGEM = 14;
  const util = largura - MARGEM * 2;

  // ── Cabeçalho ─────────────────────────────────────────────────────────────
  const logo = await carregarLogo();
  const LOGO_MM = 24;
  let x = MARGEM;
  let alturaLogo = 0;
  if (logo) {
    try {
      const altura = LOGO_MM * logo.proporcao;
      doc.addImage(logo.dataUrl, "PNG", MARGEM, 10, LOGO_MM, altura);
      x = MARGEM + LOGO_MM + 6;
      alturaLogo = 10 + altura;
    } catch {
      x = MARGEM;
    }
  }

  let y = 14;
  if (ctx.clinica) {
    doc.setFont("helvetica", "bold").setFontSize(8.5).setTextColor(110);
    doc.text(ctx.clinica.toUpperCase(), x, y);
    y += 5.5;
  }
  doc.setFont("helvetica", "bold").setFontSize(14).setTextColor(20);
  doc.text(`Resultado da Avaliação — ${ctx.avaliacao}`, x, y, { maxWidth: largura - x - MARGEM });
  y += 6;
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(80);
  doc.text(`Paciente: ${ctx.paciente}`, x, y);
  y += 4.5;
  doc.text(`Terapeuta: ${ctx.profissional}   ·   ${ctx.dataHora}   ·   ${ctx.status}`, x, y);
  y += 4;

  const yLinha = Math.max(y + 1, alturaLogo + 3);
  doc.setDrawColor(215).setLineWidth(0.3);
  doc.line(MARGEM, yLinha, largura - MARGEM, yLinha);

  // ── Resumo do desempenho ──────────────────────────────────────────────────
  y = yLinha + 6;
  doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(120);
  doc.text("RESUMO DO DESEMPENHO", MARGEM, y);
  y += 3;
  const cartoes = [
    { valor: formatarPercentual(ctx.resumo.media), rotulo: "Média geral" },
    { valor: String(ctx.resumo.respondidas), rotulo: `Respondidas (de ${ctx.resumo.total})` },
    { valor: String(ctx.resumo.naoAplicavel), rotulo: "N/A" },
    { valor: String(ctx.resumo.semResposta), rotulo: "Sem resposta" },
  ];
  const larguraCartao = (util - 3 * 3) / 4;
  cartoes.forEach((c, i) => {
    const cx = MARGEM + i * (larguraCartao + 3);
    doc.setFillColor(244, 246, 252).roundedRect(cx, y, larguraCartao, 16, 2, 2, "F");
    doc.setFont("helvetica", "bold").setFontSize(14).setTextColor(20);
    doc.text(c.valor, cx + larguraCartao / 2, y + 7.5, { align: "center" });
    doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(100);
    doc.text(c.rotulo, cx + larguraCartao / 2, y + 12.5, { align: "center" });
  });
  y += 22;

  // ── Distribuição ──────────────────────────────────────────────────────────
  doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(120);
  doc.text("DISTRIBUIÇÃO DAS PONTUAÇÕES", MARGEM, y);
  y += 2;
  const BARRA_COL = 2;
  autoTable(doc, {
    startY: y,
    margin: { left: MARGEM, right: MARGEM },
    head: [["Pontuação", "Quantidade", ""]],
    body: ctx.distribuicao.map((d) => [
      d.faixa.rotulo,
      `${d.quantidade} (${formatarPercentual(d.percentual, 0)})`,
      "",
    ]),
    styles: { fontSize: 8.5, cellPadding: 1.8, textColor: 40 },
    headStyles: { fillColor: [244, 246, 252], textColor: 90, fontStyle: "bold" },
    columnStyles: { 0: { cellWidth: 52 }, 1: { cellWidth: 30, halign: "right" } },
    didDrawCell: (data) => {
      if (data.section !== "body" || data.column.index !== BARRA_COL) return;
      const linha = ctx.distribuicao[data.row.index];
      const bx = data.cell.x + 2;
      const bw = data.cell.width - 4;
      const by = data.cell.y + data.cell.height / 2 - 1.5;
      doc.setFillColor(...TRILHO).roundedRect(bx, by, bw, 3, 1.5, 1.5, "F");
      if (linha.percentual > 0) {
        doc.setFillColor(...corRgb(linha.faixa, ctx.faixas));
        doc.roundedRect(bx, by, Math.max(3, (bw * linha.percentual) / 100), 3, 1.5, 1.5, "F");
      }
    },
  });

  // ── Por nível › atividade ─────────────────────────────────────────────────
  const MEDIA_COL = 2 + ctx.faixas.length;
  for (const nivel of ctx.niveis) {
    const anterior = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
    let yNivel = (anterior?.finalY ?? y) + 8;
    if (yNivel > doc.internal.pageSize.getHeight() - 40) {
      doc.addPage();
      yNivel = 18;
    }
    doc.setFont("helvetica", "bold").setFontSize(10).setTextColor(20);
    doc.text(nivel.rotulo, MARGEM, yNivel);

    autoTable(doc, {
      startY: yNivel + 2,
      margin: { left: MARGEM, right: MARGEM },
      head: [["Atividade", "Respondidas", ...ctx.faixas.map((f) => f.rotulo), "Média"]],
      body: nivel.atividades.map((a) => [
        a.rotulo,
        `${a.respondidas}/${a.totalTarefas}`,
        ...ctx.faixas.map((f) => (a.respondidas > 0 ? formatarPercentual(a.percentuais[f.valor], 0) : "—")),
        formatarPercentual(a.media),
      ]),
      styles: { fontSize: 7.5, cellPadding: 1.6, textColor: 40, valign: "middle" },
      headStyles: { fillColor: [244, 246, 252], textColor: 90, fontStyle: "bold", fontSize: 7 },
      columnStyles: {
        0: { cellWidth: 52 },
        1: { halign: "center" },
        [MEDIA_COL]: { cellWidth: 34, halign: "right" },
      },
      didParseCell: (data) => {
        if (data.section === "body" && data.column.index > 1 && data.column.index < MEDIA_COL) {
          data.cell.styles.halign = "center";
        }
        // a média ganha uma barra à esquerda do número
        if (data.section === "body" && data.column.index === MEDIA_COL) {
          data.cell.styles.cellPadding = { top: 1.6, bottom: 1.6, right: 1.6, left: 16 };
        }
      },
      didDrawCell: (data) => {
        if (data.section !== "body" || data.column.index !== MEDIA_COL) return;
        const media = nivel.atividades[data.row.index]?.media;
        const bx = data.cell.x + 1.6;
        const by = data.cell.y + data.cell.height / 2 - 1.2;
        doc.setFillColor(...TRILHO).roundedRect(bx, by, 13, 2.4, 1.2, 1.2, "F");
        if (media !== null && media !== undefined && media > 0) {
          doc.setFillColor(...RAMPA[3]).roundedRect(bx, by, Math.max(2.4, (13 * media) / 100), 2.4, 1.2, 1.2, "F");
        }
      },
    });
  }

  // ── Observações ───────────────────────────────────────────────────────────
  if (ctx.observacoes) {
    const anterior = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
    let yObs = (anterior?.finalY ?? y) + 8;
    const linhas = doc.setFontSize(8.5).splitTextToSize(ctx.observacoes, util) as string[];
    if (yObs + 6 + linhas.length * 4 > doc.internal.pageSize.getHeight() - 16) {
      doc.addPage();
      yObs = 18;
    }
    doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(120);
    doc.text("OBSERVAÇÕES GERAIS", MARGEM, yObs);
    doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(40);
    doc.text(linhas, MARGEM, yObs + 5);
  }

  // ── Rodapé ────────────────────────────────────────────────────────────────
  const paginas = doc.getNumberOfPages();
  const emitido = new Date().toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  for (let i = 1; i <= paginas; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal").setFontSize(7.5).setTextColor(140);
    const yRodape = doc.internal.pageSize.getHeight() - 8;
    doc.text(`Emitido em ${emitido}`, MARGEM, yRodape);
    doc.text(`Página ${i} de ${paginas}`, largura - MARGEM, yRodape, { align: "right" });
  }

  const nomeArquivo = `avaliacao-${ctx.avaliacao}-${ctx.paciente}`
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  doc.save(`${nomeArquivo}.pdf`);
}
