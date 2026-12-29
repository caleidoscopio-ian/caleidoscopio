---
paths:
  - "src/**/*.ts"
  - "src/**/*.tsx"
---

# TypeScript & Prisma — Regras de Tipagem

## Regra Zero: NUNCA usar `any`

O projeto usa `@typescript-eslint/no-explicit-any`. Alternativas em ordem de preferência:

1. **Prisma-generated types** (melhor)
2. **Interfaces específicas**
3. **`Record<string, unknown>`**
4. **`unknown` com type guards**

## Tipos Prisma — Padrões

```typescript
import { Prisma } from '@prisma/client';

// WHERE  → Prisma.ModelWhereInput
// SELECT → Prisma.ModelSelect
// INCLUDE → Prisma.ModelInclude
// CREATE → Prisma.ModelCreateInput
// UPDATE → Prisma.ModelUpdateInput
// ORDER  → Prisma.ModelOrderByWithRelationInput
// UNIQUE → Prisma.ModelWhereUniqueInput
```

Exemplo concreto:
```typescript
const where: Prisma.PacienteWhereInput = { tenantId, nome: { contains: busca } };
const include: Prisma.PacienteInclude = { atividades: true };
const orderBy: Prisma.PacienteOrderByWithRelationInput = { nome: 'asc' };
```

## Enums — Sempre Validar Antes de Usar

Query params são strings. Validar antes de cast:

```typescript
const status = searchParams.get('status');
if (status && ['EM_ANDAMENTO', 'FINALIZADA', 'CANCELADA'].includes(status)) {
  whereClause.status = status as StatusSessao;
}
```

Enums do projeto: `StatusConciliacao` (CONCILIADO, CONCILIADO_GLOSA, NAO_ENCONTRADO, REVISAR), `StatusSessao`, `StatusProgresso`, `FaseAtividade`, `StatusAgendamento`, `TipoEncaminhamento`, `StatusEncaminhamento`, `TipoRelatorio`, `TipoAnexo`, `TipoRecompensa`, `TipoAvaliacao`, `CategoriaGlosa`, `StatusGlosa`, `StatusConciliacao`, `Sexo`, `ParentescoResponsavel`, `TipoVinculoProfissional`, `EspecialidadeClinica`, `FuncaoAdministrativa`, `ConselhoProfissional`, `AmbienteSap` (HOMOLOGACAO, PRODUCAO), `AgrupamentoPedidoSap` (POR_ATENDIMENTO, POR_CLIENTE), `StatusFinanceiro` (EM_ABERTO, DS, CONCILIADO, GLOSADO, FINALIZADO — validar com `ehStatusFinanceiro`), `OrigemStatusFinanceiro` (MANUAL, XML, GLOSA), `TipoDocumentoSap` (PV, PC), `EstadoDocumentoSap` (ENVIANDO, ENVIADO, ERRO, INCERTO)

## Reaproveitar antes de criar — uma regra, um lugar

**Antes de criar arquivo, função ou helper novo, procurar se a lógica já
existe** e, se existir, usar ou ajustar a que existe. Criar do zero só quando
nada no projeto responde a mesma pergunta.

1. **Procurar pela PERGUNTA, não pelo nome.** Grep pelos termos da regra
   (permissão, campo, tabela: `view_all_schedules`, `usuarioId: user.id`,
   `valor_particular`…) em `src/lib/` e nas rotas — a mesma conta pode estar
   escrita à mão dentro de uma rota, sem função com nome nenhum.
2. **Achou → reaproveitar.** Se ela quase serve, ajustar (parâmetro novo,
   nome mais geral, mover para o arquivo do assunto) em vez de escrever uma
   segunda versão.
3. **Achou cópias espalhadas → unificar.** Uma função dona da regra, e todas
   as cópias passam a chamá-la. Antes de trocar, registrar o resultado das
   cópias com dados reais (só leitura) e comparar depois: unificar não pode
   mudar comportamento.
4. **Nada existe → criar no arquivo do assunto** (`@/lib/<assunto>`), com
   comentário dizendo de quem a regra é e quem a usa.

Caso que originou a regra (29/12/2026): "a pessoa tem *Agenda: ver de
todos*? qual é o profissional dela?" estava em **quatro** lugares — Iniciar
Sessão/dashboard (`pacientes-da-agenda`), listagem da agenda, check-in e um
arquivo novo criado para a marcação. Hoje é só `escopoAgenda`
(`@/lib/agenda-propria`). Uma regra em quatro cópias muda em três e é
esquecida na quarta.

Arquivo novo só para **um assunto que ainda não tem casa** — ex.:
`@/lib/conflito-agendamento` (mensagem de conflito usada por três rotas, que
não existia em lugar nenhum).

## Máscaras e Validações Compartilhadas

Não duplicar `formatCPF`/`formatCNPJ`/`formatPhone`/`formatCEP`/`isValidCPF`/`isValidCNPJ` inline nos formulários — usar `@/lib/masks` (também exporta `UF_OPTIONS`). Autopreenchimento de endereço por CEP via `buscarEnderecoPorCep` em `@/lib/viacep`. Agrupamento de listagens por filial (seções colapsáveis quando o filtro global está em "Todas as filiais") via `agruparPorFilial` em `@/lib/agrupar-filial` — usado em Salas/Pacientes/Terapeutas.

## Interfaces

- Definir interfaces para props de componentes e estruturas de dados
- NUNCA incluir campos que não existem no `prisma/schema.prisma`
- Consultar o schema antes de definir interfaces

## Imports

- SEMPRE usar aliases: `@/components`, `@/lib`, `@/hooks`, `@/types`
- NUNCA importar de `src/` diretamente
