'use client'

import { useState, useEffect } from 'react'
import { format } from 'date-fns'
import { ptBR } from 'date-fns/locale'
import { Eye, Calendar, User, Users, Phone, Mail, MapPin, CreditCard, Stethoscope, Loader2, Link2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useAuth } from '@/hooks/useAuth'
import { ActionButton, PersonAvatar, StatusPill } from '@/components/kit'
import { formatarDataCivil, idadeEmAnos } from '@/lib/datas-fuso'

const SEXO_LABELS: Record<string, string> = {
  MASCULINO: 'Masculino',
  FEMININO: 'Feminino',
  OUTRO: 'Outro',
  PREFIRO_NAO_INFORMAR: 'Prefiro não informar',
}

const PARENTESCO_LABELS: Record<string, string> = {
  PAI: 'Pai',
  MAE: 'Mãe',
  TUTOR_LEGAL: 'Tutor Legal',
  AVO: 'Avô(ó)',
  IRMAO: 'Irmão(ã)',
  OUTRO: 'Outro',
}

interface ResponsavelData {
  id?: string
  nome: string
  telefone?: string | null
  parentesco: string
  cpf?: string | null
  financeiro: boolean
}

interface ConvenioVinculado {
  id?: string
  convenioId: string
  numero_carteirinha?: string | null
  principal: boolean
  convenio?: { id: string; razao_social: string; nome_fantasia: string | null }
}

interface ProfissionalOption {
  id: string
  name: string
  especialidade: string
}

interface Patient {
  id: string
  name: string
  cpf: string
  birthDate: string
  email?: string
  phone?: string
  address?: string
  sexo?: string | null
  cep?: string | null
  logradouro?: string | null
  numero?: string | null
  complemento?: string | null
  bairro?: string | null
  cidade?: string | null
  estado?: string | null
  guardianName?: string
  guardianPhone?: string
  healthInsurance?: string
  healthInsuranceNumber?: string
  codigo_externo_1?: string | null
  codigo_externo_2?: string | null
  convenioId?: string | null
  convenio?: { id: string; razao_social: string; nome_fantasia: string | null } | null
  profissionalId?: string | null
  profissional?: { id: string; nome: string; especialidade: string } | null
  responsaveis?: ResponsavelData[]
  convenios?: ConvenioVinculado[]
  createdAt: string
  updatedAt: string
}

interface PacienteDetailsDialogProps {
  patient: Patient
  onSuccess?: () => void
}

/** Bloco do modal v2: cartão `surface-muted` com cabeçalho de ícone em `brand`. */
function Bloco({ icone, titulo, children }: { icone?: React.ReactNode; titulo: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl bg-surface-muted p-5">
      <h3 className="flex items-center gap-2 text-[0.95rem] font-semibold text-ink [&>svg]:size-[1.1rem] [&>svg]:text-brand">
        {icone}
        {titulo}
      </h3>
      {children}
    </section>
  )
}

/** Rótulo em cima, valor embaixo. Vazio vira "—" em ink-4. */
function Campo({ rotulo, children }: { rotulo: string; children?: React.ReactNode }) {
  const vazio = children === null || children === undefined || children === ''
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-[0.75rem] text-ink-3">{rotulo}</p>
      <div className={vazio ? 'text-ink-4' : 'text-[0.95rem] text-ink'}>{vazio ? '—' : children}</div>
    </div>
  )
}

/** Linha "ícone · Rótulo: valor" de contato. */
function LinhaContato({ icone, rotulo, valor }: { icone: React.ReactNode; rotulo: string; valor: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 text-[0.95rem] [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-ink-4">
      {icone}
      <span className="shrink-0 text-ink-3">{rotulo}:</span>
      <span className="min-w-0 text-ink">{valor}</span>
    </div>
  )
}

export function PacienteDetailsDialog({ patient, onSuccess }: PacienteDetailsDialogProps) {
  const { user, isAdmin } = useAuth()
  const [open, setOpen] = useState(false)
  const [profissionais, setProfissionais] = useState<ProfissionalOption[]>([])
  const [profissionalSelecionado, setProfissionalSelecionado] = useState(patient.profissionalId || '_none')
  const [reatribuindo, setReatribuindo] = useState(false)

  useEffect(() => {
    if (!open) return
    setProfissionalSelecionado(patient.profissionalId || '_none')
    if (!isAdmin || !user) return

    fetch('/api/terapeutas', {
      headers: {
        'X-User-Data': btoa(JSON.stringify(user)),
        'X-Auth-Token': user.token,
      },
    })
      .then((r) => r.json())
      .then((result) => {
        if (result.success) setProfissionais(result.data)
      })
      .catch(() => {})
  }, [open, isAdmin, user, patient.profissionalId])

  const reatribuirTerapeuta = async () => {
    if (!user) return
    try {
      setReatribuindo(true)
      const novoId = profissionalSelecionado === '_none' ? null : profissionalSelecionado

      const response = await fetch('/api/pacientes', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'X-User-Data': btoa(JSON.stringify(user)),
          'X-Auth-Token': user.token,
        },
        body: JSON.stringify({ id: patient.id, profissionalId: novoId }),
      })

      const result = await response.json()
      if (!response.ok) {
        throw new Error(result.error || 'Erro ao reatribuir terapeuta')
      }

      if (onSuccess) onSuccess()
    } catch (error) {
      alert(error instanceof Error ? error.message : 'Erro ao reatribuir terapeuta')
    } finally {
      setReatribuindo(false)
    }
  }

  // Formatar data e hora para exibição
  const formatDateTime = (dateString: string) => {
    return format(new Date(dateString), 'dd/MM/yyyy \'às\' HH:mm', { locale: ptBR })
  }

  const formatCPF = (cpf: string) => {
    if (!cpf) return '-'
    return cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  }

  // Nascimento é dia civil: lido como texto, não como instante (ver datas-fuso)
  const age = idadeEmAnos(patient.birthDate)

  const enderecoEstruturado = [
    patient.logradouro && patient.numero ? `${patient.logradouro}, ${patient.numero}` : patient.logradouro,
    patient.complemento,
    patient.bairro,
    patient.cidade && patient.estado ? `${patient.cidade}/${patient.estado}` : patient.cidade,
    patient.cep,
  ]
    .filter(Boolean)
    .join(' - ')

  const enderecoExibicao = enderecoEstruturado || patient.address

  const responsaveis = patient.responsaveis || []
  const convenios = patient.convenios || []

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Eye className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="text-left">
          <DialogTitle className="flex items-center gap-2 text-[1.3rem]">
            <User className="size-5 text-brand" />
            Detalhes do Paciente
          </DialogTitle>
          <DialogDescription className="text-ink-3">
            Informações completas do paciente cadastrado no sistema.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* Identificação — faixa em gradiente, como no v2 */}
          <div className="flex items-center gap-4 rounded-[1.5rem] bg-[linear-gradient(115deg,var(--kpi-blue-from)_0%,var(--kpi-blue-via)_55%,var(--kpi-lavender-to)_100%)] p-5">
            <PersonAvatar nome={patient.name} tamanho={60} />
            <div className="min-w-0 space-y-2">
              <p className="truncate text-[1.3rem] leading-tight font-semibold text-ink">{patient.name}</p>
              <div className="flex flex-wrap items-center gap-2">
                {age !== null && <StatusPill tom="info">{age} {age === 1 ? 'ano' : 'anos'}</StatusPill>}
                <StatusPill tom="success" ponto>Ativo</StatusPill>
              </div>
            </div>
          </div>

          {/* Dados Pessoais */}
          <Bloco icone={<User />} titulo="Dados Pessoais">
            <div className="grid gap-4 sm:grid-cols-3">
              <Campo rotulo="CPF">
                <span className="tabular">{formatCPF(patient.cpf)}</span>
              </Campo>
              <Campo rotulo="Data de Nascimento">
                <span className="tabular inline-flex items-center gap-1.5">
                  <Calendar className="size-4 text-ink-4" />
                  {formatarDataCivil(patient.birthDate)}
                </span>
              </Campo>
              <Campo rotulo="Sexo">{patient.sexo ? SEXO_LABELS[patient.sexo] || patient.sexo : null}</Campo>
            </div>
          </Bloco>

          {/* Contato */}
          <Bloco icone={<Phone />} titulo="Informações de Contato">
            {!patient.phone && !patient.email && !enderecoExibicao ? (
              <p className="text-sm text-ink-3">Nenhuma informação de contato cadastrada</p>
            ) : (
              <div className="space-y-2.5">
                {patient.phone && <LinhaContato icone={<Phone />} rotulo="Telefone" valor={<span className="tabular">{patient.phone}</span>} />}
                {patient.email && <LinhaContato icone={<Mail />} rotulo="Email" valor={patient.email} />}
                {enderecoExibicao && <LinhaContato icone={<MapPin />} rotulo="Endereço" valor={enderecoExibicao} />}
              </div>
            )}
          </Bloco>

          {/* Responsáveis */}
          {(responsaveis.length > 0 || patient.guardianName || patient.guardianPhone) && (
            <Bloco icone={<Users />} titulo="Responsáveis">
              {responsaveis.length > 0 ? (
                <div className="space-y-2.5">
                  {responsaveis.map((r, i) => (
                    <div key={r.id || i} className="space-y-1.5 rounded-2xl bg-surface p-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <PersonAvatar nome={r.nome} tamanho={28} />
                        <span className="font-medium text-ink">{r.nome}</span>
                        <StatusPill tom="neutral">{PARENTESCO_LABELS[r.parentesco] || r.parentesco}</StatusPill>
                        {r.financeiro && <StatusPill tom="violet">Financeiro</StatusPill>}
                      </div>
                      {r.telefone && (
                        <p className="tabular flex items-center gap-2 text-sm text-ink-3">
                          <Phone className="size-3.5" />
                          {r.telefone}
                        </p>
                      )}
                      {r.cpf && <p className="tabular text-sm text-ink-3">CPF: {formatCPF(r.cpf)}</p>}
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {patient.guardianName && <LinhaContato icone={<User />} rotulo="Responsável Financeiro" valor={patient.guardianName} />}
                  {patient.guardianPhone && <LinhaContato icone={<Phone />} rotulo="Contato de Emergência" valor={<span className="tabular">{patient.guardianPhone}</span>} />}
                </div>
              )}
            </Bloco>
          )}

          {/* Convênios */}
          <Bloco icone={<CreditCard />} titulo="Convênios / Plano de Saúde">
            <div className="space-y-2.5">
              {convenios.length > 0 ? (
                convenios.map((c, i) => (
                  <div key={c.id || i} className="flex flex-wrap items-center gap-2">
                    <CreditCard className="size-4 text-ink-4" />
                    <StatusPill tom="info">{c.convenio?.nome_fantasia || c.convenio?.razao_social || 'Convênio'}</StatusPill>
                    {c.principal && <StatusPill tom="success">Principal</StatusPill>}
                    {c.numero_carteirinha && (
                      <span className="tabular text-sm text-ink-3">Carteirinha: {c.numero_carteirinha}</span>
                    )}
                  </div>
                ))
              ) : patient.convenio || patient.healthInsurance ? (
                <div className="flex flex-wrap items-center gap-2">
                  <CreditCard className="size-4 text-ink-4" />
                  <StatusPill tom="info">
                    {patient.convenio
                      ? patient.convenio.nome_fantasia || patient.convenio.razao_social
                      : patient.healthInsurance}
                  </StatusPill>
                  {patient.healthInsuranceNumber && (
                    <span className="tabular text-sm text-ink-3">Matrícula: {patient.healthInsuranceNumber}</span>
                  )}
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <CreditCard className="size-4 text-ink-4" />
                  <StatusPill tom="neutral">Particular</StatusPill>
                </div>
              )}
            </div>
          </Bloco>

          {/* Integração SAP (Módulo 30) */}
          <Bloco icone={<Link2 />} titulo="Integração SAP">
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo rotulo="Código Externo 1">{patient.codigo_externo_1 ? <span className="tabular">{patient.codigo_externo_1}</span> : null}</Campo>
              <Campo rotulo="Código Externo 2 (centro de custo)">{patient.codigo_externo_2 ? <span className="tabular">{patient.codigo_externo_2}</span> : null}</Campo>
            </div>
          </Bloco>

          {/* Terapeuta Responsável */}
          <Bloco icone={<Stethoscope />} titulo="Terapeuta Responsável">
            {isAdmin ? (
              <div className="flex items-center gap-2">
                <Select value={profissionalSelecionado} onValueChange={setProfissionalSelecionado}>
                  <SelectTrigger className="h-11 flex-1 rounded-full border-hairline bg-surface">
                    <SelectValue placeholder="Selecione o terapeuta" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="_none">Não atribuído</SelectItem>
                    {profissionais.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name} {p.especialidade ? `— ${p.especialidade}` : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <ActionButton
                  disabled={reatribuindo || profissionalSelecionado === (patient.profissionalId || '_none')}
                  onClick={reatribuirTerapeuta}
                >
                  {reatribuindo ? <Loader2 className="animate-spin" /> : null}
                  Salvar
                </ActionButton>
              </div>
            ) : (
              <p className="text-sm text-ink">
                {patient.profissional
                  ? `${patient.profissional.nome}${patient.profissional.especialidade ? ` — ${patient.profissional.especialidade}` : ''}`
                  : 'Não atribuído'}
              </p>
            )}
          </Bloco>

          {/* Informações do Sistema */}
          <Bloco titulo="Informações do Sistema">
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo rotulo="Cadastrado em"><span className="tabular">{formatDateTime(patient.createdAt)}</span></Campo>
              <Campo rotulo="Última atualização"><span className="tabular">{formatDateTime(patient.updatedAt)}</span></Campo>
              <Campo rotulo="ID do Sistema"><span className="tabular text-sm break-all">{patient.id}</span></Campo>
            </div>
          </Bloco>
        </div>

        <div className="flex justify-end pt-2">
          <ActionButton variant="secondary" onClick={() => setOpen(false)}>
            Fechar
          </ActionButton>
        </div>
      </DialogContent>
    </Dialog>
  )
}
