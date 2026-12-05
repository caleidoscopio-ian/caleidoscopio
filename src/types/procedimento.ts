import { z } from 'zod'

// ─── Constantes ───────────────────────────────────────────────────────────────

export const ESPECIALIDADES = [
  'Fonoaudiologia',
  'Terapia Ocupacional',
  'Psicologia',
  'Fisioterapia',
  'Neuropsicologia',
  'Psicopedagogia',
  'Musicoterapia',
  'Educação Física Adaptada',
  'Nutrição',
  'Medicina',
  'Outros',
] as const

export type Especialidade = typeof ESPECIALIDADES[number]

// ─── Interfaces ───────────────────────────────────────────────────────────────

export interface Procedimento {
  id: string
  tenantId: string
  nome: string
  descricao: string | null
  codigo: string | null
  /** Integração SAP: centro de custo 2 (costingCode2) da linha do pedido — diferente do código TUSS */
  codigo_externo?: string | null
  valor: number | null
  valor_particular: number | null
  duracao_padrao: number | null
  tempo_minimo: number | null
  tempo_maximo: number | null
  especialidade: string | null
  requer_autorizacao: boolean
  observacoes: string | null
  cor: string | null
  icone: string | null
  filialId: string | null
  ativo: boolean
  createdAt: string
  updatedAt: string
  _count?: {
    agendamentos: number
    tabelasConvenio: number
    regrasRepasse: number
    pacoteProcedimentos: number
  }
}

// ─── Zod Schema ───────────────────────────────────────────────────────────────

export const procedimentoSchema = z.object({
  nome: z.string().min(1, 'Nome é obrigatório'),
  codigo: z.string().optional().nullable(),
  codigo_externo: z.string().max(50, 'No máximo 50 caracteres').optional().nullable(),
  descricao: z.string().optional().nullable(),
  // valor/valor_particular continuam fora do formulário — o valor é definido por convênio.
  // A duração da sessão voltou como campo obrigatório: é ela que dimensiona o
  // slot na agenda. No banco a coluna segue nullable (registros antigos ainda
  // não têm valor); a obrigatoriedade é garantida aqui e na API.
  // O campo do formulário já entrega number (ou undefined quando vazio), então
  // não usamos z.coerce — ele tornaria o tipo de entrada `unknown` e quebraria
  // a tipagem do react-hook-form.
  duracao_padrao: z
    .number({ error: 'Duração da sessão é obrigatória' })
    .int('Use minutos inteiros')
    .min(1, 'Duração deve ser maior que zero')
    .max(600, 'Duração máxima de 600 minutos'),
  especialidade: z.string().optional().nullable(),
  requer_autorizacao: z.boolean().optional(),
  observacoes: z.string().optional().nullable(),
  cor: z.string().optional().nullable(),
  icone: z.string().optional().nullable(),
  filialId: z.string().optional().nullable(),
})

export type ProcedimentoFormData = z.infer<typeof procedimentoSchema>

// ─── Helpers ─────────────────────────────────────────────────────────────────

export function formatDuracao(minutos: number | null): string {
  if (!minutos) return '—'
  if (minutos < 60) return `${minutos} min`
  const h = Math.floor(minutos / 60)
  const m = minutos % 60
  return m > 0 ? `${h}h ${m}min` : `${h}h`
}

export function formatBRL(valor: number | null): string {
  if (valor === null || valor === undefined) return '—'
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(valor)
}
