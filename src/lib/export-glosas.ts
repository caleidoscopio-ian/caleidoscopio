"use client";

import type { Glosa, GlosaResumo } from "@/types/glosa";
import { CATEGORIA_GLOSA_LABEL, STATUS_GLOSA_LABEL } from "@/types/glosa";
import { formatBRL } from "@/lib/preco-procedimento";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

function fmtDt(iso: string | null): string {
  if (!iso) return "";
  return format(new Date(iso), "dd/MM/yyyy", { locale: ptBR });
}

function esc(v: string | null | undefined): string {
  if (!v) return "";
  const s = String(v);
  return s.includes(";") || s.includes('"') || s.includes("\n")
    ? `"${s.replace(/"/g, '""')}"`
    : s;
}

function fmtVal(v: number | null): string {
  if (v === null) return "";
  return String(v).replace(".", ",");
}

// ── CSV ─────────────────────────────────────────────────────────────────────

export function exportarGlosasCSV(
  linhas: Glosa[],
  periodo: { inicio: string; fim: string }
): void {
  const cabecalho = [
    "Data Glosa", "Data Atendimento", "Paciente", "Profissional", "Procedimento",
    "Convênio", "Categoria", "Código Glosa", "Motivo", "Status",
    "Valor Cobrado", "Valor Glosado", "Valor Recuperado", "Observações",
  ];

  const rows = linhas.map((l) => [
    esc(fmtDt(l.data_glosa)),
    esc(fmtDt(l.data_atendimento)),
    esc(l.paciente.nome),
    esc(l.profissional?.nome ?? ""),
    esc(l.procedimento?.nome ?? ""),
    esc(l.convenio?.nome ?? "Particular"),
    esc(CATEGORIA_GLOSA_LABEL[l.categoria]),
    esc(l.codigo_glosa ?? ""),
    esc(l.motivo),
    esc(STATUS_GLOSA_LABEL[l.status]),
    esc(fmtVal(l.valor_cobrado)),
    esc(fmtVal(l.valor_glosado)),
    esc(l.valor_recuperado !== null ? fmtVal(l.valor_recuperado) : ""),
    esc(l.observacoes ?? ""),
  ]);

  const conteudo = "﻿" + [cabecalho, ...rows].map((r) => r.join(";")).join("\r\n");
  const blob = new Blob([conteudo], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `glosas_${fmtDt(periodo.inicio).replace(/\//g, "-")}_${fmtDt(periodo.fim).replace(/\//g, "-")}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── PDF ─────────────────────────────────────────────────────────────────────

export interface ContextoPdfGlosas {
  /** Nome da clínica — o PDF circula fora da tela e precisa dizer de onde veio */
  clinica?: string | null;
  /** Filtros ativos, já em texto ("Convênio: Unimed", "Situação: Prazo vencido") */
  filtros?: string[];
}

const MARGEM = 14;

/**
 * PDF do Detalhamento de glosas — mesmo cabeçalho da Central de Relatórios
 * (logo, clínica, título, período, filtros) e mesmo rodapé, para os relatórios
 * do sistema saírem com a mesma cara.
 */
export async function exportarGlosasPDF(
  linhas: Glosa[],
  periodo: { inicio: string; fim: string },
  resumo: GlosaResumo,
  ctx: ContextoPdfGlosas = {}
): Promise<void> {
  const { default: jsPDF } = await import("jspdf");
  const { default: autoTable } = await import("jspdf-autotable");
  const { carregarLogo } = await import("@/lib/relatorios/exportacao");

  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const largura = doc.internal.pageSize.getWidth();
  const periodoStr = periodo.inicio && periodo.fim ? `${fmtDt(periodo.inicio)} a ${fmtDt(periodo.fim)}` : "todo o período";

  // ── Cabeçalho ─────────────────────────────────────────────────────────────
  const logo = await carregarLogo();
  const LOGO_MM = 26;
  let x = MARGEM;
  let alturaLogo = 0;
  if (logo) {
    try {
      const altura = LOGO_MM * logo.proporcao;
      doc.addImage(logo.dataUrl, "PNG", MARGEM, 10, LOGO_MM, altura);
      x = MARGEM + LOGO_MM + 6;
      alturaLogo = 10 + altura;
    } catch {
      x = MARGEM; // logo corrompida não derruba o relatório
    }
  }

  let y = 14;
  if (ctx.clinica) {
    doc.setFontSize(9).setFont("helvetica", "bold").setTextColor(100);
    doc.text(ctx.clinica.toUpperCase(), x, y);
    doc.setTextColor(0);
    y += 6;
  }
  doc.setFontSize(14).setFont("helvetica", "bold");
  doc.text("Atendimentos Glosados", x, y);
  y += 6;
  doc.setFontSize(9).setFont("helvetica", "normal").setTextColor(80);
  doc.text(`Período: ${periodoStr}`, x, y);
  y += 5;
  const filtros = (ctx.filtros ?? []).filter(Boolean);
  if (filtros.length > 0) {
    doc.setFontSize(8);
    const linhasFiltro = doc.splitTextToSize(`Filtros: ${filtros.join("   ·   ")}`, largura - x - MARGEM) as string[];
    doc.text(linhasFiltro, x, y);
    y += 4 * linhasFiltro.length + 1;
  }
  doc.setTextColor(0);

  const yLinha = Math.max(y + 1, alturaLogo + 3);
  doc.setDrawColor(210).setLineWidth(0.3);
  doc.line(MARGEM, yLinha, largura - MARGEM, yLinha);

  // ── Totais ────────────────────────────────────────────────────────────────
  const yTotais = yLinha + 6;
  doc.setFontSize(8).setFont("helvetica", "bold");
  const totais = [
    `Glosas: ${resumo.total_glosas}`,
    `Glosado: ${formatBRL(resumo.valor_glosado_total)}`,
    `Recuperado: ${formatBRL(resumo.valor_recuperado_total)}`,
    `Em recurso: ${formatBRL(resumo.valor_em_recurso)}`,
    `Taxa de recuperação: ${Math.round(resumo.taxa_recuperacao * 100)}%`,
    `Taxa de glosa: ${Math.round(resumo.taxa_glosa * 100)}%`,
  ];
  const larguraTotal = (largura - MARGEM * 2) / totais.length;
  totais.forEach((t, i) => doc.text(t, MARGEM + i * larguraTotal, yTotais));
  doc.setFont("helvetica", "normal");

  // ── Tabela ────────────────────────────────────────────────────────────────
  const prazoTexto = (l: Glosa): string => {
    if (l.status !== "PENDENTE" || l.dias_para_prazo === null) return "—";
    const d = l.dias_para_prazo;
    if (d < 0) return `Vencida (${fmtDt(l.prazo_recurso)})`;
    if (d === 0) return "Vence hoje";
    return `${fmtDt(l.prazo_recurso)} (${d}d)`;
  };

  autoTable(doc, {
    startY: yTotais + 5,
    margin: { left: MARGEM, right: MARGEM, bottom: 14 },
    styles: { fontSize: 7, cellPadding: 1.5, overflow: "linebreak" },
    headStyles: { fillColor: [59, 130, 246], textColor: 255, fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: {
      0: { cellWidth: 18 }, 1: { cellWidth: 18 }, 2: { cellWidth: 36 },
      8: { halign: "right" }, 9: { halign: "right" }, 10: { halign: "right" },
    },
    head: [[
      "Data glosa", "Dt. atend.", "Paciente", "Profissional", "Procedimento",
      "Convênio", "Categoria", "Status", "Cobrado", "Glosado", "Recuperado", "Prazo recurso",
    ]],
    body: linhas.map((l) => [
      fmtDt(l.data_glosa),
      fmtDt(l.data_atendimento) || "—",
      l.sem_vinculo ? `${l.paciente.nome} (sem atendimento)` : l.paciente.nome,
      l.profissional?.nome ?? "—",
      l.procedimento?.nome ?? "—",
      l.convenio?.nome ?? "Particular",
      CATEGORIA_GLOSA_LABEL[l.categoria],
      STATUS_GLOSA_LABEL[l.status],
      formatBRL(l.valor_cobrado),
      formatBRL(l.valor_glosado),
      l.valor_recuperado !== null ? formatBRL(l.valor_recuperado) : "—",
      prazoTexto(l),
    ]),
    didParseCell: (d) => {
      if (d.section !== "body") return;
      // "—" em cinza para não parecer zero; prazo vencido em vermelho
      if (d.cell.text.join("") === "—") d.cell.styles.textColor = 150;
      if (d.column.index === 9) d.cell.styles.textColor = [190, 40, 60];
      // "Vencida (…)" e "Vence hoje" em vermelho
      if (d.column.index === 11 && d.cell.text.join("").startsWith("Venc")) d.cell.styles.textColor = [190, 40, 60];
    },
    didDrawPage: (hook) => {
      doc.setFontSize(7).setFont("helvetica", "normal").setTextColor(100);
      doc.text(
        `Página ${hook.pageNumber} de ${doc.getNumberOfPages()}`,
        largura - MARGEM,
        doc.internal.pageSize.getHeight() - 8,
        { align: "right" }
      );
      doc.text(
        [ctx.clinica, `Gerado em ${format(new Date(), "dd/MM/yyyy HH:mm", { locale: ptBR })}`].filter(Boolean).join("  ·  "),
        MARGEM,
        doc.internal.pageSize.getHeight() - 8
      );
      doc.setTextColor(0);
    },
  });

  doc.save(`glosas_${fmtDt(periodo.inicio).replace(/\//g, "-")}_${fmtDt(periodo.fim).replace(/\//g, "-")}.pdf`);
}
