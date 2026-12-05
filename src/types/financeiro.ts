import type { AmbienteSap, OrigemStatusFinanceiro, StatusFinanceiro } from "@prisma/client";
import type { DiagnosticoSap } from "@/lib/sap/cliente";
import type { LinhaDescrita, PedidoMontado, RecusaPedido } from "@/lib/sap/montar-pedidos";
import type { PedidoSapResumo } from "@/lib/sap/status-sap";

/** Um pedido enviado (teste ou real) e o que o SAP respondeu */
export interface ResultadoPedidoTeste {
  /** só no envio real: número do envio e referência gravada */
  numero?: number;
  referencia?: string;
  /** só no envio real: INCERTO = pode ter sido criado, conferir no SAP */
  incerto?: boolean;
  cardCode: string;
  /** filial do SAP do cabeçalho e filiais do Caleidoscópio no pedido */
  bpl?: number;
  filiais?: string[];
  parceiro: string;
  atendimentos: number;
  /** quais atendimentos foram neste pedido (paciente · data · procedimento) */
  linhas?: LinhaDescrita[];
  total: number;
  ok: boolean;
  docNum: string | null;
  mensagem: string;
  diagnostico: DiagnosticoSap | null;
}

/** Um envio ao SAP no histórico (GET /api/financeiro/sap/documentos) */
export interface DocumentoSapHistorico {
  id: string;
  numero: number;
  referencia: string;
  tipo: "PV" | "PC";
  ambiente: AmbienteSap;
  parceiro: string;
  cardCode: string;
  total: number;
  estado: "ENVIANDO" | "ENVIADO" | "ERRO" | "INCERTO";
  docNum: number | null;
  statusSap: string | null;
  cancelado: boolean;
  statusConsultadoEm: string | null;
  /** motivo do erro, ou nota de quem confirmou um pedido incerto */
  erro: string | null;
  enviadoPor: string | null;
  enviadoEm: string;
  itens: { descricao: string; valor: number; ativo: boolean }[];
}

/** Resposta de POST /api/financeiro/sap/teste */
export interface RespostaTesteSap {
  success: boolean;
  error?: string;
  ambiente?: AmbienteSap;
  /** só no envio real: integração ligada em Configurações */
  ativo?: boolean;
  ignorados?: number;
  bloqueios?: string[];
  avisos?: string[];
  pedidos?: PedidoMontado[];
  recusados?: RecusaPedido[];
  enviado?: boolean;
  resultados?: ResultadoPedidoTeste[];
  naoEnviados?: number;
  erroLogin?: string;
  diagnosticoLogin?: DiagnosticoSap | null;
}

/** Uma linha da página Financeiro (atendimento finalizado) */
export interface AtendimentoFinanceiro {
  id: string;
  data_hora: string;
  horario_fim: string;
  duracao_minutos: number;
  status_financeiro: StatusFinanceiro;
  paciente: { id: string; nome: string };
  profissional: { id: string; nome: string; especialidade: string | null; temCodigoSap: boolean };
  procedimento: { id: string; nome: string; codigo: string | null } | null;
  /** null = particular */
  convenio: { id: string; nome: string } | null;
  /** null = sem preço cadastrado (não é zero) */
  valor_cobrado: number | null;
  /** null = sem regra de repasse, ou regra percentual sem valor cobrado */
  valor_repasse: number | null;
  regra_repasse: string;
  sala: string | null;
  filial: string | null;
  /** Pedido de Venda ATIVO deste atendimento (docNum devolvido e status consultado no SAP) */
  sap_pv: PedidoSapResumo | null;
  /** Pedido de Compra ATIVO deste atendimento */
  sap_pc: PedidoSapResumo | null;
}

export interface ResumoStatusFinanceiro {
  quantidade: number;
  /** soma dos valores conhecidos */
  valor: number;
}

export interface ResumoFinanceiro {
  total: ResumoStatusFinanceiro;
  porStatus: Record<StatusFinanceiro, ResumoStatusFinanceiro>;
  /** atendimentos sem valor cobrado (fora das somas) */
  semValor: number;
}

export interface ResumoRepasse {
  atendimentos: number;
  valor_cobrado: number;
  valor_repasse: number;
  /** atendimentos sem repasse calculável */
  semRepasse: number;
  profissionais: number;
  /** profissionais sem código de fornecedor no SAP — sem ele não há Pedido de Compra */
  profissionaisSemCodigoSap: number;
}

export interface RespostaFinanceiro {
  success: boolean;
  data: AtendimentoFinanceiro[];
  total: number;
  page: number;
  pageSize: number;
  resumo: ResumoFinanceiro;
  resumoRepasse: ResumoRepasse;
  error?: string;
}

export interface FiltrosFinanceiro {
  dataInicio: Date;
  dataFim: Date;
  busca: string;
  profissionalId: string | null;
  /** "particular" = atendimentos particulares */
  convenioId: string | null;
  procedimentoId: string | null;
  filialId: string | null;
  status: StatusFinanceiro[];
}

export interface ItemHistoricoFinanceiro {
  id: string;
  status_anterior: StatusFinanceiro;
  status_novo: StatusFinanceiro;
  origem: OrigemStatusFinanceiro;
  usuario_nome: string | null;
  observacao: string | null;
  createdAt: string;
}
