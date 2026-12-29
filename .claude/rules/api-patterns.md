---
paths:
  - "src/app/api/**/*.ts"
---

# API Routes — Padrões

## Estrutura de um Endpoint

```typescript
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function GET(request: NextRequest) {
  try {
    // 1. Extrair e validar auth
    const userData = JSON.parse(
      Buffer.from(request.headers.get('X-User-Data') || '', 'base64').toString()
    );
    const tenantId = userData.tenantId;

    // 2. Extrair query params e validar
    const { searchParams } = new URL(request.url);

    // 3. Montar query com tenantId
    const where: Prisma.ModelWhereInput = { tenantId };

    // 4. Executar query
    const data = await prisma.model.findMany({ where });

    // 5. Retornar resposta
    return NextResponse.json(data);
  } catch (error) {
    // Nunca console.error solto — ver "Tratamento de erro" abaixo
    const { ref, classificacao } = registrarErroApi(
      { rota: '/api/recurso', acao: 'GET' },
      error
    );
    return NextResponse.json(
      { error: classificacao.mensagem ?? 'Erro interno', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== 'conexao' ? 400 : 500 }
    );
  }
}
```

## Convenções

- RESTful: GET (listar/detalhar), POST (criar), PUT (atualizar), DELETE (remover)
- Rota de coleção: `src/app/api/recurso/route.ts` (GET, POST)
- Rota de item: `src/app/api/recurso/[id]/route.ts` (GET, PUT, DELETE)
- Ações especiais: `src/app/api/recurso/acao/route.ts` (ex: `atribuir`, `finalizar`)

## Headers Obrigatórios

- `X-User-Data`: Dados do usuário (base64)
- `X-Auth-Token`: Token SSO

## Respostas de Erro

```typescript
// 400 - Dados inválidos
return NextResponse.json({ error: 'Campo obrigatório' }, { status: 400 });

// 401 - Não autenticado (auto-logout no client)
return NextResponse.json({ error: 'Não autorizado' }, { status: 401 });

// 404 - Não encontrado
return NextResponse.json({ error: 'Recurso não encontrado' }, { status: 404 });

// 500 - Erro interno
return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
```

## Datas e horários — NUNCA montar hora no servidor

Produção roda em **UTC** (Vercel); o dev local roda no fuso da máquina. Por isso
`setHours()` em API route produz resultados diferentes em dev e em produção —
bug que já deslocou agendamentos recorrentes em -3h.

```typescript
// ERRADO — o horário passa a depender do fuso do servidor
const dataHora = new Date(dataStr);
dataHora.setHours(hora, minuto, 0, 0);

// CORRETO — o cliente manda o instante completo; o servidor só usa
const dataHora = new Date(dataStr); // ISO com offset, montado no navegador
const dataFim = new Date(dataHora.getTime() + duracaoMinutos * 60000);
```

Regra: **quem monta data + horário é o cliente** (fuso do usuário). A API recebe
ISO completo e deriva apenas grandezas independentes de fuso (duração, diferença).

Para limites de dia/mês calculados no servidor ("hoje", "início do mês", parâmetro
`YYYY-MM-DD`), usar **`@/lib/datas-fuso`** — nunca `setHours`, `startOfDay`/
`endOfDay` do date-fns ou `new Date(ano, mes, dia)`, que dependem do fuso do processo:

```typescript
import { inicioDoDia, fimDoDia, inicioDoMes, parseInicioPeriodo, parseFimPeriodo } from '@/lib/datas-fuso';

const hoje = { gte: inicioDoDia(), lte: fimDoDia() };          // dia no fuso da clínica
const inicio = parseInicioPeriodo(param);  // "2026-09-28" → 00:00 BRT; ISO completo → intacto
const fim = parseFimPeriodo(param);        // "2026-09-28" → 23:59:59.999 BRT
```

**Varrer dia a dia também é fuso.** `diasDoPeriodo(inicio, fim)` devolve a chave
`yyyy-MM-dd` e o dia da semana de cada dia do intervalo, no fuso da clínica.
Iterar com `setDate`/`getDay` erra o extremo: o fim do período é 23:59:59.999 em
Brasília, que em UTC **já é o dia seguinte**, e o laço roda um dia a mais.
Medido na taxa de ocupação: um período de 7 dias (seg a dom) contava **8 dias e
6 dias úteis** em produção contra 7 e 5 no dev local — 1440 min de grade em vez
de 1200, 20% de inflação no denominador da taxa. O teste roda o mesmo cenário
com `TZ=UTC` e `TZ=America/Sao_Paulo` e exige número idêntico.

Atenção: `new Date("2026-09-28")` é interpretado como **meia-noite UTC**, então usar
esse valor como `lte` corta o dia inteiro do filtro.

## Permissão x vínculo x unidade — três eixos independentes

Todo usuário do sistema vira um registro em `profissional`, inclusive recepção e
financeiro. Dois eixos diferentes governam o que acontece com ele:

| Eixo | Onde mora | Responde |
|------|-----------|----------|
| **Permissão** | RBAC (`UsuarioRole` → `Role`), via `hasPermission` | O que a pessoa pode fazer |
| **Vínculo** | `profissional.tipo_vinculo` | Se a pessoa tem agenda própria |
| **Unidade** | `ProfissionalFilial` (N:N), via `@/lib/filial-pessoa` | Em quais filiais ela opera |

Uma recepcionista tem `view_schedule` e marca agendamentos, mas **não** é atendente:
não entra na grade de horários, na taxa de ocupação nem no dropdown de profissional
de um agendamento. Nunca derivar uma coisa da outra.

`GET /api/terapeutas?atende=true` retorna só quem tem agenda própria
(`tipo_vinculo = PROFISSIONAL_CLINICO`). **`tipo_vinculo` em branco conta como NÃO
atende** — quem foi criado e ainda não foi classificado fica de fora até alguém
preencher a ficha em `/terapeutas`.

Usar `atende=true` em telas de atendimento (agenda, check-in, taxa de ocupação,
prontuário, terapeuta responsável do paciente). O default da rota continua trazendo
todos, para as telas administrativas (cadastro de profissionais, relatórios).

### Escopo de filial — `@/lib/filial-pessoa`

Uma pessoa pode operar em **várias** unidades (uma secretária que atende duas
recepções). O vínculo mora em `ProfissionalFilial`; `UsuarioRole.filialId` é
compatibilidade legada (cabe uma só) e serve de fallback.

```typescript
import { escopoFilialDoUsuario, intersecaoFilial } from '@/lib/filial-pessoa';

const escopo = await escopoFilialDoUsuario(tenantId, user.id, isAdminUser(user));
const filiais = intersecaoFilial(escopo, filialParam ? [filialParam] : null);

// filiais === null  → sem restrição: NÃO filtrar
// filiais === []    → nenhuma permitida: filtrar por NADA
where = { ...(filiais ? { filialId: { in: filiais } } : {}) };
```

**`null` e `[]` significam coisas opostas, e confundi-los é falha de segurança.**
`intersecaoFilial` devolve `[]` quando o usuário pede uma unidade fora do escopo
dele. Escrever `filiais && filiais.length > 0` trata `[]` como "não filtrar" e um
não-admin de Bragança pedindo "Extrema" passa a ver **todas** as unidades. A
condição correta é `filiais ? ... : ...` — em JS `[]` é truthy, e `in: []` casa
com nada.

### Filial do agendamento é um CAMPO, não uma derivação

`agendamento.filialId` é escolhido na marcação e validado contra a sala
(`@/lib/validar-filial-agendamento`). **Nunca** derivar a filial de um
agendamento do perfil do profissional: ele é um vínculo administrativo, não um
lugar, e a mesma pessoa atende em duas unidades na mesma semana.

A derivação antiga (via `resolverProfissionalIdsDaFilial`) atribuía 944 de 945
agendamentos a Bragança, enquanto a sala dizia 605/286/54. `resolverProfissionalIdsDaFilial`
continua válido para o que ele realmente responde: **quais profissionais
pertencem a uma unidade** (dropdown de profissional, taxa de ocupação).

### Filial de um bloco da grade — o vínculo do profissional

`GET /api/terapeutas/[id]/grade` devolve, junto dos blocos, as **filiais que
podem ser escolhidas**: vínculo do profissional (`escopoFilialDoProfissional`)
∩ escopo de quem está configurando (`escopoFilialDoUsuario`). Não é a lista de
filiais da clínica — oferecer todas permitia montar a grade de alguém numa
unidade onde ele não trabalha, e a filial da grade é o que depois alimenta o
campo de filial do agendamento.

Dois casos reais que a regra tem de atravessar sem travar a clínica:

- **48 dos 57 profissionais não têm vínculo nenhum** (nem `ProfissionalFilial`
  nem `UsuarioRole.filialId`). Esses caem em `SEM_RESTRICAO` e recebem a lista
  inteira, com `profissionalRestrito: false` — a tela avisa que o vínculo está
  em branco. Devolver lista vazia deixaria o campo inútil para a maioria.
- **2 blocos já apontam para filial fora do vínculo.** Essas filiais continuam
  na lista, marcadas com `foraDoVinculo: true`, e o `PUT` as aceita. Sem essa
  ressalva, salvar a grade dessas pessoas passaria a falhar — ou, pior, perderia
  a configuração calada.

O `PUT` confere a mesma coisa (regra de cliente sem par no servidor não é
regra): bloco com filial de **outro tenant** responde 400, e esse caminho não
tinha validação nenhuma antes — era `create` com `filialId` cru, exatamente o
vínculo cross-tenant que `multi-tenant.md` proíbe. `filialId` nulo continua
válido e significa "qualquer filial".

### "Ver de todos" é permissão, não cargo

`agenda` + `VIEW_ALL` (action-key `view_all_schedules`) decide quem vê a agenda
dos **outros** profissionais:

```typescript
const podeVerTodas = await hasPermission(user, 'view_all_schedules');
if (!podeVerTodas) where.profissionalId = <o próprio>;
```

- terapeuta → só a própria agenda
- recepção/coordenação → toda a agenda, **dentro das filiais do vínculo**
- admin → tudo (`MANAGE` implica `VIEW_ALL`)

**Quem não vê também não marca** (29/12/2026, `@/lib/agenda-propria`): sem
`view_all_schedules` a pessoa só marca/edita na **própria** agenda —
`POST /api/agendamentos`, `/batch`, `PUT` e `DELETE /api/agendamentos/[id]`
respondem 403 (`MSG_SO_AGENDA_PROPRIA`) para outro profissional (na exclusão
de série, ocorrência de outro profissional fica de fora), e
`GET /api/terapeutas?paraMarcacao=true` (agenda) devolve só o próprio. Antes
ela marcava para qualquer um, mas a grade mostrava a agenda do outro vazia
("Livre") e o servidor recusava por conflito: a recepção tentou marcar de
novo uma série de 52 terças que já existia. Marcar para os outros exige perfil com "ver de todos"
(ex.: Secretaria).

**Conflito com o mesmo paciente diz quando foi marcado**
(`mensagemConflitoProfissional`, `@/lib/conflito-agendamento`): "Este paciente
já tem agendamento neste horário com este profissional (série criada hoje às
13:24)". Autor não aparece — o agendamento não guarda quem criou, e a decisão
foi não alterar o banco para isso.

Antes o portão era `isAdmin`, e uma secretária não-admin abria a agenda e via
vazio — enquanto o check-in, que não tinha restrição, mostrava a recepção
inteira. Usar `tipo_vinculo` aqui também estaria errado: um coordenador que
atende precisa ver os outros, e cargo não expressa isso.

### Iniciar Sessão: só paciente da agenda do terapeuta (SES-01)

A mesma permissão governa com quem o terapeuta pode **iniciar sessão** —
regra em `@/lib/pacientes-da-agenda`:

- **O vínculo é o agendamento**, não o "terapeuta responsável" do cadastro
  (0 de 263 pacientes da Espaço Singular têm esse campo). Vale qualquer
  agendamento no nome do profissional, de qualquer data, **exceto cancelado** —
  cancelar e remarcar no nome de outro é como a clínica passa o atendimento
  adiante (ata de 17/11/2026). Falta continua valendo.
- `GET /api/pacientes?paraSessao=1` aplica o filtro e devolve `escopoSessao`
  (`agenda` · `sem-profissional` · `todos`) para a tela explicar a lista
  vazia. Sem o parâmetro a lista continua completa — as outras telas precisam.
- **O servidor confere**: `POST /api/sessoes-curriculum` e
  `POST /api/sessoes-avaliacao` passam por `profissionalDaSessao`, que resolve
  o terapeuta e responde 403 para paciente fora da agenda.
- **O terapeuta da sessão é quem está logado.** O POST do plano gravava
  "qualquer profissional ativo da clínica" (o primeiro que o banco devolvia).
  Admin sem profissional próprio usa o profissional do agendamento mais
  recente do paciente.
- Continuar sessão já aberta não passa por essa regra (`/aplicar-*` e o botão
  Continuar do histórico): o trabalho já existe.
- **O dashboard segue a mesma regra** (`/api/dashboard/stats`,
  `sessoes-recentes`, `agenda-hoje`): terapeuta conta e lista só os pacientes
  da própria agenda ("Meus Pacientes"); quem tem `view_all_schedules` vê a
  clínica. A agenda de hoje decidia por **cargo** (`isAdminUser`) — recepção
  não-admin com "ver de todos" via a agenda do dia vazia. Atividades
  cadastradas continuam da clínica inteira (catálogo, não dado de paciente).
- **Iniciar pela agenda**: "Iniciar Atendimento" no detalhe do agendamento
  (só para quem tem `sessoes: CREATE`) faz a transição `iniciar` do check-in
  (CONFIRMADO → EM_ATENDIMENTO, `hora_inicio_real`) e abre
  `/iniciar-sessao?pacienteId=&agendamentoId=`, com o paciente já escolhido.
  Plano ou avaliação é escolha do terapeuta — o procedimento ("Terapia ABA")
  não diz qual. Os POSTs recebem `agendamentoId` e a sessão fica no nome do
  **profissional do agendamento** (terapeuta restrito só se o agendamento for
  dele; 404 se o agendamento não for daquele paciente/clínica).
- **Finalizar a sessão NÃO finaliza o agendamento** (decisão de 20/11/2026):
  ATENDIDO congela o valor cobrado, então continua com a recepção no check-in.
  Fechar sozinho exigiria `agendamentoId` na sessão (mudança de schema).

> Atenção ao criar um perfil de recepção: `GET /api/agendamentos` exige
> `view_patients` e o `POST` exige `create_patients` — o recurso é `pacientes`,
> não `agenda`. Sem eles, marcar "Agenda: ver de todos" não resolve.

### Capacidade de sala = grade da sala ∩ grade do profissional − agendado

`GET /api/salas/capacidade` responde "cabe mais um profissional?" decompondo o
horário de cada sala em três parcelas que **somam exatamente** a capacidade:

```
capacidade = agendado + livre COM profissional + livre SEM profissional
```

A última é o número de gestão: sala aberta, ninguém escalado. As duas sobras
pedem ações opostas (agendar x contratar), então somá-las numa só perderia a
informação.

Três decisões que não são óbvias:

- **Álgebra de intervalos, não slots** (`@/lib/capacidade-sala`). A grade é de
  meia em meia hora, mas sessão de 50 minutos é comum: marcar slots de 30min
  arredondaria cada uma para 60 e inflaria a ocupação em 20%. Tudo é
  `unir`/`intersectar`/`subtrair` em minutos do dia, exato.
- **Sala sem grade fica FORA de todos os números**, listada em
  `salas_sem_grade`. Sem horário de funcionamento não existe denominador:
  contar como zero daria taxa infinita, e assumir um horário inventaria
  capacidade que a clínica não confirmou.
- **Atendimento em horário de sala fechada** vai para `minutos_agendados_fora`,
  não para o uso. É sinal de grade incompleta ou marcação errada, e some se for
  somado ao resto.

**Sobra por sala superestima o que dá para vender.** Grade de profissional não
aponta para sala, então a hora livre de uma pessoa aparece em todas as salas
abertas naquele horário. Por isso a resposta traz também o **teto vendável**
(`minutos_efetivos`), contado minuto a minuto **por filial** como
`mín(salas abertas, profissionais escalados)` — e a grade entra separada **por
pessoa**, porque unir antes perderia quantas pessoas existem no mesmo horário.
O `mín` é da unidade: não existe versão por sala dele, e somar os tetos das
unidades é correto porque pessoal não se transfere entre elas.

Endpoint separado de `/api/salas/ocupacao` de propósito: aquele devolve a lista
de agendamentos (a timeline precisa de cada um), este devolve agregados. Juntar
faria o dashboard baixar centenas de agendamentos para mostrar seis cartões.

`GET/PUT /api/salas/[id]/grade` espelha a grade do profissional, com duas
diferenças: **sem filial** (a sala já pertence a uma) e permissão de sala
(`view_rooms`/`manage_rooms`), não de agenda.

### Regra validada no cliente precisa ter par no servidor

A grade de atendimento era conferida **só no formulário**. Um `POST` direto na
API — script, Postman, integração — gravava horário que a tela recusa:
demonstrado criando um agendamento de domingo 04:00 para quem tem grade seg–sex,
com status 201.

Hoje o servidor **avisa** (`@/lib/avisos-agendamento`), não bloqueia: a decisão
(11/10/2026) foi observar antes de travar, porque a clínica ainda vai configurar
a grade de vários profissionais e uma importação em uso passaria a falhar. O
aviso vai no corpo da resposta (`avisos: string[]`), não em log.

Dois cuidados ao escrever conferência de horário no servidor:

- **Reusar as funções puras do cliente** (`@/lib/grade-agendamento`), nunca
  reimplementar a regra. Tela e API divergirem é pior que não validar.
- **Dia da semana e hora SEMPRE no fuso da clínica**, via `relogioNoFuso` de
  `@/lib/datas-fuso`. `getDay()`/`getHours()` usam o fuso do processo, que em
  produção é UTC: `2026-06-15T02:00Z` é **domingo 23:00** em Brasília, mas
  `getUTCDay()` responde segunda.

## Operação em lote: resultado POR ITEM, e quem chama tem de mostrar

`POST /api/agendamentos/batch` devolve `resultados[]` com `success` e `error`
por data, além do `resumo`. **O motivo por item existe para ser exibido.** A
agenda mostrava só a contagem e mandava os motivos para `console.warn`: numa
recorrência de 11 sessões recusadas, a recepção via "0 criados, 11 falhas" e não
tinha como descobrir que o paciente já tinha aquela série em outra unidade.
Quem consome rota de lote abre `ResultadoLoteDialog` (motivos agrupados, datas
juntas), não um toast com número.

### Conflito de horário se consulta por JANELA, não por data

Carregar a agenda do profissional dentro do laço, sem filtro de período, lia o
histórico inteiro dele uma vez por ocorrência — 11 varreduras completas numa
recorrência, e o custo cresce para sempre junto com a clínica. A consulta certa
é uma só, na janela das datas pedidas:

```typescript
// agendamento que COMEÇA antes da janela e termina dentro dela ainda conflita,
// então o corte não pode ser só por data_hora
where: { profissionalId, status: ativos,
         horario_fim: { gte: janela.inicio }, data_hora: { lte: janela.fim } }
```

E o lote tem de conferir contra **as ocorrências criadas nele mesmo**: duas
datas iguais no mesmo envio passavam as duas, porque nenhuma estava no banco
quando a outra foi validada.

## Plano do paciente é snapshot — sincronizar é aditivo

`clonarAtividadesParaPaciente` roda **só** em `POST /api/curriculum/atribuir`.
O plano atribuído é uma cópia do currículo naquele instante, e isso é
proposital: o clone (`PacienteAtividadeClone`) é editado por paciente — fase
atual, critérios por instrução, pontuações —, então propagar edição do currículo
por cima apagaria o trabalho do terapeuta.

A consequência é real e foi medida: **4 dos 9 planos do banco** tinham atividade
no currículo sem clone no plano, porque a atividade entrou depois da atribuição
(num caso, 4 meses depois). Dois deles abriam a evolução vazia.

`POST /api/evolucao/sincronizar` resolve isso com uma garantia estreita:

- **Aditivo por contrato.** `clonarAtividadesFaltantes` cria só o que não
  existe e **nunca** atualiza nem remove clone existente. É o que permite
  oferecer o botão sem risco.
- **Clone inativo conta como presente.** Foi desativado de propósito; recriar
  passaria por cima da decisão. Cuidado: `GET /api/evolucao` filtra
  `atividadesClone` por `ativo: true` para a tela, então a comparação do que
  falta é feita numa consulta à parte, sem esse filtro — usar a lista da tela
  marcaria o clone desativado como faltando e a tela pediria uma ação que o
  botão (corretamente) não faz.
- **`atividadeOriginalId` é nulo** quando a atividade de origem foi apagada;
  esse clone não corresponde a nada no currículo e fica fora da comparação.
- **Atividade removida do currículo não apaga clone.** O clone guarda dados
  coletados em sessão; quem quer parar de usar desativa na tela.

Escopo: `pacienteCurriculum` não tem `tenantId` — valide pelo paciente
(`paciente: { tenantId }`) **antes** de clonar, e responda 404, não 403.

### Desassociar é soft; reatribuir é reativar

`DELETE /api/curriculum/atribuir?id=` marca `ativa = false` e **não apaga nada**.
Tem de ser assim: `PacienteAtividadeClone` cascateia a partir do plano, então um
delete de verdade levaria junto clones, instruções, critérios, fases e todo o
histórico coletado em sessão.

E o par é único (`@@unique([pacienteId, curriculumId])`), **ativo ou não**. Por
isso o `POST` não pode simplesmente criar quando existe uma atribuição inativa:
ia estourar P2002 e a clínica veria "já existe um registro com este..." sem
entender. O `POST` resolve nos três casos:

| Situação | Resposta |
|---|---|
| já atribuído e ativo | 409, mensagem clara |
| existe mas inativo | **reativa**, devolve `reativada: true` |
| não existe | cria e clona tudo |

Reativar também roda `clonarAtividadesFaltantes`: o currículo pode ter mudado
enquanto o plano estava fora, e o paciente volta com o histórico antigo **mais**
o que entrou no currículo nesse meio tempo.

## Conciliação TISS: senha primeiro, carteirinha + dia só sem ambiguidade

`conciliarGuias` (`@/lib/tiss/conciliacao`, função pura) casa as guias do
demonstrativo com os atendimentos nesta ordem (decisão de 29/11/2026):

1. **Senha de autorização** (capturada no check-in) — chave primária;
2. **Nº da guia do prestador** — reserva;
3. **Carteirinha + dia de realização** — só para guia que não casou acima.
   A carteirinha vem de `paciente.matricula` e `PacienteConvenio.numero_carteirinha`,
   comparada só por dígitos (`normalizarCarteira`). Casa **apenas** com um
   atendimento e uma guia naquele paciente/dia; dois atendimentos no mesmo dia
   (fono e ABA) ou duas guias para o mesmo dia ficam `AMBIGUO`, para revisão.
   **Só mês não basta** — o paciente tem vários atendimentos no mês.

- Atendimento casado por senha/guia sai da disputa da 3ª chave: uma guia sem
  senha não "rouba" o atendimento de outra.
- Cancelado e falta não recebem guia.
- O dia da guia é o **texto** da data (`diaDaGuia`), não conversão de fuso:
  o parser grava a data civil como meia-noite.
- O `convenioId` do upload é validado contra o tenant (antes era gravado cru).

**Senha obrigatória no check-in, para qualquer paciente**: sem senha o
`PATCH .../check-in` com `checkin` responde 400, a menos que venha
`senha_nao_aplica: true` (caixa "Senha não se aplica" — particular ou sem
autorização). **`iniciar` exige `hora_chegada`**: "Confirmar" (presença por
telefone) não libera o atendimento, só o check-in. O mesmo vale para a sessão
aberta pela agenda (`profissionalDaSessao` com `agendamentoId` → 409).

- `agendamento.senha_nao_aplica` (Boolean, padrão `false`) grava a caixa —
  distingue "particular / sem autorização" de "esqueceram de preencher".
  Informar senha desmarca.
- Guia ambígua grava `status_conciliacao = REVISAR` (não `NAO_ENCONTRADO`):
  existe atendimento, só não dá para saber qual. Na contagem da importação,
  `guias_nao_encontradas` inclui as `REVISAR`; `guias_ambiguas` é o subconjunto.

> Ambos entraram em 29/11/2026 por SQL só aditivo (`ADD COLUMN ... DEFAULT
> false` e `ADD VALUE`), aplicado com `prisma db execute` depois de revisado —
> não com `db push`. Contagem de todas as tabelas conferida antes e depois.

## Códigos SAP nos cadastros (Módulo 30)

Campos opcionais de integração com o SAP em pacientes, convênios,
procedimentos, profissionais e filiais. Toda rota que os grava lê pelo
`@/lib/sap/codigos` — nunca gravar o valor cru do corpo:

- `undefined` (não veio) **não mexe**; vazio vira `null` (limpar); texto é
  aparado e limitado a 50 caracteres; BPL da filial é inteiro ≥ 0.
- Código que identifica **parceiro** (cliente ou fornecedor) **não repete na
  clínica** — `codigo_externo_1` de paciente e de convênio,
  `codigo_fornecedor_sap` de profissional — e o 409 diz quem já usa. Item
  de procedimento e campos da filial **podem repetir** (item genérico; duas
  unidades na mesma filial do SAP).
- `Procedimento.codigo_externo` é o **centro de custo 2** (`costingCode2`) da
  linha do pedido e **não** é o `codigo` (TUSS/interno) — não reaproveitar um
  pelo outro. O `itemCode` é fixo, de Configurações (`item_padrao`).
- **Contas bancárias da filial** (`FilialContaBancaria`, 26/12/2026): várias
  por filial, os quatro campos (banco, agência, conta, nome da conta)
  obrigatórios em cada uma — linha em branco é descartada, pela metade é
  recusada. Salvas **junto com a filial**: o corpo traz a lista inteira
  (`contas`) e `sincronizarContas` (`@/lib/filial-contas`) atualiza as que têm
  id, cria as novas e **desativa** as que saíram (nunca apaga), na mesma
  transação do `PUT`. `contas` ausente = não mexe. Filial com conta é
  desativada, não apagada (FK `Restrict`). Sem conta "principal": o modal de
  envio do PV pede a escolha quando a filial tem mais de uma. **Banco é o
  nome** ("Itaú"), nunca número — recusado no formulário e no servidor
  (`bancoTemNumero`), porque vai assim no Pedido de Venda. As colunas
  `filiais.banco*` ficaram sem uso (vazias, não apagar).
- `costingCode` = `codigo_externo_2` do convênio, ou do paciente quando o
  atendimento é particular. Centro de custo **não** vem da filial nem de padrão
  da clínica (mapeamento completo no plano do Módulo 30).

### Pedido ao SAP: montar puro, enviar com cuidado

- **Montagem só em `montarPedidos`** (`@/lib/sap/montar-pedidos`, pura). Rota
  não monta payload à mão. Atendimento com dado faltando é **recusado com o
  motivo e onde corrigir** — nunca vai pela metade; falta em Configurações
  (BPL, Item PV/PC) bloqueia o envio inteiro.
- **"Em aberto" não gera Pedido de Venda** (regra de 01/12/2026): o
  faturamento espera o atendimento sair de Em aberto — convênio encontrado na
  base de glosa (XML) ou particular marcado como pago. Recusa por atendimento +
  aviso geral (`avisos` da montagem) no topo da prévia. **Não vale para o PC**:
  o repasse segue liberado para qualquer status.
- **Pagamento do PV vem do modal de envio** (26/12/2026), real e teste:
  `formaPagamento` (`PIX` · `CREDITO` · `DEBITO` · `CAIXA/DINHEIRO`) e
  `dataRecebimento` valem para o **lote**; `banco`/`agencia`/`conta` são
  **por pedido** (`PedidoMontado.chave` = `cardCode|bpl`, `contas` = contas
  ativas das filiais do pedido; uma só vai sozinha). `CAIXA/DINHEIRO` manda os
  três `null`. O corpo traz `pagamento: { forma, dataRecebimento, contas:
  { [chave]: contaId } }`, validado por `lerPagamentoPedido` e aplicado por
  `aplicarPagamento` (pura) — conta que não é do pedido ou pedido sem conta
  → 400, nada enviado. O payload gravado em `SapDocumento.payload` guarda as
  escolhas (sem coluna nova). **PC não muda.**
- **Valores vêm de `atendimentosPorIds`** (`@/lib/financeiro/atendimentos`), o
  mesmo cálculo da tela — o pedido não pode mostrar um número e enviar outro.
- **Token por `tokenSap`** (`@/lib/sap/sessao`): reaproveita o cifrado do banco;
  401 → relogar **uma** vez e repetir (401 vem antes de processar).
- **Sem resposta ou 5xx = INCERTO**: o pedido pode ter sido criado. Nunca
  reenviar sozinho; o lote para ali. 400/422 = recusado (seguro corrigir e reenviar).
- Diagnóstico devolvido à tela mascara `Authorization` e token.

### Envio real: reservar antes de chamar (`@/lib/sap/envio`)

A API do SAP não tem referência externa nem idempotência. Por isso:

1. **Reserva primeiro**: `SapDocumento` ENVIANDO + `SapDocumentoItem` com
   `chave_ativa = "<agendamentoId>:<tipo>"` numa transação, **antes** do POST.
   `chave_ativa` é `@unique` — o **banco** impede o mesmo atendimento em dois
   pedidos ativos do mesmo tipo, inclusive com dois cliques simultâneos.
   Liberar = `ativo: false, chave_ativa: null` (NULL não conflita).
2. `comments` = `referenciaDoEnvio(prefixo, numero)` → `CALEIDO-000123`
   (`numero` sequencial por clínica, `@@unique([tenantId, numero])`).
3. Resultado: ENVIADO (docNum) · ERRO (400/422, itens liberados) · INCERTO
   (sem resposta/5xx/sem docNum, itens **presos**). Lote para no INCERTO.
   Processo que morre no meio deixa ENVIANDO → tela mostra "Verificar no SAP".
4. INCERTO/ENVIANDO antigo só sai por **confirmação humana**
   (`POST /api/financeiro/sap/documentos/[id]/resolver`): "existe, docNum X"
   ou "não existe" (libera). Nunca reenviar sozinho.

Envio real exige `IntegracaoSap.ativo`. Teste (`/api/financeiro/sap/teste`)
não grava e só roda em homologação. Item de pedido é `onDelete: Restrict`:
atendimento com pedido no SAP não pode ser apagado.

**Agrupamento é fixo** (decisão de 05/12/2026): um pedido por **`cardCode` +
BPL** — convênio, paciente particular (cada um o seu) ou profissional, e a
filial do SAP —, uma linha por atendimento. A opção "Agrupamento" saiu de
Configurações; a coluna ficou sem uso.

**BPL vem da filial do atendimento** (`Filial.sap_bpl_id`, decisão de
05/12/2026), não de Configurações: o mesmo convênio em filiais com BPLs
diferentes vira dois pedidos; filiais com o mesmo BPL vão juntas. Filial sem
BPL → atendimento **recusado** ("preencha no cadastro da filial"). A coluna
`IntegracaoSap.bpl_padrao` ficou no banco, sem uso.

### Matriz (`@/lib/filial-matriz`)

Toda clínica tem pelo menos uma unidade. `garantirMatriz` (em `/api/me/filial`
e `GET /api/filiais`) cria a filial **"Matriz"** (nome editável) **só** se a
clínica não tem NENHUMA filial — sem ela a agenda travava (o formulário exige
filial) e o BPL não teria de onde sair. Clínica que já tem filiais marca a
sede pela tela (`POST /api/filiais/[id]/matriz`). No máximo uma por clínica,
garantido no banco (`matriz_chave` `@unique` = tenantId só na matriz). A matriz
não pode ser excluída nem desativada (`PUT`/`DELETE` de filiais respondem 400).

**Evidência do envio**: a tela de resultado mostra resumo (criados · com erro ·
verificar · ficaram fora), os atendimentos de cada pedido (`PedidoMontado.linhas`)
e os recusados, com CSV para baixar. O histórico permanente é
`GET /api/financeiro/sap/documentos` (botão "Histórico de envios"): cada
`SapDocumento` com estado, docNum, status, `erro` (motivo ou nota de quem
confirmou um incerto), quem enviou e os itens — inclusive os já liberados.

**Conciliação** (`@/lib/sap/conciliacao-sap`): consulta só documentos
ENVIADOS com docNum; grava `status_sap` cru + `cancelado`; cancelado no SAP
libera os itens. Falha de consulta (inclusive o 502 de docNum inexistente)
não muda nada. Rótulo na tela por `rotuloStatusSap` (`@/lib/sap/status-sap`):
"Fechado" → Pago, "Aberto" → Aberto (definido pelo usuário em 29/11/2026).

Plano completo das próximas fases: `.claude/plans/MODULO-30-INTEGRACAO-SAP.md`.

## Valor do atendimento particular — Tabela de Valores do paciente

Desde 26/12/2026 o valor particular **não é digitado**: vem da Tabela de
Valores do paciente (aba do prontuário, `/api/pacientes/[id]/tabela-valores`,
ver `view_patients`, alterar `edit_patients`). Regra única em
`@/lib/tabela-valores-paciente`:

- **Particular sem o procedimento na tabela é recusado** (400,
  `codigo: SEM_VALOR_TABELA_PACIENTE`), com o caminho para corrigir — no
  `POST /api/agendamentos`, na recorrência (`/batch`, conferido **antes** de
  qualquer escrita) e no `PUT`. Particular sem procedimento também é recusado.
  O formulário bloqueia antes, mas a regra vale no servidor.
- **Paciente sem convênio nenhum** (nem `convenioId`, nem `PacienteConvenio`)
  é sempre particular (`pacienteSemConvenio`), venha o que vier no corpo.
- O cliente manda `particular: boolean`; `valor_particular` do corpo é só
  sinal de cliente antigo (`particularDoCorpo`) e o número é ignorado.
- **O valor é gravado em `agendamento.valor_particular` na marcação** — campo
  que Financeiro, Pedido de Venda, relatórios e o carimbo do valor cobrado já
  leem. Mudar a tabela não mexe no que já foi marcado; **editar** um
  agendamento pega o valor atual. Atendimento `ATENDIDO` mantém o valor, salvo
  troca de paciente ou procedimento. Corpo que não fala de particular (só
  status, check-in) não toca no valor.
- Tabela: um valor ativo por paciente + procedimento (`@@unique`); desativar
  não apaga, incluir de novo **reativa** a linha; toda mudança grava
  `PacienteTabelaValorHistorico` na mesma transação. FKs `Restrict`.
- Os 184 agendamentos anteriores guardam o valor digitado na época e não foram
  recalculados.

## Regra de repasse por filial

`RegraRepasse.filialId` é opcional (20/12/2026): **nulo = todas as filiais**
(todas as regras antigas), preenchido = só atendimentos daquela filial. A
clínica pode pagar o mesmo profissional de forma diferente em cada unidade.

- **A escolha mora só em `resolverRegra`** (`@/lib/relatorios/repasse`, pura).
  Ordem: `prioridade` › **regra da filial do atendimento vence a de todas as
  filiais** › especificidade (convênio + procedimento > convênio >
  procedimento > geral) › vigência mais recente › id. Só quando nenhuma regra
  da filial casa é que as de todas as filiais entram.
- **Filial do atendimento = carimbo ▸ sala** (`agendamento.filialId`, senão
  `sala.filialId`), nunca a do perfil do profissional. Atendimento sem filial
  conhecida só casa com regra de todas as filiais.
- Quem calcula repasse (`/financeiro` e Pedido de Compra via
  `@/lib/financeiro/atendimentos`, relatório via `fonte-repasse`) passa
  `filialId` no contexto e `filialNome` na regra (rótulo "25% (Bragança · geral)").
- A API valida que a filial é da clínica (400 se não for) e o conflito de
  "mesmos critérios + vigência sobreposta" inclui a filial — no `POST` e no `PUT`.
- FK `onDelete: Restrict`: apagar a filial não pode transformar a regra em
  "todas as filiais" calada. Filial com regra é **desativada**, não apagada
  (`DELETE /api/filiais`).

A lista de profissionais (`GET /api/terapeutas` devolve `filialIds`) mostra
quem tem vínculo em várias unidades em **todas** as seções —
`agruparPorFilial` aceita lista.

## Status financeiro do atendimento (`/financeiro`)

`agendamento.status_financeiro` é **separado** do status da agenda e só tem
sentido com `status = ATENDIDO`. Todo atendimento nasce `EM_ABERTO` (o
`DEFAULT` da coluna — os 1.365 existentes entraram assim em 29/11/2026).

```
convênio:   Em aberto ─(manual)─► DS ─(XML)─► Conciliado
                                          └─► Glosado ─(glosa recuperada/acatada)─► Conciliado
particular: Em aberto ─(manual: pagou)─► Finalizado
```

> **Rótulo na tela ≠ nome do enum** (26/12/2026): `CONCILIADO` aparece como
> **"Aprovado"** (e `CONCILIADO_GLOSA` como "Aprovado c/ glosa" na conciliação
> de glosas). O enum e o processo ("Conciliação") não mudaram — trocar só em
> `ROTULO_STATUS_FINANCEIRO` / `STATUS_CONCILIACAO_LABEL`. Na coluna Status PV,
> atendimento sem Pedido de Venda mostra "Em aberto" (vermelho); o botão do
> PV é "Gerar Pedido de Venda".

- **Toda troca passa por `@/lib/financeiro/mudar-status`** e grava
  `HistoricoStatusFinanceiro` (anterior, novo, origem, quem, observação) na
  mesma transação. Nunca `update` direto na coluna.
- **Manual = qualquer status → qualquer status** (`POST /api/financeiro/status`,
  `edit_status_financeiro`), em lote, só atendimentos `ATENDIDO` da clínica.
- **Automático só age a partir de alguns status** — é isso que torna
  reimportar o mesmo XML inofensivo e protege a correção manual:

  | Gatilho | Vai para | Só a partir de |
  |---|---|---|
  | XML (`statusPeloXml`, na importação do demonstrativo) | Conciliado / Glosado | Em aberto, DS |
  | glosa registrada ou vinculada | Glosado | Em aberto, DS, Conciliado |
  | glosa Recuperada/Acatada, e **todas** as do atendimento resolvidas | Conciliado | Em aberto, DS, Glosado |

  Glosa parcial é Glosado. "Finalizado" nunca é tocado por automação.
- **O gancho não derruba a operação principal**: roda depois do XML/glosa já
  gravados, via `statusSemDerrubar` — falha vira log com `ref` e `aviso` na
  resposta, não 500.
- O update é condicional ao status lido (`updateMany ... status_financeiro:
  anterior`); contagem diferente → `ErroConcorrenciaStatus` (409) e nada muda.

`GET /api/financeiro/atendimentos` carrega o filtro inteiro (teto
`LIMITE_ATENDIMENTOS`) e pagina em memória: valor cobrado, repasse e resumos
precisam do conjunto, e `?somenteIds=1` ("selecionar todos do filtro") usa o
mesmo `where` — cartões, tabela e seleção não podem contar universos
diferentes. Os cartões por status **ignoram o filtro de status** (são o atalho
para ele); tabela e resumo do repasse respeitam todos os filtros.
Particular = `valor_particular` no agendamento **ou** paciente sem convênio.

Pedido de Venda/Compra e Status PV/PC já existem no tipo
(`AtendimentoFinanceiro`) e saem `null` até a fase do SAP: o número é o que o
SAP devolver, o status é o consultado nele.

## Glosa: toda guia glosada entra no Detalhamento, com prazo

Antes só a guia **casada** com atendimento virava glosa; a sem vínculo ficava
dentro do demonstrativo, fora dos números e do controle de recurso (R$ 1.900
na Espaço Singular). Desde 29/11/2026:

- **`Glosa.agendamentoId` é opcional.** A guia glosada sem atendimento vira
  glosa "Pendente" com `pacienteId` provável (carteirinha) e a etiqueta "Sem
  atendimento"; `PATCH /api/glosas/[id]/vincular` liga ao atendimento depois
  (candidatos do paciente em ±7 dias da guia), e a guia de origem passa a
  `CONCILIADO_GLOSA`. **Nunca assumir `glosa.agendamento` presente** — monte a
  glosa sempre por `montarGlosa` + `INCLUDE_GLOSA` (`@/lib/glosas/montar`).
- **Uma função cria glosa de guia**: `sincronizarGlosasDoDemonstrativo`
  (`@/lib/glosas/da-guia`) — usada pela importação e pela recuperação
  (`tools/backfill-glosas-das-guias.ts`). Idempotente por `chave_guia`
  (operadora + nº da guia da operadora/prestador/senha): reimportar o mesmo
  arquivo religa a glosa em vez de duplicar. Nunca apaga nem rebaixa glosa.
- **Prazo de recurso** = emissão do demonstrativo + `Convenio.prazo_recurso_dias`
  (padrão 30, editável no convênio), fim do dia civil (`@/lib/glosas/prazo`).
  Glosa manual: `data_glosa` + prazo do convênio. O prazo só é risco enquanto
  `PENDENTE`.
- **Alertas ignoram o período da tela** (`resumo.alertas` do `GET /api/glosas`):
  vencidas, vencendo em 7 dias e sem vínculo contam a clínica inteira. O
  atalho `?situacao=vencendo|vencidas|sem_vinculo` também ignora o período —
  um prazo vencendo não some porque a glosa é de meses atrás.

## Sessão em andamento: dizer QUAL, e encerrar não é finalizar

Iniciar sessão para um paciente que já tem uma aberta respondia só um 409 com
texto, que a tela de Iniciar Sessão jogava numa faixa de erro no topo da
página — fora da vista de quem clicou. Parecia que o botão não fazia nada.

- **O bloqueio devolve a sessão que bloqueia.** `POST /api/sessoes-avaliacao`
  responde 409 com `codigo: "SESSAO_EM_ANDAMENTO"` e `sessaoEmAndamento`
  (id, nome, início, profissional, feitas/total). O plano é conferido **antes**
  de abrir a seleção de instruções (`GET /api/sessoes-curriculum?status=EM_ANDAMENTO`)
  e o `POST` continua devolvendo `existente: true` como rede de segurança.
  A tela abre um modal com **Continuar** ou **Encerrar e iniciar nova**.
- **Encerrar = `CANCELADA`, nunca `FINALIZADA`.** `/finalizar` do plano exige
  todas as tentativas avaliadas e recalcula a evolução de fase — finalizar
  uma sessão pela metade daria 400 ou, pior, contaria dado parcial. A
  evolução lê só `FINALIZADA`, então a cancelada fica no histórico sem
  efeito. Rotas: `PUT /api/sessoes-avaliacao` com `cancelar: true` e
  `POST /api/sessoes-curriculum/cancelar`, ambas com `edit_sessions`.
- **O update é condicional** (`updateMany` com `status: EM_ANDAMENTO`): duas
  abas encerrando e finalizando ao mesmo tempo não rebaixam uma sessão que
  acabou de ser finalizada. `count === 0` responde 409.

Regras de bloqueio diferentes, mantidas como estavam: plano é por
**paciente + plano**; avaliação é por **paciente + profissional** (qualquer
avaliação).

## Tratamento de erro — `@/lib/erro-prisma`

`console.error` solto num catch produz duas falhas: o usuário vê "Erro interno do
servidor" sem saber o que houve, e o motivo real só existe no log da Vercel, sem
como casar com o relato dele. Todo catch de API route usa `registrarErroApi`.

```typescript
import { registrarErroApi } from '@/lib/erro-prisma';

} catch (error) {
  const { ref, classificacao } = registrarErroApi(
    { rota: '/api/pacientes', acao: 'POST', tenantId: user?.tenant?.id, usuarioId: user?.id },
    error
  );
  return NextResponse.json(
    { success: false, error: classificacao.mensagem ?? 'Erro interno do servidor',
      details: classificacao.detalhe, ref },
    { status: classificacao.mensagem && classificacao.categoria !== 'conexao' ? 400 : 500 }
  );
}
```

O que isso garante:

- **Mensagem útil na tela.** O erro do Prisma vira texto que a clínica entende
  ("Já existe um registro com este CPF", "O convênio informado não existe").
- **Referência curta.** A mesma `ref` vai para a resposta e para o log, então o
  usuário reporta "erro, ref a3f9c1" e a linha é achada com uma busca só.
- **Status coerente.** Erro de dado responde 400; erro de conexão continua 500,
  para não mascarar indisponibilidade no monitoramento.

Categorias de `classificarErro`: `constraint` (P2002), `vinculo` (P2003, P2025),
`validacao` (P2000, P2011, valor/enum/data inválidos), `conexao` (P2024, P1001,
P1002, P1008, P1017, falha de inicialização — inclui pool esgotado do Neon),
`concorrencia` (P2028, P2034) e `desconhecido`.

### Nunca logar dado de paciente

É um sistema clínico: nome, CPF, telefone, endereço e dados dos responsáveis
**não podem** ir para o log. Para diagnosticar, logar a forma do que chegou, não
o conteúdo:

```typescript
// ERRADO — despeja PII no log da Vercel
console.log('Body recebido:', body);

// CORRETO — o que serve para diagnóstico, sem identificar ninguém
console.log('campos recebidos:', {
  temCpf: Boolean(body?.cpf), responsaveis: body?.responsaveis?.length ?? 0,
});
```

O campo `referencias` de `registrarErroApi` aceita apenas ids e contagens, nunca
dado identificável.

## Client-side (src/lib/api.ts)

Usar as funções utilitárias que já injetam headers automaticamente:
```typescript
import { apiGet, apiPost, apiPut, apiDelete } from '@/lib/api';
```

## Rota resolvida por catálogo (Central de Relatórios)

`GET /api/relatorios/[slug]` serve **todos** os relatórios da central: o slug
resolve a definição em `@/lib/relatorios/definicoes`, que declara filtros,
dimensões e métricas. Não criar rota nova por relatório.

Regras que a rota aplica, e que valem para qualquer rota desse tipo:

- **Só dimensão declarada.** Agrupamento vindo da query é validado contra
  `definicao.dimensoes` e responde 400 nomeando a dimensão recusada — nunca
  interpolar chave de agrupamento recebida do cliente numa query.
- **Permissão vem da definição**, via `hasPermission(user, definicao.acaoVisualizar)`.
- **Parâmetro de apresentação pode cair no padrão em vez de 400.** `granularidade`
  (passo da série do gráfico) aceita `dia|semana|mes`; qualquer outra coisa é
  ignorada e o servidor resolve pelo tamanho do período. A diferença em relação ao
  agrupamento é que aqui nenhuma chave vai para query nenhuma, e a resposta vem
  rotulada com o passo que foi realmente usado — a tela não tem como mentir.
  Recusar quebraria o relatório por uma preferência velha no `localStorage`.
- **Slug fora da central responde 404** (relatório externo ou ainda não pronto),
  para a URL montada à mão não cair em caminho meio implementado.
- **Filial de não-admin é imposta pelo servidor**: `isAdmin ? param : user.filialId`.
  O parâmetro recebido é ignorado — não apenas escondido na tela.
- **Teto de linhas.** Agregação em memória tem limite explícito
  (`LIMITE_LINHAS`); acima dele responde 400 pedindo período menor, em vez de
  derrubar o processo.
- Segmento estático tem precedência sobre o dinâmico no Next, então
  `/api/relatorios/opcoes` e as rotas antigas continuam funcionando ao lado de
  `[slug]`.
