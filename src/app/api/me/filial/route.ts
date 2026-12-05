import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getAuthenticatedUser } from '@/lib/auth/server'
import { registrarErroApi } from "@/lib/erro-prisma";
import { garantirMatriz } from "@/lib/filial-matriz";

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN']

// GET /api/me/filial — retorna a filial vinculada e o perfil RBAC do usuário logado.
// O perfil RBAC (página de permissões) é a fonte de verdade para "isAdmin".
export async function GET(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser(request)
    if (!user) return NextResponse.json({ error: 'Não autenticado' }, { status: 401 })
    if (!user.tenant?.id) return NextResponse.json({ error: 'Sem tenant' }, { status: 403 })

    // Clínica nova (sem nenhuma filial) ganha a Matriz no primeiro acesso.
    // Não derruba a sessão se falhar — ver @/lib/filial-matriz.
    await garantirMatriz(user.tenant.id)

    const ur =await prisma.usuarioRole.findUnique({
      where: { usuarioId_tenantId: { usuarioId: user.id, tenantId: user.tenant.id } },
      select: {
        filialId: true,
        filial: { select: { id: true, nome: true, cor: true, ativo: true } },
        role: { select: { nome: true } },
      },
    })

    // Fonte de verdade = role RBAC; fallback p/ role do SSO
    const rbacRole = ur?.role?.nome ?? null
    const roleEfetivo = (rbacRole ?? user.role ?? '').toUpperCase()
    const isAdmin = ADMIN_ROLES.includes(roleEfetivo)

    return NextResponse.json({
      filialId: ur?.filialId ?? null,
      filial: ur?.filial ?? null,
      rbacRole,
      isAdmin,
    })
  } catch (error) {
    const { ref, classificacao } = registrarErroApi({ rota: "/api/me/filial", acao: "GET" }, error);return NextResponse.json(
      { error: classificacao.mensagem ?? 'Erro interno', details: classificacao.detalhe, ref },
      { status: classificacao.mensagem && classificacao.categoria !== "conexao" ? 400 : 500 }
    );
  }
}
