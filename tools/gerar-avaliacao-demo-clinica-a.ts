/**
 * Gera uma avaliação de demonstração na Clinica A para popular os gráficos de
 * resultado (AVA-03): "VB-MAPP (Demonstração)", com 3 níveis, 16 atividades
 * (domínios), 170 tarefas e sessões FINALIZADAS com respostas.
 *
 * Só toca a Clinica A (tenant fixo abaixo) e só o que ele mesmo cria: tudo
 * pendura na avaliação de demonstração, então `--remover` apaga a avaliação e
 * o cascade do schema leva níveis, atividades, tarefas, atribuições, sessões
 * e respostas — nada que já existia é alterado.
 *
 * As tarefas são genéricas ("Mando 1.3 — …"), não o texto do protocolo
 * VB-MAPP: o objetivo é ter volume e estrutura realistas para os gráficos.
 * A estrutura (domínios por nível, 5 marcos cada) segue a do VB-MAPP.
 *
 * O que as sessões demonstram:
 *   - Paciente 1: duas sessões (agosto e novembro), com evolução entre elas
 *   - joao teste: uma sessão só com Níveis 1 e 2 respondidos (o Nível 3 fica
 *     sem resposta, para a tela mostrar "sem resposta não é zero") e alguns N/A
 *
 * Rodar (bundle por causa dos imports com alias):
 *   npx esbuild tools/gerar-avaliacao-demo-clinica-a.ts --bundle --platform=node \
 *     --format=cjs --outfile=<pasta temporária>/demo-ava.cjs --tsconfig=tsconfig.json \
 *     --external:@prisma/client
 *   node <pasta temporária>/demo-ava.cjs             # simulação
 *   node <pasta temporária>/demo-ava.cjs --aplicar   # grava
 *   node <pasta temporária>/demo-ava.cjs --remover   # apaga tudo que ele criou
 */

declare const process: {
  loadEnvFile: (p: string) => void;
  argv: string[];
  exit: (n: number) => void;
};
process.loadEnvFile(".env");

import { instanteNoFuso } from "@/lib/datas-fuso";
import { prisma } from "@/lib/prisma";
import { randomUUID } from "node:crypto";

const APLICAR = process.argv.includes("--aplicar");
const REMOVER = process.argv.includes("--remover");

const T = "cmo0h6yky000txal4htlrr3h2"; // Clinica A
const NOME = "VB-MAPP (Demonstração)";
const MARCA = "Dados de demonstração (AVA-03) — remover com tools/gerar-avaliacao-demo-clinica-a.ts --remover";

const NIVEIS = [
  { descricao: "Nível 1", faixa: "0-18 meses" },
  { descricao: "Nível 2", faixa: "18-30 meses" },
  { descricao: "Nível 3", faixa: "30-48 meses" },
];

/** Domínio, frase genérica e em quais níveis aparece (estrutura do VB-MAPP) */
const DOMINIOS: { nome: string; descricao: string; niveis: number[] }[] = [
  { nome: "Mando", descricao: "pede itens, ações ou informações", niveis: [1, 2, 3] },
  { nome: "Tato", descricao: "nomeia objetos, ações e propriedades", niveis: [1, 2, 3] },
  { nome: "Ouvinte", descricao: "responde a instruções faladas", niveis: [1, 2, 3] },
  { nome: "Percepção Visual", descricao: "pareia e organiza estímulos visuais", niveis: [1, 2, 3] },
  { nome: "Brincar Independente", descricao: "brinca sozinho de forma funcional", niveis: [1, 2, 3] },
  { nome: "Brincar Social", descricao: "brinca e interage com pares", niveis: [1, 2, 3] },
  { nome: "Imitação Motora", descricao: "imita movimentos de um modelo", niveis: [1, 2] },
  { nome: "Ecoico", descricao: "repete sons, palavras e frases", niveis: [1, 2] },
  { nome: "Comportamento Vocal Espontâneo", descricao: "emite sons e palavras sem modelo", niveis: [1] },
  { nome: "Responder por Função e Classe", descricao: "identifica itens por função, característica ou classe", niveis: [2, 3] },
  { nome: "Intraverbal", descricao: "responde perguntas e completa frases", niveis: [2, 3] },
  { nome: "Rotinas e Habilidades de Grupo", descricao: "segue rotinas e participa em grupo", niveis: [2, 3] },
  { nome: "Estrutura Linguística", descricao: "combina palavras em frases", niveis: [2, 3] },
  { nome: "Leitura", descricao: "reconhece letras e palavras", niveis: [3] },
  { nome: "Escrita", descricao: "traça e copia letras", niveis: [3] },
  { nome: "Matemática", descricao: "identifica números e quantidades", niveis: [3] },
];

const MARCOS_POR_DOMINIO = 5;

/** PRNG determinístico: rodar duas vezes gera os mesmos dados */
function prng(semente: number) {
  let s = semente >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface PlanoSessao {
  paciente: string;
  data: { ano: number; mes: number; dia: number; hora: number };
  duracaoMin: number;
  /** Habilidade da criança por nível (0–1): chance de "Sempre" no marco 1 */
  habilidade: Record<number, number>;
  niveisRespondidos: number[];
  chanceNA: number;
  semente: number;
  observacoes: string;
}

const SESSOES: PlanoSessao[] = [
  {
    paciente: "Paciente 1",
    data: { ano: 2026, mes: 8, dia: 14, hora: 9 },
    duracaoMin: 95,
    habilidade: { 1: 0.7, 2: 0.35, 3: 0.1 },
    niveisRespondidos: [1, 2, 3],
    chanceNA: 0,
    semente: 11,
    observacoes: "Avaliação inicial. Bom engajamento nas tarefas do Nível 1; dificuldade em intraverbal.",
  },
  {
    paciente: "Paciente 1",
    data: { ano: 2026, mes: 11, dia: 10, hora: 14 },
    duracaoMin: 110,
    habilidade: { 1: 0.92, 2: 0.6, 3: 0.25 },
    niveisRespondidos: [1, 2, 3],
    chanceNA: 0,
    semente: 23,
    observacoes: "Reavaliação após 3 meses de intervenção. Avanço claro em mando e tato no Nível 2.",
  },
  {
    paciente: "joao teste",
    data: { ano: 2026, mes: 10, dia: 20, hora: 10 },
    duracaoMin: 80,
    habilidade: { 1: 0.55, 2: 0.2 },
    niveisRespondidos: [1, 2],
    chanceNA: 0.06,
    semente: 37,
    observacoes: "Nível 3 não aplicado nesta sessão. Alguns itens marcados como não se aplica.",
  },
];

/** Pontuação de um marco: mais difícil quanto maior o marco e o domínio "pesado" */
function pontuar(sorteio: () => number, base: number, marco: number, pesoDominio: number, chanceNA: number) {
  if (chanceNA > 0 && sorteio() < chanceNA) return -1;
  const p = Math.max(0, Math.min(1, base - (marco - 1) * 0.12 - pesoDominio));
  const r = sorteio();
  if (r < p) return 100;
  if (r < p + 0.3) return 50;
  return 0;
}

async function remover() {
  const avs = await prisma.avaliacao.findMany({
    where: { tenantId: T, nome: NOME, observacao: MARCA },
    select: { id: true, _count: { select: { tarefas: true, sessoes: true } } },
  });
  if (avs.length === 0) {
    console.log("Nada a remover: a avaliação de demonstração não existe.");
    return;
  }
  for (const a of avs) {
    console.log(`Removendo avaliação ${a.id} (${a._count.tarefas} tarefas, ${a._count.sessoes} sessões)...`);
    // tenant-ok: id vem da consulta acima, já filtrada por tenantId e marca
    await prisma.avaliacao.delete({ where: { id: a.id } });
  }
  console.log("Removido. Níveis, atividades, tarefas, atribuições, sessões e respostas saem em cascata.");
}

async function main() {
  if (REMOVER) {
    await remover();
    return;
  }

  const existente = await prisma.avaliacao.findFirst({ where: { tenantId: T, nome: NOME } });
  if (existente) {
    console.log(`A avaliação "${NOME}" já existe na Clinica A (${existente.id}). Rode com --remover antes.`);
    process.exit(1);
  }

  const profissional = await prisma.profissional.findFirst({
    where: { tenantId: T, ativo: true, nome: "Profissional Clinica A" },
  });
  if (!profissional) throw new Error('Profissional "Profissional Clinica A" não encontrado');

  const nomes = [...new Set(SESSOES.map((s) => s.paciente))];
  const pacientes = await prisma.paciente.findMany({
    where: { tenantId: T, ativo: true, nome: { in: nomes } },
    select: { id: true, nome: true },
  });
  const pacientePorNome = new Map(pacientes.map((p) => [p.nome, p.id]));
  for (const n of nomes) if (!pacientePorNome.has(n)) throw new Error(`Paciente "${n}" não encontrado`);

  // ── Estrutura ─────────────────────────────────────────────────────────────
  const avaliacaoId = randomUUID();
  const niveis = NIVEIS.map((n, i) => ({ id: randomUUID(), avaliacaoId, ordem: i + 1, descricao: n.descricao, faixa_etaria: n.faixa }));
  const habilidades = DOMINIOS.map((d, i) => ({ id: randomUUID(), avaliacaoId, ordem: i + 1, habilidade: d.nome }));
  const pontuacoes = [
    { tipo: "NUNCA_0" as const, valor: 0 },
    { tipo: "AS_VEZES_50" as const, valor: 50 },
    { tipo: "SEMPRE_100" as const, valor: 100 },
    { tipo: "NAO_SE_APLICA" as const, valor: -1 },
  ].map((p, i) => ({ id: randomUUID(), avaliacaoId, ordem: i + 1, ...p }));

  // Tarefas em ordem de aplicação: nível › domínio › marco
  const tarefas: {
    id: string; avaliacaoId: string; nivelId: string; habilidadeId: string;
    pergunta: string; descricao: string; ordem: number; numero: number;
    _nivel: number; _dominio: number; _marco: number;
  }[] = [];
  let ordem = 0;
  NIVEIS.forEach((_, ni) => {
    const nivel = ni + 1;
    DOMINIOS.forEach((d, di) => {
      if (!d.niveis.includes(nivel)) return;
      for (let m = 1; m <= MARCOS_POR_DOMINIO; m++) {
        const numero = (nivel - 1) * MARCOS_POR_DOMINIO + m;
        tarefas.push({
          id: randomUUID(),
          avaliacaoId,
          nivelId: niveis[ni].id,
          habilidadeId: habilidades[di].id,
          pergunta: `${d.nome} ${nivel}.${m} — ${d.descricao} (marco ${m} de ${MARCOS_POR_DOMINIO})`,
          descricao: `Tarefa de demonstração do domínio ${d.nome}, Nível ${nivel}.`,
          ordem: ++ordem,
          numero,
          _nivel: nivel,
          _dominio: di,
          _marco: m,
        });
      }
    });
  });

  // ── Sessões e respostas ───────────────────────────────────────────────────
  const sessoes = SESSOES.map((s) => {
    const sorteio = prng(s.semente);
    // Cada domínio tem um "peso" próprio por sessão: o perfil não fica plano
    const pesoDominio = DOMINIOS.map(() => (sorteio() - 0.4) * 0.35);
    const iniciada = instanteNoFuso(s.data.ano, s.data.mes, s.data.dia, s.data.hora, 0);
    const finalizada = new Date(iniciada.getTime() + s.duracaoMin * 60000);
    const id = randomUUID();
    const respostas = tarefas
      .filter((t) => s.niveisRespondidos.includes(t._nivel))
      .map((t) => ({
        id: randomUUID(),
        sessaoId: id,
        tarefaId: t.id,
        pontuacao: pontuar(sorteio, s.habilidade[t._nivel] ?? 0, t._marco, pesoDominio[t._dominio], s.chanceNA),
        observacao: null as string | null,
        createdAt: finalizada,
        updatedAt: finalizada,
      }));
    return {
      plano: s,
      sessao: {
        id,
        pacienteId: pacientePorNome.get(s.paciente)!,
        avaliacaoId,
        profissionalId: profissional.id,
        iniciada_em: iniciada,
        finalizada_em: finalizada,
        observacoes_gerais: s.observacoes,
        status: "FINALIZADA" as const,
        createdAt: iniciada,
        updatedAt: finalizada,
      },
      respostas,
    };
  });

  // ── Relatório ─────────────────────────────────────────────────────────────
  console.log(`Clinica A · avaliação "${NOME}"`);
  console.log(`  ${niveis.length} níveis · ${habilidades.length} atividades · ${tarefas.length} tarefas · escala 0/50/100 + N/A`);
  for (const n of NIVEIS.map((_, i) => i + 1)) {
    console.log(`    Nível ${n}: ${tarefas.filter((t) => t._nivel === n).length} tarefas`);
  }
  console.log(`  profissional: ${profissional.nome}`);
  for (const { plano, sessao, respostas } of sessoes) {
    const cont = (v: number) => respostas.filter((r) => r.pontuacao === v).length;
    const validas = respostas.filter((r) => r.pontuacao >= 0);
    const media = validas.reduce((a, r) => a + r.pontuacao, 0) / Math.max(1, validas.length);
    console.log(
      `  sessão ${plano.paciente} ${sessao.iniciada_em.toISOString().slice(0, 10)}: ` +
        `${respostas.length} respostas · 100=${cont(100)} 50=${cont(50)} 0=${cont(0)} N/A=${cont(-1)} · média ${media.toFixed(1)}%`
    );
  }

  if (!APLICAR) {
    console.log("\nSimulação encerrada. Rode com --aplicar para gravar.");
    return;
  }

  await prisma.$transaction(
    async (tx) => {
      await tx.avaliacao.create({
        data: { id: avaliacaoId, tenantId: T, tipo: "AQUISICAO_HABILIDADES", nome: NOME, observacao: MARCA },
      });
      await tx.avaliacaoNivel.createMany({ data: niveis });
      await tx.avaliacaoHabilidade.createMany({ data: habilidades });
      await tx.avaliacaoPontuacao.createMany({ data: pontuacoes });
      await tx.avaliacaoTarefa.createMany({
        data: tarefas.map(({ _nivel, _dominio, _marco, ...t }) => {
          void _nivel; void _dominio; void _marco;
          return t;
        }),
      });
      await tx.pacienteAvaliacao.createMany({
        data: nomes.map((n) => ({
          id: randomUUID(),
          pacienteId: pacientePorNome.get(n)!,
          avaliacaoId,
          atribuida_por: profissional.usuarioId ?? profissional.id,
        })),
      });
      await tx.sessaoAvaliacao.createMany({ data: sessoes.map((s) => s.sessao) });
      await tx.respostaTarefa.createMany({ data: sessoes.flatMap((s) => s.respostas) });
    },
    { timeout: 60000 }
  );

  console.log(`\nGravado. Avaliação ${avaliacaoId}.`);
  for (const { plano, sessao } of sessoes) {
    console.log(`  ${plano.paciente}: /historico-sessoes/avaliacao/${sessao.id}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
