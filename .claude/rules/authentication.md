---
paths:
  - "src/app/api/auth/**/*.ts"
  - "src/hooks/useAuth.tsx"
  - "src/lib/manager-client*.ts"
  - "src/components/ProtectedRoute.tsx"
  - "src/middleware.ts"
---

# Autenticação — SSO com Sistema 1

## Fluxo SSO

1. Login via `managerClient.ssoLogin()` → Sistema 1 valida → gera token SSO
2. Token validado periodicamente (cada 5 min) via `managerClient.validateSSOToken()`
3. Dados do usuário em localStorage: `edu_auth_user`, `edu_auth_token`
4. Auto-logout em respostas 401

## Arquivos-chave

- `src/lib/manager-client.ts` — Client SSO (authenticateUser, validateAccess, generateSSOToken)
- `src/hooks/useAuth.tsx` — Context de auth (user, tenant, isAdmin, config)
- `src/components/ProtectedRoute.tsx` — Wrapper de proteção de rotas
- `src/middleware.ts` — Middleware Next.js (valida token em cookies/Authorization)

## Uso em Páginas

```tsx
'use client';
import { useAuth } from '@/hooks/useAuth';
import ProtectedRoute from '@/components/ProtectedRoute';

export default function MinhaPage() {
  return (
    <ProtectedRoute>
      <ConteudoProtegido />
    </ProtectedRoute>
  );
}

function ConteudoProtegido() {
  const { user, tenant, isAdmin, config } = useAuth();
  // user.tenantId para queries
}
```

## useAuth() retorna

- `user` — Dados do usuário autenticado (inclui tenantId, role)
- `tenant` — Dados da clínica/tenant
- `isAuthenticated` — Status de autenticação
- `isAdmin` — Verifica role admin
- `config` — Configurações específicas do tenant
- `login(data)` — Função de login
- `logout()` — Função de logout

## Rotas Públicas

Definidas em `src/middleware.ts`: `/`, `/login`, `/api/health`

## RBAC — Proteção de Rotas

**REGRA**: Toda nova página DEVE ter `<ProtectedRoute requiredPermission={{ resource, action }}>`.

O `resource` DEVE ser o slug exato definido em `prisma/seed-rbac.ts`. Nunca inventar slugs.

### Slugs de recursos válidos (atualizar ao adicionar novo recurso)

| Slug | Descrição |
|------|-----------|
| `dashboard` | Dashboard |
| `pacientes` | Pacientes |
| `agenda` | Agenda |
| `prontuarios` | Prontuários |
| `anamneses` | Anamneses |
| `atividades` | Atividades Clínicas |
| `curriculum` | Curriculum |
| `avaliacoes` | Avaliações |
| `evolucao` | Evolução/Fases |
| `relatorios` | Relatórios — também Histórico de Atendimentos e `/financeiro`; `UPDATE` = `edit_status_financeiro` (mudar status financeiro em lote) e `send_sap` (Gerar Faturamento/Repasse/Conciliação no SAP) |
| `terapeutas` | Profissionais/Terapeutas |
| `salas` | Salas |
| `procedimentos` | Procedimentos |
| `usuarios` | Usuários |
| `convenios` | Convênios |
| `permissoes` | Permissões RBAC |
| `configuracoes` | Configurações (`/configuracoes`) — action-keys `view_configuracoes` (VIEW) e `edit_configuracoes` (UPDATE); só admins no seed |

### API routes — hasPermission

Usar sempre as action-keys de `src/lib/auth/action-map.ts`:
```typescript
if (!await hasPermission(user, 'view_professionals')) { ... }
```

Nunca usar `user.role === 'ADMIN'` diretamente — sempre passar pelo RBAC.

## Fonte de verdade = perfil RBAC (página de permissões), NÃO o role do SSO

O `user.role` vem do Sistema 1 (SSO) e **não** reflete o perfil configurado na página de
permissões. A verdade é o perfil RBAC local (`UsuarioRole → Role`).

- `getAuthenticatedUser` expõe `user.rbacRole` (nome do perfil RBAC; fallback p/ SSO).
- **Autorizar AÇÕES** (criar/editar/excluir): SEMPRE `await hasPermission(user, '<action_key>')`.
  Nunca gatear escrita por `user.role` (ex: `user.role.toLowerCase() === 'admin'` é PROIBIDO).
- **Escopo administrativo** (ex: ver todas as filiais vs. só a própria): usar o helper
  `isAdminUser(user)` de `@/lib/auth/server` (baseado em `rbacRole`), nunca `user.role`.

```typescript
import { isAdminUser, hasPermission } from '@/lib/auth/server'

const isAdmin = isAdminUser(user)                       // escopo (filial, etc.)
const filialFiltro = !isAdmin ? (user.filialId ?? null) : (searchParams.get('filialId') || null)

if (!await hasPermission(user, 'manage_rooms')) { ... } // autorizar ação
```

No frontend, o `isAdmin` do `FilialProvider`/`useFilial` vem de `/api/me/filial`
(campo `isAdmin`, calculado pelo RBAC) — não do `user.role` do SSO.

## Identidade no servidor vem do token, nunca do corpo

`POST /api/auth/set-cookie` recebe **só o token** e obtém usuário, clínica e
perfil via `managerClient.getSSOTokenUser(token)`. Antes ele aceitava
`userId`/`tenantId`/`ssoRole` do navegador sem validar e rodava o bootstrap
RBAC com eles — qualquer um criava `UsuarioRole` + profissional para um id
arbitrário, com o perfil que escolhesse. Rota que precisa saber **quem é** o
usuário fora do `getAuthenticatedUser` usa `getSSOTokenUser`.

## Identidade do usuário (e-mail, nome) — o Manager é a fonte da verdade

O Sistema 1 autentica, então **e-mail e nome valem o que está no Manager**.
`profissional.email` e `profissional.nome` são cópias locais. Cadastro e edição
continuam no App, mas toda alteração passa pelo Manager primeiro
(`@/lib/sincronizar-usuario-manager`):

| Direção | Quando | O que faz |
|---|---|---|
| App → Manager | `PUT /api/terapeutas` e `PUT /api/terapeutas/[id]` | `propagarIdentidadeAoManager` grava no Manager **antes** do banco local; se o Manager recusar (e-mail em uso → 409), nada é salvo |
| Manager → App | login (`/api/auth/set-cookie`) e `GET /api/usuarios-sistema1` | `sincronizarEmailsDoTenant` realinha **só o e-mail** local pelo Manager |

- **Só o e-mail volta do Manager.** O e-mail do Manager é, por definição, o que
  funciona no login. O nome é editado no App; realinhá-lo pela leitura
  desfaria a edição (havia 1 caso assim quando a regra entrou).
- **Trocar o e-mail de login exige `edit_usuarios`**, além do `edit_professionals`
  da ficha: muda a credencial de acesso. Profissional sem `usuarioId` (sem
  login) continua com e-mail só local.
- **E-mail sempre minúsculo.** Todo ponto que recebe e-mail normaliza com
  `normalizarEmail` (`@/lib/email`, existe nos dois projetos) antes de gravar.
  As **buscas** (login, validate-access, unicidade) usam `filtroEmail` no
  Manager, que ignora a caixa, para não travar quem ainda tem registro antigo
  com maiúsculas. No App, `ssoLogin` normaliza antes de enviar.
- Rotas SSO do Manager: `PUT /api/users/[id]/update-with-sso` (email/nome, grava
  `AuditLog`) e `GET /api/users/list-with-sso` (usuários da clínica do token —
  nunca de um `tenantId` vindo da requisição). O `GET /api/users` do Manager
  exige cookie de sessão do próprio Manager e não serve ao App.
- Falha do Manager na **leitura** nunca derruba tela nem login (segue com a
  cópia local); na **escrita** bloqueia, com 502.
