/**
 * Recupera as guias GLOSADAS já importadas que não viraram glosa no
 * Detalhamento (antes de 29/11/2026 só a guia casada com atendimento virava
 * glosa) e calcula o prazo de recurso das glosas pendentes que não têm.
 *
 * Só CRIA glosas e PREENCHE campos vazios — nunca apaga, nunca muda status,
 * valor ou vínculo de glosa existente. Usa a mesma função da importação
 * (`sincronizarGlosasDoDemonstrativo`), então o resultado é o que uma
 * reimportação produziria.
 *
 * Simulação = roda tudo numa transação e DESFAZ no fim: mostra o resultado
 * exato sem gravar.
 *
 *   npx esbuild tools/backfill-glosas-das-guias.ts --bundle --platform=node \
 *     --format=cjs --outfile=<tmp>/bf.cjs --tsconfig=tsconfig.json --external:@prisma/client
 *   node <tmp>/bf.cjs            # simulação
 *   node <tmp>/bf.cjs --aplicar  # grava
 */

declare const process: { loadEnvFile: (p: string) => void; argv: string[]; exit: (n: number) => void };
process.loadEnvFile(".env");

import { prisma } from "@/lib/prisma";
import { sincronizarGlosasDoDemonstrativo } from "@/lib/glosas/da-guia";
import { calcularPrazoRecurso, PRAZO_RECURSO_PADRAO_DIAS } from "@/lib/glosas/prazo";

const APLICAR = process.argv.includes("--aplicar");

class Desfazer extends Error {}

async function main() {
  const antes = await prisma.glosa.count();
  let criadas = 0, religadas = 0, prazos = 0;

  try {
    await prisma.$transaction(
      async (tx) => {
        const importacoes = await tx.demonstrativoImportacao.findMany({
          select: { id: true, tenantId: true, convenioId: true, operadora_nome: true },
          orderBy: { createdAt: "asc" },
        });
        for (const imp of importacoes) {
          const r = await sincronizarGlosasDoDemonstrativo(tx, {
            tenantId: imp.tenantId,
            demonstrativoId: imp.id,
            convenioId: imp.convenioId,
            usuario: { id: "sistema", nome: "Sistema (recuperação de guias glosadas)" },
          });
          if (r.criadas || r.religadas) {
            console.log(`  ${imp.operadora_nome}: ${r.criadas} criada(s), ${r.religadas} religada(s)`);
          }
          criadas += r.criadas;
          religadas += r.religadas;
        }

        // Prazo para as pendentes antigas sem prazo: data da glosa + prazo do convênio
        const semPrazo = await tx.glosa.findMany({
          where: { status: "PENDENTE", prazo_recurso: null },
          select: { id: true, data_glosa: true, convenio: { select: { prazo_recurso_dias: true } } },
        });
        for (const g of semPrazo) {
          // tenant-ok: id vem da consulta acima; só preenche campo vazio
          await tx.glosa.update({
            where: { id: g.id },
            data: { prazo_recurso: calcularPrazoRecurso(g.data_glosa, g.convenio?.prazo_recurso_dias ?? PRAZO_RECURSO_PADRAO_DIAS) },
          });
          prazos++;
        }

        const depois = await tx.glosa.count();
        console.log(`\nGlosas: ${antes} → ${depois} (+${depois - antes}) · religadas ${religadas} · prazos calculados ${prazos}`);
        const resumo = await tx.glosa.findMany({
          where: { agendamentoId: null },
          select: { valor_glosado: true, prazo_recurso: true, paciente: { select: { nome: true } } },
        });
        for (const g of resumo) {
          console.log(
            `  sem atendimento: R$ ${Number(g.valor_glosado).toFixed(2)} · paciente ${g.paciente ? "identificado" : "não identificado"} · prazo ${g.prazo_recurso?.toISOString().slice(0, 10)}`
          );
        }

        if (!APLICAR) throw new Desfazer();
      },
      { timeout: 120_000 }
    );
    console.log("\nGravado.");
  } catch (e) {
    if (e instanceof Desfazer) {
      console.log("\nSimulação: nada foi gravado (transação desfeita). Rode com --aplicar para gravar.");
      return;
    }
    throw e;
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
