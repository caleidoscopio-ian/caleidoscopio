# Segurança — Checklist e Práticas Proibidas

## Práticas PROIBIDAS (NEVER)

- NUNCA usar tipo `any` — usar tipos Prisma ou interfaces específicas
- NUNCA query sem `tenantId` em models isolados
- NUNCA expor IDs internos em URLs (usar UUIDs)
- NUNCA confiar em dados client-side de tenant/user para autorização
- NUNCA usar `dangerouslySetInnerHTML` sem sanitização
- NUNCA armazenar dados sensíveis em localStorage (tokens são exceção controlada pelo SSO)
- NUNCA commitar `console.log` statements
- NUNCA usar operações síncronas que bloqueiam UI
- NUNCA importar de `src/` — usar aliases (`@/`)
- NUNCA mutar props ou state diretamente
- NUNCA pular error boundaries para operações async
- NUNCA referenciar campos que não existem no schema
- NUNCA atribuir query params a enums sem validação
- NUNCA commitar arquivos `.env` ou dumps de banco

## Credenciais de terceiros (SAP e futuras integrações)

- Senha e token de serviço externo são gravados **cifrados** com `cifrar`/`decifrar`
  de `@/lib/cripto` (AES-256-GCM, chave `CONFIG_SECRET_KEY`, formato `v1:iv:tag:dado`).
  Sem a chave o helper **lança erro** — nunca cai para texto puro.
- A credencial **nunca volta ao navegador**, nem cifrada: o GET devolve só
  `senhaDefinida: boolean` (ver `configPublica` em `@/lib/sap/config`).
- Campo de senha vazio no formulário = **manter** a atual; apagar só com
  `limparSenha: true` explícito. Salvar outro campo não pode derrubar a credencial.
- Mudou usuário, senha, ambiente ou URL → token guardado e resultado do último
  teste são zerados (não valem para o destino novo).
- URL de API configurável pela tela é chamada **pelo servidor**: aceitar só
  `https://`, sem usuário/senha embutidos, sem `?`/`#` (reduz SSRF); só admins editam.
- Nunca logar usuário, senha ou token — nem em `registrarErroApi`.
- Diagnóstico de chamada externa mostrado na tela (ex.: "Testar conexão") leva
  a senha e o token **mascarados** (`•••• (N caracteres)`), nunca o valor — ver
  `DiagnosticoSap` em `@/lib/sap/cliente`.
- URL colada pela clínica é reduzida ao endereço base (`urlBaseSap`): colar o
  endereço do Swagger ou da rota de login não pode gerar caminho duplicado.

## Isolamento Multi-Tenant

- Todas queries incluem filtro `tenantId`
- API routes validam acesso do tenant
- Respostas não vazam dados cross-tenant

## Proteção de Dados

- Sanitização de input em todos os formulários
- XSS via escaping padrão do React
- CSRF tokens para operações que alteram estado
- 401 → auto-logout automático

## Performance

- LCP < 2.5s · FID < 100ms · CLS < 0.1
- Bundle < 300KB main chunk
- Usar `next/image` para imagens
- Usar `next/font` para fontes
