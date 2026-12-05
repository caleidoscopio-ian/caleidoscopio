/**
 * Gera atendimentos de TESTE na Clinica A para validar o envio em LOTE ao SAP
 * (Módulo 30): agrupamento por cardCode, linhas por atendimento e evidência do
 * que passou e do que foi recusado.
 *
 * Só toca a Clinica A (tenant fixo) e só o que ele mesmo cria: todo
 * atendimento leva a MARCA em `observacoes`. Nada que já existia é alterado.
 * `--remover` apaga os atendimentos marcados que NÃO foram enviados ao SAP
 * (os enviados ficam: item de pedido é onDelete Restrict — rastro financeiro).
 *
 * Usa só cadastros que já têm código SAP (levantados em 05/12/2026):
 *   HAPVIDA (externo 1 e 2) · "Procedimento 2" e "Sessão Psicologia - Particular"
 *   (código SAP) · Gabriel Coutinho (fornecedor + regras de repasse) ·
 *   joao teste (externo 1 e 2, usado como PARTICULAR via valor particular).
 *
 * Cenários (ver CENARIOS): com os 9 selecionados, o Gerar Faturamento deve
 * montar 2 pedidos (HAPVIDA com 4 linhas; joao teste particular com 2) e
 * recusar 3 (Em aberto; Unimed sem código; procedimento sem código).
 *
 * Rodar (bundle por causa dos imports com alias):
 *   npx esbuild tools/gerar-atendimentos-teste-sap.ts --bundle --platform=node \
 *     --format=cjs --outfile=<pasta temporária>/teste-sap.cjs --tsconfig=tsconfig.json \
 *     --external:@prisma/client
 *   node <pasta temporária>/teste-sap.cjs             # simulação (não grava)
 *   node <pasta temporária>/teste-sap.cjs --aplicar   # grava
 *   node <pasta temporária>/teste-sap.cjs --remover   # apaga os que ele criou e não foram enviados
 */

declare const process: {
  loadEnvFile: (p: string) => void;
  argv: string[];
  exit: (n: number) => void;
};
process.loadEnvFile(".env");

import type { StatusFinanceiro } from "@prisma/client";
import { instanteNoFuso } from "@/lib/datas-fuso";
import { prisma } from "@/lib/prisma";

const APLICAR = process.argv.includes("--aplicar");
const REMOVER = process.argv.includes("--remover");

const T = "cmo0h6yky000txal4htlrr3h2"; // Clinica A
const MARCA = "[TESTE SAP LOTE] Gerado por tools/gerar-atendimentos-teste-sap.ts — remover com --remover";

type Paciente = "joao" | "hapvida2" | "unimed";
type Proc = "proc2" | "psico" | "teste";
type Prof = "gabriel" | "semCodigo";

interface Cenario {
  n: number;
  paciente: Paciente;
  proc: Proc;
  prof: Prof;
  /** valor particular no atendimento (torna-o particular) */
  particular?: number;
  status: StatusFinanceiro;
  dia: string; // yyyy-MM-dd
  hora: string; // HH:mm
  esperado: string;
}

const CENARIOS: Cenario[] = [
  { n: 1, paciente: "joao", proc: "proc2", prof: "gabriel", status: "CONCILIADO", dia: "2026-11-16", hora: "08:00", esperado: "PV HAPVIDA ✓ · PC Gabriel ✓" },
  { n: 2, paciente: "hapvida2", proc: "proc2", prof: "gabriel", status: "CONCILIADO", dia: "2026-11-16", hora: "09:00", esperado: "PV HAPVIDA ✓ · PC Gabriel ✓" },
  { n: 3, paciente: "hapvida2", proc: "proc2", prof: "gabriel", status: "GLOSADO", dia: "2026-11-17", hora: "08:00", esperado: "PV HAPVIDA ✓ (glosado pode) · PC Gabriel ✓" },
  { n: 4, paciente: "joao", proc: "psico", prof: "gabriel", particular: 250, status: "FINALIZADO", dia: "2026-11-17", hora: "09:00", esperado: "PV joao particular ✓ · PC Gabriel ✓" },
  { n: 5, paciente: "joao", proc: "psico", prof: "gabriel", particular: 250, status: "FINALIZADO", dia: "2026-11-18", hora: "08:00", esperado: "PV joao particular ✓ (mesmo pedido do 4) · PC Gabriel ✓" },
  { n: 6, paciente: "hapvida2", proc: "proc2", prof: "gabriel", status: "EM_ABERTO", dia: "2026-11-18", hora: "09:00", esperado: "PV RECUSADO (Em aberto) · PC Gabriel ✓" },
  { n: 7, paciente: "unimed", proc: "proc2", prof: "gabriel", status: "CONCILIADO", dia: "2026-11-19", hora: "08:00", esperado: "PV e PC RECUSADOS (Unimed sem códigos externos)" },
  { n: 8, paciente: "joao", proc: "teste", prof: "gabriel", status: "CONCILIADO", dia: "2026-11-19", hora: "09:00", esperado: "PV e PC RECUSADOS (procedimento sem código SAP)" },
  { n: 9, paciente: "hapvida2", proc: "proc2", prof: "semCodigo", status: "CONCILIADO", dia: "2026-11-20", hora: "08:00", esperado: "PV HAPVIDA ✓ · PC RECUSADO (profissional sem código de fornecedor)" },
];

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

async function main() {
  if (REMOVER) {
    const marcados = await prisma.agendamento.findMany({
      where: { paciente: { tenantId: T }, observacoes: MARCA },
      select: { id: true, _count: { select: { itensSap: true } } },
    });
    const livres = marcados.filter((m) => m._count.itensSap === 0).map((m) => m.id);
    const enviados = marcados.length - livres.length;
    console.log(`Marcados: ${marcados.length} · sem envio ao SAP (serão apagados): ${livres.length} · já enviados (ficam): ${enviados}`);
    if (livres.length) {
      // histórico de status cai junto (onDelete Cascade)
      const r = await prisma.agendamento.deleteMany({ where: { id: { in: livres }, paciente: { tenantId: T }, observacoes: MARCA } });
      console.log(`Apagados: ${r.count}`);
    }
    return;
  }

  // ── cadastros (só leitura)
  const convenios = await prisma.convenio.findMany({ where: { tenantId: T }, select: { id: true, nome_fantasia: true, razao_social: true } });
  const conv = (nome: string) => convenios.find((c) => (c.nome_fantasia || c.razao_social).trim().toLowerCase() === nome);
  const hapvida = conv("hapvida");
  const unimed = conv("unimed");
  const procs = await prisma.procedimento.findMany({ where: { tenantId: T }, select: { id: true, nome: true } });
  const proc = (nome: string) => procs.find((p) => p.nome.trim() === nome);
  const profs = await prisma.profissional.findMany({ where: { tenantId: T, ativo: true }, select: { id: true, nome: true, especialidade: true } });
  const prof = (nome: string) => profs.find((p) => p.nome.trim() === nome);
  const pacs = await prisma.paciente.findMany({ where: { tenantId: T }, select: { id: true, nome: true, convenioId: true }, orderBy: { nome: "asc" } });
  const sala = await prisma.sala.findFirst({ where: { tenantId: T, ativo: true, filialId: { not: null } }, select: { id: true, nome: true, filialId: true }, orderBy: { nome: "asc" } });

  const mapa = {
    pac: {
      joao: pacs.find((p) => p.nome.trim().toLowerCase() === "joao teste"),
      hapvida2: pacs.find((p) => p.convenioId === hapvida?.id && p.nome.trim().toLowerCase() !== "joao teste"),
      unimed: pacs.find((p) => p.convenioId === unimed?.id),
    },
    proc: { proc2: proc("Procedimento 2"), psico: proc("Sessão Psicologia - Particular"), teste: proc("teste") },
    prof: { gabriel: prof("Gabriel Coutinho"), semCodigo: prof("Profissional Clinica A") },
  };
  const faltando = [
    !hapvida && "convênio HAPVIDA", !unimed && "convênio unimed", !sala && "sala com filial",
    ...Object.entries(mapa.pac).filter(([, v]) => !v).map(([k]) => `paciente ${k}`),
    ...Object.entries(mapa.proc).filter(([, v]) => !v).map(([k]) => `procedimento ${k}`),
    ...Object.entries(mapa.prof).filter(([, v]) => !v).map(([k]) => `profissional ${k}`),
  ].filter(Boolean);
  if (faltando.length) {
    console.log(`Cadastros não encontrados: ${faltando.join(", ")}. Nada foi feito.`);
    process.exit(1);
  }

  const tabela = await prisma.convenioTabela.findMany({ where: { tenantId: T, ativo: true }, select: { convenioId: true, procedimentoId: true, valor_convenio: true } });
  const precoTabela = (convenioId: string, procedimentoId: string) =>
    num(tabela.find((e) => e.convenioId === convenioId && e.procedimentoId === procedimentoId)?.valor_convenio);

  const existentes = await prisma.agendamento.count({ where: { paciente: { tenantId: T }, observacoes: MARCA } });
  if (existentes > 0) {
    console.log(`Já existem ${existentes} atendimentos de teste marcados. Rode --remover antes (ou use os que estão lá). Nada foi feito.`);
    process.exit(1);
  }

  const planos = CENARIOS.map((c) => {
    const p = mapa.pac[c.paciente]!;
    const pr = mapa.proc[c.proc]!;
    const pf = mapa.prof[c.prof]!;
    const [ano, mes, dia] = c.dia.split("-").map(Number);
    const [hora, minuto] = c.hora.split(":").map(Number);
    const inicio = instanteNoFuso(ano, mes, dia, hora, minuto);
    const fim = new Date(inicio.getTime() + 45 * 60000);
    const valor = c.particular ?? (p.convenioId ? precoTabela(p.convenioId, pr.id) : null);
    return { c, p, pr, pf, inicio, fim, valor };
  });

  console.log(`${APLICAR ? "APLICANDO" : "SIMULAÇÃO (nada é gravado)"} — Clinica A, sala "${sala!.nome}"\n`);
  for (const x of planos) {
    console.log(
      `#${x.c.n} ${x.c.dia} ${x.c.hora} · ${x.p.nome} · ${x.c.particular ? `PARTICULAR R$ ${x.c.particular}` : `convênio, R$ ${x.valor ?? "—"}`} · ` +
        `${x.pr.nome} · ${x.pf.nome} · ${x.c.status}\n    esperado: ${x.c.esperado}`
    );
  }
  if (!APLICAR) {
    console.log("\nSimulação. Para gravar: --aplicar");
    return;
  }

  let criados = 0;
  for (const x of planos) {
    await prisma.$transaction(async (tx) => {
      const ag = await tx.agendamento.create({
        data: {
          pacienteId: x.p.id,
          profissionalId: x.pf.id,
          salaId: sala!.id,
          filialId: sala!.filialId,
          procedimentoId: x.pr.id,
          data_hora: x.inicio,
          horario_fim: x.fim,
          duracao_minutos: 45,
          status: "ATENDIDO",
          hora_chegada: x.inicio,
          hora_inicio_real: x.inicio,
          hora_fim_real: x.fim,
          senha_nao_aplica: true,
          valor_particular: x.c.particular ?? null,
          valor_cobrado: x.valor,
          especialidade_snapshot: x.pf.especialidade,
          status_financeiro: x.c.status,
          observacoes: MARCA,
        },
        select: { id: true },
      });
      // Toda troca de status financeiro tem registro (api-patterns.md)
      if (x.c.status !== "EM_ABERTO") {
        await tx.historicoStatusFinanceiro.create({
          data: {
            tenantId: T,
            agendamentoId: ag.id,
            status_anterior: "EM_ABERTO",
            status_novo: x.c.status,
            origem: "MANUAL",
            usuario_nome: "Dados de teste SAP",
            observacao: "Atendimento de teste criado já neste status",
          },
        });
      }
    });
    criados++;
  }
  console.log(`\nCriados: ${criados}. Em Financeiro, filtre novembro/2026 (ou busque "joao teste") e selecione os 9.`);
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
