# Módulo 30 — Integração Financeira SAP (ServiceSAP)

> **Na proposta comercial é o "Módulo 29"** (`docs-internos/PROPOSTA-INTEGRACAO-SAP.md`,
> 15/11/2026, 169h / R$ 28.730). Aqui é 30 porque o 29 já é o Resultado da
> Avaliação no `CLAUDE.md`. Escopo e horas são os da proposta; este plano
> diz **como** implementar e o que a API real (Swagger) muda.
>
> Status (29/11/2026): **Fase 1 concluída** — códigos SAP nos 5 cadastros
> (banco + API + formulários + fichas). Perguntas enviadas à equipe do SAP
> (`docs-internos/PERGUNTAS-EQUIPE-SAP.md`); Fases 2–6 aguardam as respostas.
>
> Fase 1 — o que ficou pronto:
> - Colunas aplicadas em produção por SQL só `ADD COLUMN` (contagem e
>   impressão digital das 5 tabelas idênticas antes/depois).
> - Regras em `@/lib/sap/codigos` (`lerCodigoSap`, `lerBplSap`, `lerCodigosSap`):
>   vazio = limpar, ausente = não mexe, máx. 50 caracteres, BPL inteiro ≥ 0.
> - **Não repetem na clínica**: `paciente.codigo_externo_1`, `Convenio.codigo_externo_1`,
>   `profissional.codigo_fornecedor_sap` (409 nomeando quem já usa).
>   **Podem repetir**: `Procedimento.codigo_externo` e os campos da filial.
> - Formulários com a seção `SecaoIntegracaoSap` (`@/components/sap`):
>   pacientes (novo/editar), convênios (novo/editar), procedimentos,
>   profissionais (novo/editar), filiais (nova/editar). Fichas: modal do
>   paciente, convênio, procedimento e profissional mostram os códigos.
> - API de profissionais usa camelCase no corpo/resposta (`codigoFornecedorSap`),
>   como o resto daquela rota; as demais usam o nome da coluna.
>
> Fase 2a — configuração (29/11/2026), **diverge do §3.2/§3.5/§7/§8 abaixo**:
> - Tabela `integracoes_sap` (model `IntegracaoSap`) aplicada em produção por SQL
>   só `CREATE TYPE`/`CREATE TABLE`/`CREATE UNIQUE INDEX`; contagens idênticas.
>   Tem **duas URLs** (homologação e produção) e o `ambiente` escolhe qual,
>   `tempo_limite_segundos`, e os padrões dos pedidos (`bpl_padrao`, centros de
>   custo, projeto, `item_padrao`, `usage_convenio`/`usage_particular`,
>   `vencimento_padrao_dias`, `agrupamento`, `prefixo_referencia`).
> - Chave de criptografia é `CONFIG_SECRET_KEY` (não `SAP_CRYPTO_KEY`), helper `@/lib/cripto`.
> - Tela: aba "Integração SAP" de **`/configuracoes`** (não botão na página do SAP).
>   RBAC reaproveita o recurso `configuracoes` (`view_configuracoes`/`edit_configuracoes`);
>   `view_sap`/`send_sap` continuam previstos para a página de envio.
> - Rotas: `GET/PUT /api/configuracoes/sap` e `POST /api/configuracoes/sap/testar`
>   (login real, grava resultado e token cifrado). `@/lib/sap/cliente` tem só `loginSap`.
> - Na Fase 2, `obterToken` reaproveita `token_cifrado`/`token_expira_em`; os
>   padrões entram como fallback quando o cadastro não tem o próprio código.
>
> Fase 2b — status financeiro + tela (29/11/2026), **substitui o §8 "Telas"**:
> - Coluna `agendamento.status_financeiro` (Em aberto · DS · Conciliado · Glosado ·
>   Finalizado) + tabela `historico_status_financeiro`, aplicadas por SQL aditivo.
>   Regras em `api-patterns.md` ("Status financeiro do atendimento").
> - Tela **`/financeiro`** (nome "Financeiro"; nasceu como `/integracao-sap`), menu Administração,
>   permissão `relatorios` (VIEW ver, UPDATE mudar status). Abas **Atendimentos**
>   (PV: Alterar status, Gerar Faturamento, Gerar Conciliação) e **Profissionais**
>   (PC: Gerar Repasse, Gerar Conciliação). Botões do SAP visíveis e desligados.
> - Decisões do usuário: glosa parcial = Glosado; Recuperada **ou Acatada** →
>   Conciliado; XML vale para "Em aberto"; manual muda qualquer status;
>   **todo atendimento finalizado pode gerar Pedido de Compra** (repasse não
>   espera o recebimento) e o PC vira "pago" pelo status consultado no SAP.
> - Fase 3 preenche `pedido_venda`/`status_pv`/`pedido_compra`/`status_pc` de
>   `AtendimentoFinanceiro` (hoje `null`) a partir de `SapDocumento`.
>
> **Mapeamento da linha do pedido — definido pelo usuário em 29/11/2026
> (substitui o §5 onde divergir):**
>
> | Campo SAP | De onde vem |
> |---|---|
> | `cardCode` | PV: `Convenio.codigo_externo_1` · particular: `paciente.codigo_externo_1` · PC: `profissional.codigo_fornecedor_sap` |
> | `docDate` / `docDueDate` | data do envio (`yyyy-MM-dd`, fuso da clínica). `vencimento_padrao_dias` fica na tela, **sem uso** até definirem |
> | `comments` | `prefixo_referencia` + número do envio (`CALEIDO-000123`; no teste `CALEIDO-TESTE-<aaaammddhhmmss>`) |
> | `bpL_IDAssignedToInvoice` | `Filial.sap_bpl_id` da filial do atendimento (desde 05/12/2026; antes era `bpl_padrao`). Sem BPL → recusa. Agrupa por cardCode + BPL |
> | `itemCode` | PV: `item_padrao` (Item PV) · PC: `item_pedido_compra` (Item PC) |
> | `quantity` | 1 |
> | `price` | PV: valor cobrado do atendimento (tabela do convênio ou valor particular) · PC: valor do repasse |
> | `costingCode` | convênio: `Convenio.codigo_externo_2` · particular: `paciente.codigo_externo_2` |
> | `costingCode2` | `Procedimento.codigo_externo` (o procedimento do atendimento) |
> | `projectCode` | `Filial.sap_projeto` ▸ `IntegracaoSap.projeto_padrao` ▸ `null` |
> | `usage` (só PV) | `usage_convenio` / `usage_particular` |
>
> Um pedido por parceiro (cliente no PV, profissional no PC), uma linha por
> atendimento — como o BPL é único, a filial não separa pedidos. Montagem pura
> em `@/lib/sap/montar-pedidos` (testada contra o payload de exemplo do usuário).
> Saíram da tela os centros de custo padrão (Configurações) e os da filial; as
> colunas ficaram no banco, sem uso. Coluna `item_pedido_compra` aplicada em
> 29/11/2026 (SQL só `ADD COLUMN`, contagens idênticas).
>
> **Envio de teste (pronto):** botão "Enviar teste ao SAP" em `/financeiro`
> (permissão `configuracoes: UPDATE`) → `POST /api/financeiro/sap/teste`:
> prévia com o JSON e as recusas; envio só em HOMOLOGAÇÃO, até 50 atendimentos
> e 5 pedidos; não grava nada no atendimento; para no primeiro pedido INCERTO.
> Token reaproveitado do banco (`@/lib/sap/sessao`), relogin único após 401.
> Primeiro envio de teste do usuário funcionou (29/11/2026).
>
> **Consulta de status (pronta, testada em homologação 29/11/2026):**
> `consultarStatusSap` (`@/lib/sap/cliente`) + ferramenta "Consultar pedido" em
> Configurações (`GET /api/configuracoes/sap/consultar?tipo=PV|PC&docNum=`).
> - PV 2185 → 200 `{"docNum":2185,"cancelado":false,"status":"Fechado"}`;
>   PC 7710 → 200 `{"docNum":7710,"cancelado":false,"status":"Fechado"}`.
> - **Diverge do Swagger:** docNum inexistente NÃO dá 404 — dá **502**
>   `{"error":true,"message":"Resposta inválida do SAP."}`. 5xx na consulta =
>   "não existe OU SAP instável"; a conciliação em lote não pode tratar 502
>   como "pedido apagado". Perguntar à equipe do SAP se o 404 vai ser corrigido.
> - Valor de `status` visto até agora: "Fechado". Lista completa ainda é a
>   pergunta 5 (mapear para "Pago" no Status PC/PV quando a lista vier).
> - GET repete 1 vez em rede/5xx (leitura, seguro); ~2,4 s por consulta.
>
> **Fase 3 — envio real (29/11/2026):** tabelas `sap_documentos` e
> `sap_documento_itens` aplicadas (13 comandos aditivos, contagens idênticas).
> Gerar Faturamento / Gerar Repasse / Gerar Conciliação ligados em
> `/financeiro`; colunas Pedido e Status PV/PC com dados reais; "Verificar no
> SAP" clicável resolve INCERTO. Regras em `api-patterns.md` ("Envio real").
> Status do SAP: "Fechado" = **Pago**, "Aberto" = **Aberto** (definido pelo usuário).
> 01/12/2026: atendimento com status financeiro **Em aberto não gera PV**
> (aviso: "ainda não foi encontrado na base de glosa"); PC continua liberado.
> 05/12/2026: 8 envios reais em homologação (PV e PC, com conciliação e 2
> cancelamentos liberando atendimento — tudo certo). Agrupamento fixo por
> cardCode; tela de resultado com resumo/linhas/recusados/CSV; "Histórico de
> envios". Dados de teste de lote: `tools/gerar-atendimentos-teste-sap.ts`
> (9 cenários na Clinica A, simula por padrão, `--aplicar`, `--remover`).
> Limites por clique: 300 atendimentos e 10 pedidos no envio; 30 pedidos na
> conciliação (`maxDuration = 60`). Pendente: filtro "ainda não enviados" e
> conciliação automática agendada (opcional da proposta, +6h).

---

## 1. O que a API oferece (Swagger lido em 29/11/2026)

Base homologação: `https://api.ian.net.br/caleidoscopio/homologacao/service-sap`
(OpenAPI 3.0.1, "API ServiceSAP - Caleidoscopio (Espaco Singular)", v1).
Auth: `Authorization: Bearer <JWT>`.

| Operação | Rota | Corpo / resposta |
|---|---|---|
| Login | `POST /api/auth/Login` | `{ usuario, senha }` → `{ token, expiresAtUtc }` · erro `ProblemDetails` (400/401) |
| Pedido de Venda | `POST /api/Orders` | `OrdersRequest` → `{ docNum, ... }` · erro `{ error, message }` (400/422) |
| Pedido de Compra | `POST /api/PurchaseOrders` | `PurchaseOrdersRequest` → `{ docNum, ... }` · erro idem |
| Status PV | `GET /api/ConciliationFinance/Orders/{docNum}` | `{ docNum, cancelado, status }` · 404 |
| Status PC | `GET /api/ConciliationFinance/PurchaseOrders/{docNum}` | `{ docNum, cancelado, status }` · 404 |

**Cabeçalho do pedido** (PV e PC): `cardCode`, `docDate`, `docDueDate`,
`comments`, `bpL_IDAssignedToInvoice` (int), `documentLines[]`.

**Linha**: `itemCode`, `quantity` (double), `price` (double), `costingCode`,
`costingCode2`, `projectCode` — e **só no PV** `usage` (int).

### O que a API NÃO tem (e muda o desenho)

| Lacuna | Consequência no plano |
|---|---|
| **Sem referência externa** (`numAtCard`, `U_*`) e **sem busca por referência** | Timeout no envio = não sabemos se o pedido foi criado → **risco de pedido duplicado**. Ver §4 (estado `INCERTO`). Só `comments` é texto livre. |
| Retorna **só `docNum`** (int32), sem `docEntry` | `docNum` é a chave do documento do nosso lado. |
| `status` é **texto livre, sem lista de valores** | Gravar o texto cru + mapear para um rótulo nosso quando a lista vier (pergunta 5). |
| `docDate`/`docDueDate` sem formato declarado | Confirmar formato (pergunta 10). |
| Sem cancelar/alterar | Cancelamento é feito no SAP; nós só lemos `cancelado`. |
| Linha sem referência própria | Vínculo linha ↔ atendimento fica **só do nosso lado** (ordem das linhas gravada no envio). |
| Login herda o `security: Bearer` global | Provável erro de configuração do Swagger — login precisa ser anônimo (pergunta 9). |
| Nenhum 500 documentado, nenhum 401 nas rotas protegidas | Tratar 401 = token vencido → relogar 1 vez; 5xx/timeout = erro de infraestrutura. |

---

## 2. Perguntas para a equipe do SAP (Fase 0 — bloqueia o início)

Da proposta (seção "Definições necessárias"):

1. **Código Externo 1 e 2** (pacientes e convênios): qual vira `cardCode`? O 2º serve para quê?
2. **Profissionais**: todo profissional com repasse é fornecedor no SAP? CLT gera PC?
3. **Filiais e centros de custo**: BPL (`bpL_IDAssignedToInvoice`) de cada filial; o que vai em `costingCode`, `costingCode2`, `projectCode` e `usage`.
4. **Agrupamento**: um pedido por atendimento ou um por convênio/profissional no período? *(proposta assume: um por cliente/fornecedor, uma linha por atendimento)*
5. **Status**: lista completa dos valores de `status` e o significado.
6. **Cancelamento**: pedido cancelado no SAP pode ser reenviado pelo Caleidoscópio?
7. **Glosadas**: atendimento glosado sai do faturamento? *(agora temos o controle completo de glosas, com prazo — Módulo 22/23)*
8. **Abrangência**: só Espaço Singular ou todas as clínicas?

Novas, vindas do Swagger:

9. **Login**: é anônimo (sem Bearer)? Quanto dura o token?
10. **Datas**: formato de `docDate`/`docDueDate` (`yyyy-MM-dd`?) e fuso.
11. **Idempotência**: dá para incluir um campo de referência (ex.: `numAtCard` ou `U_CaleidoRef`) e uma rota de busca por ele? Se não, o SAP rejeita `comments` repetido? *(sem isso, timeout pode duplicar pedido)*
12. **`usage`**: quais valores (utilização) para atendimento de convênio × particular?
13. **Valores**: `price` aceita quantas casas? `quantity` é sempre 1 por atendimento?
14. **Produção**: URL de produção, credenciais, limite de requisições, janela de manutenção.
15. **`comments`**: tamanho máximo.

---

## 3. Modelo de dados (tudo aditivo — via `/database`, mesmo protocolo de 29/11)

Backup Neon → contagem antes → SQL revisado (só `ADD COLUMN`/`CREATE TABLE`/
`CREATE INDEX`/`ADD CONSTRAINT`) → contagem depois.

### 3.1 Códigos SAP nos cadastros (todos `String?`, opcionais)

| Model | Campos novos | Vira na API |
|---|---|---|
| `paciente` | `codigo_externo_1`, `codigo_externo_2` | `cardCode` do PV particular (pergunta 1) |
| `Convenio` | `codigo_externo_1`, `codigo_externo_2` | `cardCode` do PV de convênio |
| `Procedimento` | `codigo_externo` | `itemCode` da linha. **Campo novo** — não reaproveitar `codigo` (TUSS/interno) |
| `profissional` | `codigo_fornecedor_sap` | `cardCode` do PC |
| `Filial` | `sap_bpl_id Int?`, `sap_centro_custo`, `sap_centro_custo_2`, `sap_projeto` | `bpL_IDAssignedToInvoice`, `costingCode*`, `projectCode` (pergunta 3) |

Unicidade dos códigos **por tenant** (validação na API; índice só se a equipe do SAP confirmar que é único).

### 3.2 Configuração por clínica — `IntegracaoSap`

`id`, `tenantId` (**único**), `ambiente` (HOMOLOGACAO | PRODUCAO), `base_url`,
`usuario`, `senha_cifrada`, `token_cifrado?`, `token_expira_em?`, `ativo`,
`ultimo_teste_em?`, `ultimo_teste_ok?`, `updatedBy`, timestamps.

- Senha e token **cifrados** (AES-256-GCM, chave em `SAP_CRYPTO_KEY` na Vercel).
  Hoje o projeto não tem helper de criptografia → criar `@/lib/cripto`.
- A senha **nunca** volta para o navegador (GET devolve `senhaDefinida: true`).
- Token guardado no banco porque Vercel é serverless (não há memória entre requisições).

### 3.3 Documentos enviados — `SapDocumento` + `SapDocumentoItem`

`SapDocumento`: `id`, `tenantId`, `tipo` (VENDA | COMPRA), `cardCode`,
`bpl_id`, `doc_num Int?`, `estado` (ENVIANDO | ENVIADO | ERRO | INCERTO),
`status_sap String?` (texto cru), `cancelado`, `valor_total Decimal`,
`referencia` (o texto que vai em `comments`), `payload Json`, `resposta Json?`,
`erro?`, `enviado_por`, `enviado_por_nome`, `enviado_em`, `conciliado_em?`.

`SapDocumentoItem`: `id`, `tenantId`, `sapDocumentoId`, `agendamentoId`,
`tipo` (repetido para o índice), `linha` (posição em `documentLines`),
`valor Decimal` (**congelado**), `item_code`, `ativo` (false quando o documento
foi cancelado/erro e o atendimento pode ser reenviado).

- **Um atendimento só pode ter um item ativo por tipo** — garantido em
  transação no envio (Prisma não tem índice único parcial; avaliar índice
  parcial em SQL na migração).
- Status de PV/PC do atendimento = o do documento do item ativo.

### 3.4 Pendência relacionada (decidir antes da Fase 3)

`agendamento` **não guarda o convênio** — ele é derivado do paciente
(`frontend.md`, "Convênio do atendimento"). Hoje 0 pacientes têm 2 convênios,
mas com dois o PV iria para o cliente errado. Opções: (a) aceitar e bloquear
o envio quando o paciente tiver >1 convênio; (b) criar `agendamento.convenioId`.
Recomendação: (a) agora, (b) quando o caso aparecer.

### 3.5 RBAC

Recurso novo `integracao_sap` ("Integração SAP", módulo Administrativo) no
`seed-rbac.ts` + action-keys em `action-map.ts`:
`view_sap` (VIEW — página), `send_sap` (CREATE — gerar faturamento/repasse/conciliação),
`manage_sap` (MANAGE — configuração e credenciais). Atualizar a tabela de
slugs em `authentication.md`.

---

## 4. Envio seguro (o ponto mais delicado)

Sem referência externa na API, o fluxo de cada documento é:

1. Validar todos os atendimentos (§5). Recusados saem com motivo.
2. **Reservar** em transação: criar `SapDocumento` `ENVIANDO` + itens ativos.
   Atendimento já com item ativo do mesmo tipo → recusado ("já enviado").
3. `POST` com `comments` = `CALEIDO:<id do SapDocumento>` (+ texto legível).
4. Resposta:
   - 200 → `ENVIADO`, grava `doc_num`, `resposta`.
   - 400/422 → `ERRO`, grava `message`, **itens inativados** (pode corrigir e reenviar).
   - **timeout / 5xx / rede → `INCERTO`**: itens continuam **ativos** (bloqueia
     reenvio automático). A tela mostra "verificar no SAP" e o usuário confirma
     manualmente: "não foi criado" (libera reenvio) ou "foi criado, docNum X"
     (vira ENVIADO). Nunca reenviar POST sozinho.
5. 401 → relogar uma vez e repetir **só se a requisição não chegou a ser
   aceita** (401 vem antes de processar — seguro repetir).

Se a pergunta 11 vier com referência/busca, o `INCERTO` passa a se resolver
sozinho consultando por referência.

---

## 5. Montagem dos pedidos (funções puras, testáveis sem a API)

`@/lib/sap/montar-pedido-venda.ts` e `@/lib/sap/montar-pedido-compra.ts`:
recebem atendimentos + cadastros + config, devolvem
`{ documentos: Pedido[], recusados: { agendamentoId, motivo, onde_corrigir }[] }`.

**Pedido de Venda** (faturamento):
- elegível: `status = ATENDIDO`, `valor_cobrado` preenchido, sem PV ativo,
  (glosado? — pergunta 7);
- cliente: convênio do atendimento (`Convenio.codigo_externo_1`) ou, se
  particular, o paciente (`paciente.codigo_externo_1`);
- filial SAP: `agendamento.filialId` → `Filial.sap_bpl_id` (filial do
  atendimento, campo autoritativo — Módulo 26);
- vencimento: `docDate` + `Convenio.prazo_pagamento_dias` (já existe);
- linha: `itemCode = Procedimento.codigo_externo`, `quantity 1`,
  `price = valor_cobrado`, centros de custo da filial, `usage` (pergunta 12).

**Pedido de Compra** (repasse):
- elegível: `ATENDIDO`, profissional com `codigo_fornecedor_sap`, regra de
  repasse resolvida, sem PC ativo;
- valor: `calcularRepasse`/`resolverRegra` (`@/lib/relatorios/repasse`, já
  existe) — **congelado** em `SapDocumentoItem.valor`;
- fornecedor: `profissional.codigo_fornecedor_sap`.

**Agrupamento** (pergunta 4): função única `agrupar(atendimentos, chave)` —
trocar de "um por atendimento" para "um por cliente" é mudar a chave.

Mensagens de recusa dizem **o que corrigir e onde**:
"Procedimento 'Terapia ABA (30 min)' sem código SAP → Procedimentos".

---

## 6. Cliente da API — `@/lib/sap/cliente.ts`

- `obterToken(config)`: usa o token cifrado do banco se `expiresAtUtc` > agora + 2 min; senão login e grava.
- `criarPedidoVenda`, `criarPedidoCompra`, `statusPedidoVenda`, `statusPedidoCompra`.
- Timeout 30s (POST) / 15s (GET); **nunca** retry automático em POST; GET com 2 tentativas.
- Erros tipados: `SapErroValidacao` (400/422, com `message`), `SapErroAuth`,
  `SapErroIndisponivel` (timeout/5xx/rede → vira `INCERTO` no POST).
- Log técnico via `registrarErroApi` — **sem** dados de paciente (regra de logs).

---

## 7. Rotas

| Rota | Método | Permissão | Faz |
|---|---|---|---|
| `/api/sap/config` | GET / PUT | `manage_sap` | ler (sem senha) / salvar config |
| `/api/sap/config/testar` | POST | `manage_sap` | login de teste, grava resultado |
| `/api/sap/atendimentos` | GET | `view_sap` | lista com filtros + valor cobrado, repasse, PV/PC e situação |
| `/api/sap/faturamento` | POST | `send_sap` | `{ agendamentoIds }` → PVs, resultado por atendimento |
| `/api/sap/repasse` | POST | `send_sap` | idem para PCs |
| `/api/sap/conciliacao` | POST | `send_sap` | atualiza status dos documentos selecionados |
| `/api/sap/documentos/[id]` | GET | `view_sap` | detalhe: payload, resposta, itens |
| `/api/sap/documentos/[id]/resolver` | POST | `manage_sap` | resolver `INCERTO` (criado com docNum X / não criado) |

Todas com `tenantId` (atendimento isola pelo paciente), `registrarErroApi`,
lote com **resultado por item** (`ResultadoLoteDialog` na tela).

---

## 8. Telas

- **`/financeiro/financeiro`** — padrão do Histórico de Atendimentos:
  KPIs (cobrado, repasse, enviados, pendentes, com erro, incertos) ·
  filtros (período, profissional, convênio, procedimento, filial, status do
  atendimento, status PV/PC, "ainda não enviados") · tabela com seleção
  múltipla (linha / página / todo o filtro) e as colunas da proposta ·
  ações em lote com confirmação ("12 atendimentos, 3 convênios, R$ X") e
  resultado por atendimento · exportação CSV.
- **Configuração** (botão na página, só `manage_sap`): ambiente, URL,
  usuário, senha (só escrita), "Testar conexão".
- **Cadastros**: campos de código SAP em Pacientes, Convênios, Procedimentos,
  Profissionais e Filiais (forms + detalhe).
- **Menu**: item "Integração SAP" em `navigation.ts`, seção Financeiro.

---

## 9. Fases

| Fase | Entrega | Horas (proposta) | Depende de |
|---|---|---|---|
| 0 | Respostas às 15 perguntas + credenciais de homologação | — | equipe SAP |
| 1 | `/database` cadastros + campos nos 5 formulários + validação de duplicidade | 20h | — (pode começar antes da Fase 0 terminar) |
| 2 | `/database` IntegracaoSap/SapDocumento/Item · `@/lib/cripto` · cliente da API · config + testar conexão · RBAC | 26h | perguntas 9, 14 |
| 3 | Montagem PV e PC (puras + testes) · validações · envio seguro (§4) · rotas de faturamento/repasse | 35h | perguntas 1–4, 7, 10–13 |
| 4 | Conciliação em lote + resolver INCERTO | 8h | pergunta 5 |
| 5 | Página `/financeiro/financeiro` + exportação + menu | 40h | Fases 2–4 |
| 6 | Homologação ponta a ponta, ajustes, produção, manual | 25h | homologação no ar |
| | **Total** | **154h + reserva 15h** | |

Ordem dentro da Fase 3: funções puras primeiro (testes com atendimentos reais
anonimizados), rotas depois — o mesmo padrão de `conciliarGuias`.

---

## 10. Premissas de dados (medido em 29/11/2026 — Espaço Singular)

| Item | Hoje | Impacto |
|---|---|---|
| Atendimentos `ATENDIDO` | **20** de ~850 agendamentos | PV só sai de atendimento finalizado; a clínica quase não finaliza (check-in novo ajuda) |
| Profissionais com regra de repasse | **1 de 22** (2 regras) | sem regra não há PC — cadastrar antes da virada |
| Cadastros a receber código SAP | 263 pacientes · 6 convênios · 7 procedimentos · 22 profissionais · 4 filiais | preenchimento é da clínica; a tela aponta o que falta |
| Pacientes com >1 convênio | 0 | §3.4 |

---

## 11. Checklist de manutenção ao concluir

- [ ] `CLAUDE.md`: módulo 30 na tabela; `SAP_CRYPTO_KEY` em Variáveis de Ambiente
- [ ] `typescript-prisma.md`: enums `TipoDocumentoSap`, `EstadoDocumentoSap`, `AmbienteSap`
- [ ] `multi-tenant.md`: `IntegracaoSap`, `SapDocumento`, `SapDocumentoItem` (com `tenantId`)
- [ ] `authentication.md`: slug `integracao_sap`
- [ ] `security.md`: credenciais de terceiros sempre cifradas; nunca devolver senha
- [ ] `api-patterns.md`: envio a sistema externo sem idempotência (§4)

## Conta bancária no pedido — FEITO (26/12/2026)

Implementado só no PV: modal de envio pede forma de pagamento e data de
recebimento (lote) e a conta por pedido; payload ganhou `formaPagamento`,
`dataRecebimento`, `banco`, `agencia`, `conta` (null em CAIXA/DINHEIRO).
Detalhes em `.claude/rules/api-patterns.md` ("Pedido ao SAP"). Texto da
decisão original:

A filial tem várias contas (`FilialContaBancaria`). Quando o SAP definir em qual
campo do payload e em qual pedido a conta entra: o modal de envio mostra a
conta da filial; com **uma** conta vai ela, com **mais de uma** quem envia
escolhe no modal (sem conta "principal" no cadastro). Pedido agrupa por
cardCode + BPL, e filiais com o mesmo BPL podem ter contas diferentes — tratar
a escolha por pedido.

