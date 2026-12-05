export type CategoriaGlosa =
  | "ADMINISTRATIVA"
  | "TECNICA"
  | "LINEAR"
  | "DUPLICIDADE"
  | "TABELA"
  | "PRAZO"
  | "DOCUMENTACAO"
  | "OUTROS";

export type StatusGlosa =
  | "PENDENTE"
  | "EM_RECURSO"
  | "RECUPERADA"
  | "PARCIAL"
  | "NEGADA"
  | "ACATADA";

export const CATEGORIA_GLOSA_LABEL: Record<CategoriaGlosa, string> = {
  ADMINISTRATIVA: "Administrativa",
  TECNICA:        "Técnica",
  LINEAR:         "Linear",
  DUPLICIDADE:    "Duplicidade",
  TABELA:         "Tabela/Valor",
  PRAZO:          "Prazo",
  DOCUMENTACAO:   "Documentação",
  OUTROS:         "Outros",
};

export const STATUS_GLOSA_LABEL: Record<StatusGlosa, string> = {
  PENDENTE:    "Pendente",
  EM_RECURSO:  "Em Recurso",
  RECUPERADA:  "Recuperada",
  PARCIAL:     "Parcialmente Recuperada",
  NEGADA:      "Negada",
  ACATADA:     "Acatada",
};

export const STATUS_GLOSA_BADGE: Record<StatusGlosa, string> = {
  PENDENTE:   "bg-warning-soft text-warning-ink",
  EM_RECURSO: "bg-info-soft text-info-ink",
  RECUPERADA: "bg-success-soft text-success-ink",
  PARCIAL:    "bg-success-soft text-success-ink",
  NEGADA:     "bg-danger-soft text-danger-ink",
  ACATADA:    "bg-surface-sunken text-ink-3",
};

export const CATEGORIA_GLOSA_COLOR: Record<CategoriaGlosa, string> = {
  ADMINISTRATIVA: "#f59e0b",
  TECNICA:        "#ef4444",
  LINEAR:         "#8b5cf6",
  DUPLICIDADE:    "#ec4899",
  TABELA:         "#3b82f6",
  PRAZO:          "#f97316",
  DOCUMENTACAO:   "#6366f1",
  OUTROS:         "#9ca3af",
};

export interface GlosaHistoricoItem {
  id: string;
  status_anterior: StatusGlosa | null;
  status_novo: StatusGlosa;
  titulo: string;
  descricao: string;
  usuario_nome: string;
  createdAt: string;
}

export interface Glosa {
  id: string;
  tenantId: string;
  agendamentoId: string | null;
  data_atendimento: string | null;
  paciente: { id: string; nome: string };
  profissional: { id: string; nome: string } | null;
  procedimento: { id: string; nome: string; codigo: string | null } | null;
  convenio: { id: string; nome: string } | null;
  valor_cobrado: number;
  valor_glosado: number;
  valor_recuperado: number | null;
  categoria: CategoriaGlosa;
  codigo_glosa: string | null;
  motivo: string;
  status: StatusGlosa;
  data_glosa: string;
  data_recurso: string | null;
  data_resolucao: string | null;
  observacoes: string | null;
  historico?: GlosaHistoricoItem[];
  /** Guia glosada do demonstrativo ainda sem atendimento vinculado */
  sem_vinculo: boolean;
  /** Paciente conhecido (do atendimento ou provável pela carteirinha) */
  paciente_identificado: boolean;
  /** Data-limite para recorrer; null em glosa antiga sem prazo calculado */
  prazo_recurso: string | null;
  /** 0 = vence hoje; negativo = vencido */
  dias_para_prazo: number | null;
  /** Guia do demonstrativo que originou a glosa (importação TISS) */
  guia: {
    operadora_nome: string | null;
    numero_carteira: string | null;
    senha: string | null;
    numero_guia_prestador: string | null;
  } | null;
}

/** Alertas da clínica inteira — ignoram o filtro de período: nada pode passar batido */
export interface GlosaAlertas {
  vencidas_qtd: number;
  vencidas_valor: number;
  vencendo_qtd: number;   // pendentes que vencem nos próximos DIAS_ALERTA_PRAZO dias
  vencendo_valor: number;
  sem_vinculo_qtd: number;
  sem_vinculo_valor: number;
}

export interface GlosaResumo {
  total_glosas: number;
  valor_glosado_total: number;
  valor_recuperado_total: number;
  valor_em_recurso: number;
  pendentes: number;
  taxa_recuperacao: number;   // recuperado ÷ glosado resolvido (RECUPERADA+PARCIAL+NEGADA)
  taxa_glosa: number;         // glosado ÷ faturado ATENDIDO no período
  alertas?: GlosaAlertas;
}

export interface GlosaListResponse {
  success: boolean;
  data: Glosa[];
  total: number;
  page: number;
  pageSize: number;
  resumo: GlosaResumo;
  periodo: { inicio: string; fim: string };
}

export interface GlosaDashboard {
  resumo: GlosaResumo;
  por_categoria: Array<{ categoria: CategoriaGlosa; total: number; valor: number }>;
  por_convenio: Array<{ convenioId: string; nome: string; total: number; valor: number }>;
  por_status: Array<{ status: StatusGlosa; total: number; valor: number }>;
  evolucao_mensal: Array<{ mes: string; glosado: number; recuperado: number }>;
}

export interface GlosaFiltros {
  dataInicio: Date;
  dataFim: Date;
  status: StatusGlosa[];
  categoria: CategoriaGlosa | null;
  convenioId: string | null;
  pacienteBusca: string;
  /** Atalho dos alertas: ignora o período e filtra pelo prazo / vínculo */
  situacao?: SituacaoGlosa | null;
}

export type SituacaoGlosa = "vencendo" | "vencidas" | "sem_vinculo";

export const SITUACAO_GLOSA_LABEL: Record<SituacaoGlosa, string> = {
  vencendo: "Vencendo em 7 dias",
  vencidas: "Prazo vencido",
  sem_vinculo: "Sem atendimento vinculado",
};
