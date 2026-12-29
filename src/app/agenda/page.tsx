/* eslint-disable @typescript-eslint/no-unused-vars */
/* eslint-disable react-hooks/exhaustive-deps */
/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { useState, useEffect, useCallback } from "react";
import { MainLayout } from "@/components/main-layout";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Calendar,
  CalendarDays,
  CheckCircle2,
  XCircle,
  Clock,
  LayoutGrid,
  Plus,
  ChevronLeft,
  ChevronRight,
  User,
  Users,
  Landmark,
} from "lucide-react";
import { AgendaDiaria } from "@/components/agenda/agenda-diaria";
import { AgendaDiariaResumo } from "@/components/agenda/agenda-diaria-resumo";
import { AgendaSemanal } from "@/components/agenda/agenda-semanal";
import { AgendaSemanalResumo } from "@/components/agenda/agenda-semanal-resumo";
import { AgendaMensal } from "@/components/agenda/agenda-mensal";
import { GradeHorarios } from "@/components/agenda/grade-horarios";
import { GradeBloco } from "@/components/agenda/grade-horarios-utils";
import { AgendamentoDetailsDialog } from "@/components/agenda/agendamento-details-dialog";
import {
  descreverResultadoSerie,
  opcoesEscopo,
  type EscopoSerie,
} from "@/lib/serie-agendamento";
import { NovoAgendamentoForm, type ValorPaciente } from "@/components/forms/novo-agendamento-form";
import { Agendamento, StatusAgendamento } from "@/types/agendamento";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { useFilial } from "@/hooks/useFilial";
import { usePermissions } from "@/hooks/usePermissions";
import {
  format,
  addDays,
  subDays,
  addMonths,
  subMonths,
  startOfDay,
  endOfDay,
  startOfWeek,
  endOfWeek,
  startOfMonth,
  endOfMonth,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { useToast } from "@/hooks/use-toast";
import {
  ResultadoLoteDialog,
  type ResultadoLote,
} from "@/components/agenda/resultado-lote-dialog";
import ProtectedRoute from "@/components/ProtectedRoute";
import {
  PageHeader,
  StatCard,
  Panel,
  ActionButton,
  IconButton,
  Segmented,
} from "@/components/kit";

type ViewMode = "day" | "week" | "month";
type AgendaTab = "geral" | "grade";

function AgendaPageContent() {
  const { user, isAdmin, tenant } = useAuth();
  const { filiais } = useFilial();
  const { toast } = useToast();
  const router = useRouter();
  // "Iniciar Atendimento" leva a Iniciar Sessão: só para quem pode iniciar sessões
  const { can } = usePermissions();
  const podeIniciarSessao = can("sessoes", "CREATE");
  // Resultado por data da recorrência: a API diz o motivo de cada falha, e sem
  // isso a recepção só via "0 criados, 11 falhas" sem saber por quê
  const [resultadoLote, setResultadoLote] = useState<ResultadoLote[] | null>(null);

  // Busca grade de um profissional (usado pelo form para aviso soft constraint)
  const fetchGrade = async (profissionalId: string) => {
    if (!user) return [];
    try {
      const res = await fetch(`/api/terapeutas/${profissionalId}/grade`, {
        headers: {
          "X-User-Data": btoa(JSON.stringify(user)),
          "X-Auth-Token": user.token,
        },
      });
      const data = await res.json();
      return data.success ? data.data : [];
    } catch {
      return [];
    }
  };

  // Filiais em que o profissional pode ser agendado (grade ∩ escopo do usuário).
  // O formulário usa isto para o segundo campo: profissional → filial → sala.
  const fetchFiliaisDoProfissional = useCallback(
    async (profissionalId: string) => {
      if (!user) return { filiais: [], temGrade: false, foraDoEscopoDoUsuario: [] };
      try {
        const res = await fetch(`/api/terapeutas/${profissionalId}/filiais`, {
          headers: {
            "X-User-Data": btoa(JSON.stringify(user)),
            "X-Auth-Token": user.token,
          },
        });
        const json = await res.json();
        if (!json?.success) return { filiais: [], temGrade: false, foraDoEscopoDoUsuario: [] };
        return {
          filiais: json.data,
          temGrade: json.diagnostico?.temGrade ?? false,
          foraDoEscopoDoUsuario: json.diagnostico?.foraDoEscopoDoUsuario ?? [],
        };
      } catch {
        return { filiais: [], temGrade: false, foraDoEscopoDoUsuario: [] };
      }
    },
    [user]
  );

  // Filtro local de filial — independente do seletor global do sidebar
  // Admin: pode trocar pelo dropdown local; não-admin: usa filialId do token (server-side)
  const [selectedFilialId, setSelectedFilialId] = useState<string | null>(null);

  const [selectedDate, setSelectedDate] = useState(new Date());
  const [viewMode, setViewMode] = useState<ViewMode>("day");
  const [activeTab, setActiveTab] = useState<AgendaTab>("geral");
  const [grades, setGrades] = useState<GradeBloco[]>([]);
  const [agendamentos, setAgendamentos] = useState<Agendamento[]>([]);
  const [pacientes, setPacientes] = useState<
    Array<{
      id: string;
      nome: string;
      /** convênio principal (campo legado) */
      convenioId?: string | null;
      /** Convênios do paciente. O formulário só oferece estes + Particular,
       *  para a recepção não poder marcar num convênio que o paciente não tem. */
      convenios?: Array<{ id: string; nome: string }>;
    }>
  >([]);
  const [convenios, setConvenios] = useState<Array<{ id: string; nome: string }>>([]);
  const [profissionais, setProfissionais] = useState<
    Array<{ id: string; nome: string; especialidade: string }>
  >([]);
  const [salas, setSalas] = useState<
    // Módulo 26: o formulário filtra as salas pela filial escolhida, então
    // precisa saber a qual unidade cada sala pertence.
    Array<{ id: string; nome: string; cor?: string; filialId?: string | null }>
  >([]);
  const [procedimentos, setProcedimentos] = useState<
    Array<{ id: string; nome: string; codigo?: string }>
  >([]);
  const [selectedProfissional, setSelectedProfissional] =
    useState<string>("all");
  const [isLoading, setIsLoading] = useState(true);

  // Dialogs
  const [showNovoAgendamento, setShowNovoAgendamento] = useState(false);
  const [showEditarAgendamento, setShowEditarAgendamento] = useState(false);
  // Escopo da edição quando o agendamento faz parte de uma recorrência
  const [escopoEdicao, setEscopoEdicao] = useState<EscopoSerie>("single");
  const [selectedAgendamento, setSelectedAgendamento] =
    useState<Agendamento | null>(null);
  const [showDetalhes, setShowDetalhes] = useState(false);

  // Form defaults para novo/editar agendamento
  const [novoAgendamentoDefaults, setNovoAgendamentoDefaults] = useState<any>(
    {}
  );
  const [editarAgendamentoDefaults, setEditarAgendamentoDefaults] = useState<any>(
    {}
  );

  const breadcrumbs = [
    { label: "Dashboard", href: "/dashboard" },
    { label: "Agenda" },
  ];

  // Ao mudar filial, resetar filtro de profissional
  const handleFilialChange = (filialId: string) => {
    setSelectedFilialId(filialId === "_todas" ? null : filialId);
    setSelectedProfissional("all");
  };

  const filialSelecionada = filiais.find(f => f.id === selectedFilialId) ?? null;

  // Carregar dados iniciais (só quando usuário estiver autenticado)
  useEffect(() => {
    if (user && isAdmin !== undefined) {
      loadData();
    }
  }, [user, isAdmin, selectedDate, viewMode, selectedProfissional, selectedFilialId]);

  const loadData = async () => {
    setIsLoading(true);
    try {
      await Promise.all([
        loadAgendamentos(),
        loadGrades(),
        loadPacientes(),
        loadProfissionais(),
        loadSalas(),
        loadProcedimentos(),
        loadConvenios(),
      ]);
    } catch (error) {
      console.error("Erro ao carregar dados:", error);
      toast({
        title: "Erro",
        description: "Erro ao carregar dados da agenda",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const loadAgendamentos = async () => {
    try {
      // Verificar autenticação
      if (!user) {
        throw new Error("Usuário não autenticado");
      }

      // Definir range de datas baseado no modo de visualização
      let data_inicio: Date;
      let data_fim: Date;

      if (viewMode === "day") {
        data_inicio = startOfDay(selectedDate);
        data_fim = endOfDay(selectedDate);
      } else if (viewMode === "week") {
        data_inicio = startOfWeek(selectedDate, { locale: ptBR });
        data_fim = endOfWeek(selectedDate, { locale: ptBR });
      } else {
        // Mês — inclui os dias de semanas adjacentes que aparecem na grade
        data_inicio = startOfWeek(startOfMonth(selectedDate), { locale: ptBR });
        data_fim = endOfWeek(endOfMonth(selectedDate), { locale: ptBR });
      }

      const params = new URLSearchParams({
        data_inicio: data_inicio.toISOString(),
        data_fim: data_fim.toISOString(),
      });

      if (selectedProfissional !== "all") {
        params.append("profissionalId", selectedProfissional);
      }

      if (selectedFilialId) {
        params.append("filialId", selectedFilialId);
      }

      // Preparar headers com dados do usuário (mesmo padrão da página de pacientes)
      const userDataEncoded = btoa(JSON.stringify(user));

      const response = await fetch(`/api/agendamentos?${params}`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
      });

      if (!response.ok) throw new Error("Erro ao buscar agendamentos");

      const data = await response.json();
      setAgendamentos(data);
    } catch (error) {
      console.error("Erro ao carregar agendamentos:", error);
      throw error;
    }
  };

  // Grades de atendimento (aba "Grade de Horários") — respeita os mesmos
  // filtros de filial/profissional aplicados à agenda
  const loadGrades = async () => {
    if (!user) return;
    try {
      const gradesParams = new URLSearchParams();
      if (selectedProfissional !== "all")
        gradesParams.set("profissionalId", selectedProfissional);
      if (selectedFilialId) gradesParams.set("filialId", selectedFilialId);

      const response = await fetch(`/api/grades?${gradesParams}`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": btoa(JSON.stringify(user)),
          "X-Auth-Token": user.token,
        },
      });

      const result = await response.json();
      setGrades(result.success ? result.data : []);
    } catch {
      // Grade ausente não deve bloquear a agenda
      setGrades([]);
    }
  };

  const loadPacientes = async () => {
    try {
      // Verificar autenticação
      if (!user) {
        throw new Error("Usuário não autenticado");
      }

      // Preparar headers com dados do usuário
      const userDataEncoded = btoa(JSON.stringify(user));

      const response = await fetch("/api/pacientes", {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
      });

      if (!response.ok) throw new Error("Erro ao buscar pacientes");

      const result = await response.json();
      const data = result.success ? result.data : result;

      setPacientes(
        data.map((p: any) => {
          // A lista vem de PacienteConvenio (N:M). Quatro pacientes só têm o
          // campo legado `convenioId` preenchido — sem este fallback, eles
          // passariam a só poder ser agendados como Particular.
          const daTabela = Array.isArray(p.convenios)
            ? p.convenios
                .map((c: any) => ({
                  id: c.convenioId ?? c.convenio?.id,
                  nome:
                    c.convenio?.nome_fantasia ||
                    c.convenio?.razao_social ||
                    "Convênio",
                }))
                .filter((c: any) => !!c.id)
            : [];

          const legado =
            p.convenioId && !daTabela.some((c: { id: string }) => c.id === p.convenioId)
              ? [
                  {
                    id: p.convenioId,
                    nome:
                      p.convenio?.nome_fantasia ||
                      p.convenio?.razao_social ||
                      "Convênio",
                  },
                ]
              : [];

          return {
            id: p.id,
            nome: p.name || p.nome,
            convenioId: p.convenioId ?? null,
            convenios: [...daTabela, ...legado],
          };
        })
      );
    } catch (error) {
      console.error("Erro ao carregar pacientes:", error);
      throw error;
    }
  };

  const loadProfissionais = async () => {
    try {
      // Verificar autenticação
      if (!user) {
        throw new Error("Usuário não autenticado");
      }

      // Preparar headers com dados do usuário
      const userDataEncoded = btoa(JSON.stringify(user));

      // Só quem tem agenda própria: a recepção acessa a agenda pelo RBAC,
      // mas não é atendente e não deve aparecer como opção de marcação.
      // `paraMarcacao`: sem "Agenda: ver de todos", o servidor devolve só o
      // próprio profissional (grade, filtro e formulário ficam só com ele).
      const terapeutasParams = new URLSearchParams({ atende: "true", paraMarcacao: "true" });
      if (selectedFilialId) terapeutasParams.set("filialId", selectedFilialId);

      const response = await fetch(`/api/terapeutas?${terapeutasParams}`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
      });

      if (!response.ok) throw new Error("Erro ao buscar profissionais");

      const result = await response.json();
      const data = result.success ? result.data : result;

      setProfissionais(
        data.map((p: any) => ({
          id: p.id,
          nome: p.name || p.nome,
          especialidade: p.specialty || p.especialidade,
        }))
      );
    } catch (error) {
      console.error("Erro ao carregar profissionais:", error);
      throw error;
    }
  };

  const loadSalas = async () => {
    try {
      // Verificar autenticação
      if (!user) {
        throw new Error("Usuário não autenticado");
      }

      // Preparar headers com dados do usuário
      const userDataEncoded = btoa(JSON.stringify(user));

      const salasParams = new URLSearchParams();
      if (selectedFilialId) salasParams.set("filialId", selectedFilialId);

      const response = await fetch(`/api/salas?${salasParams}`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
      });

      if (!response.ok) throw new Error("Erro ao buscar salas");

      const result = await response.json();
      const data = result.success ? result.data : result;

      // Filtrar apenas salas ativas
      const salasAtivas = data.filter((s: any) => s.ativo !== false);

      setSalas(
        salasAtivas.map((s: any) => ({
          id: s.id,
          nome: s.nome,
          cor: s.cor,
          filialId: s.filialId ?? s.filial?.id ?? null,
        }))
      );
    } catch (error) {
      console.error("Erro ao carregar salas:", error);
      // Não propagar erro para não bloquear o carregamento da agenda
      setSalas([]);
    }
  };

  const loadProcedimentos = async () => {
    try {
      // Verificar autenticação
      if (!user) {
        throw new Error("Usuário não autenticado");
      }

      // Preparar headers com dados do usuário
      const userDataEncoded = btoa(JSON.stringify(user));

      const response = await fetch("/api/procedimentos", {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
      });

      if (!response.ok) {
        console.warn("API de procedimentos retornou erro, usando lista vazia");
        setProcedimentos([]);
        return;
      }

      const result = await response.json();
      const data = result.success ? result.data : result;

      if (Array.isArray(data)) {
        setProcedimentos(
          data.map((p: any) => ({
            id: p.id,
            nome: p.nome,
            codigo: p.codigo,
          }))
        );
      } else {
        setProcedimentos([]);
      }
    } catch (error) {
      console.warn("Erro ao carregar procedimentos, usando lista vazia:", error);
      // Não propagar erro para não bloquear o carregamento da agenda
      setProcedimentos([]);
    }
  };

  const loadConvenios = async () => {
    if (!user) return;
    try {
      const res = await fetch("/api/convenios", {
        headers: { "X-User-Data": btoa(JSON.stringify(user)), "X-Auth-Token": user.token },
      });
      const result = await res.json();
      const data = Array.isArray(result) ? result : (result.data ?? []);
      setConvenios(data.map((c: any) => ({
        id: c.id,
        nome: c.nome_fantasia || c.razao_social,
      })));
    } catch {
      setConvenios([]);
    }
  };

  const fetchTabelaConvenio = async (convenioId: string) => {
    if (!user) return [];
    try {
      const res = await fetch(`/api/convenios/${convenioId}/tabela`, {
        headers: { "X-User-Data": btoa(JSON.stringify(user)), "X-Auth-Token": user.token },
      });
      const result = await res.json();
      if (!result.success) return [];
      return result.data.map((t: any) => ({
        id: t.id,
        nome_procedimento: t.nome_procedimento,
        codigo_procedimento: t.codigo_procedimento,
        valor_convenio: Number(t.valor_convenio),
        procedimentoId: t.procedimentoId ?? null,
      }));
    } catch {
      return [];
    }
  };

  // Tabela de Valores do paciente: valor do atendimento particular
  const fetchTabelaPaciente = async (pacienteId: string): Promise<ValorPaciente[]> => {
    if (!user) return [];
    const res = await fetch(`/api/pacientes/${pacienteId}/tabela-valores`, {
      headers: { "X-User-Data": btoa(JSON.stringify(user)), "X-Auth-Token": user.token },
    });
    const result = (await res.json()) as { success?: boolean; data?: { procedimentoId: string; valor: string | number }[] };
    if (!result.success || !result.data) throw new Error("Tabela de valores indisponível");
    return result.data.map((t) => ({ procedimentoId: t.procedimentoId, valor: Number(t.valor) }));
  };

  const handleNovoAgendamento = async (data: any) => {
    try {
      // Verificar autenticação
      if (!user) {
        throw new Error("Usuário não autenticado");
      }

      const userDataEncoded = btoa(JSON.stringify(user));

      // Verificar se é agendamento em massa (múltiplas datas)
      const temDatasAdicionais = data.datasAdicionais && data.datasAdicionais.length > 0;

      if (temDatasAdicionais) {
        // Agendamento em massa — cada ocorrência vai como instante completo,
        // montado aqui no navegador (fuso do usuário), igual ao agendamento
        // avulso. O servidor não recombina data + horário: em produção ele roda
        // em UTC e isso deslocava a recorrência em -3h.
        const [hInicio, mInicio] = data.horario.split(":").map(Number);
        const todasDatas = [data.data, ...data.datasAdicionais].map((d: Date) => {
          const inicio = new Date(d);
          inicio.setHours(hInicio, mInicio, 0, 0);
          return inicio.toISOString();
        });

        const response = await fetch("/api/agendamentos/batch", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-User-Data": userDataEncoded,
            "X-Auth-Token": user.token,
          },
          body: JSON.stringify({
            pacienteId: data.pacienteId,
            profissionalId: data.profissionalId,
            datas: todasDatas,
            horario: data.horario,
            horario_fim: data.horario_fim,
            salaId: data.sala,
            filialId: data.filialId,
            procedimento: data.procedimento,
            status: data.status,
            observacoes: data.observacoes,
            particular: data.particular === true,
          }),
        });

        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.error || "Erro ao criar agendamentos");
        }

        const result = (await response.json()) as {
          resumo: { sucessos: number; falhas: number };
          resultados: ResultadoLote[];
        };

        if (result.resumo.falhas > 0) {
          // O motivo por data vem na resposta; mostrar num diálogo em vez de
          // console.warn, que era onde essa informação morria
          setResultadoLote(result.resultados);
        } else {
          toast({
            title: "Agendamento em Massa Concluído",
            description: `${result.resumo.sucessos} agendamento(s) criado(s)`,
          });
        }
      } else {
        // Agendamento único (comportamento original)
        const [hourInicio, minuteInicio] = data.horario.split(":").map(Number);
        const [hourFim, minuteFim] = data.horario_fim.split(":").map(Number);

        const dataHora = new Date(data.data);
        dataHora.setHours(hourInicio, minuteInicio, 0, 0);

        const dataHoraFim = new Date(data.data);
        dataHoraFim.setHours(hourFim, minuteFim, 0, 0);

        const response = await fetch("/api/agendamentos", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-User-Data": userDataEncoded,
            "X-Auth-Token": user.token,
          },
          body: JSON.stringify({
            pacienteId: data.pacienteId,
            profissionalId: data.profissionalId,
            data_hora: dataHora.toISOString(),
            horario_fim: dataHoraFim.toISOString(),
            sala: data.sala,
            filialId: data.filialId,
            procedimento: data.procedimento,
            status: data.status,
            observacoes: data.observacoes,
            particular: data.particular === true,
          }),
        });

        if (!response.ok) {
          const error = await response.json();
          throw new Error(error.error || "Erro ao criar agendamento");
        }

        toast({
          title: "Sucesso",
          description: "Agendamento criado com sucesso",
        });
      }

      setShowNovoAgendamento(false);
      loadAgendamentos();
    } catch (error: any) {
      toast({
        title: "Erro",
        description: error.message,
        variant: "destructive",
      });
      throw error;
    }
  };

  const handleConfirmarAgendamento = async (id: string) => {
    try {
      // Verificar autenticação
      if (!user) {
        throw new Error("Usuário não autenticado");
      }

      // Preparar headers com dados do usuário
      const userDataEncoded = btoa(JSON.stringify(user));

      const response = await fetch(`/api/agendamentos/${id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
        body: JSON.stringify({ status: StatusAgendamento.CONFIRMADO }),
      });

      if (!response.ok) throw new Error("Erro ao confirmar agendamento");

      toast({
        title: "Sucesso",
        description: "Agendamento confirmado",
      });

      loadAgendamentos();
    } catch (error) {
      toast({
        title: "Erro",
        description: "Erro ao confirmar agendamento",
        variant: "destructive",
      });
      throw error;
    }
  };

  const handleCancelarAgendamento = async (
    id: string,
    escopo: EscopoSerie = "single"
  ) => {
    try {
      // Verificar autenticação
      if (!user) {
        throw new Error("Usuário não autenticado");
      }

      // Preparar headers com dados do usuário
      const userDataEncoded = btoa(JSON.stringify(user));

      const response = await fetch(`/api/agendamentos/${id}?mode=${escopo}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
        body: JSON.stringify({ status: StatusAgendamento.CANCELADO }),
      });

      if (!response.ok) throw new Error("Erro ao cancelar agendamento");

      const resultado = await response.json();
      const total = 1 + (resultado.propagados ?? 0);

      toast({
        title: "Sucesso",
        description: descreverResultadoSerie(
          total,
          resultado.preservados ?? 0,
          "cancelado"
        ),
      });

      loadAgendamentos();
    } catch (error) {
      toast({
        title: "Erro",
        description: "Erro ao cancelar agendamento",
        variant: "destructive",
      });
      throw error;
    }
  };

  const handleDeletarAgendamento = async (
    id: string,
    mode: EscopoSerie = "single"
  ) => {
    try {
      // Verificar autenticação
      if (!user) {
        throw new Error("Usuário não autenticado");
      }

      // Preparar headers com dados do usuário
      const userDataEncoded = btoa(JSON.stringify(user));

      const response = await fetch(`/api/agendamentos/${id}?mode=${mode}`, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
      });

      if (!response.ok) throw new Error("Erro ao deletar agendamento");

      const result = await response.json();

      toast({
        title: "Sucesso",
        description: descreverResultadoSerie(
          result.count ?? 1,
          result.preservados ?? 0,
          "excluído"
        ),
      });

      loadAgendamentos();
    } catch (error) {
      toast({
        title: "Erro",
        description: "Erro ao deletar agendamento",
        variant: "destructive",
      });
      throw error;
    }
  };

  /**
   * "Iniciar Atendimento": marca o agendamento como em atendimento (mesma
   * transição do check-in, com o horário real de início) e leva o terapeuta
   * para Iniciar Sessão com o paciente já selecionado. Plano ou avaliação é
   * escolha dele — o procedimento ("Terapia ABA") não diz qual.
   */
  const handleIniciarAtendimento = async (id: string) => {
    const agendamento = selectedAgendamento?.id === id ? selectedAgendamento : null;
    if (!agendamento || !user) return;

    if (agendamento.status === StatusAgendamento.CONFIRMADO) {
      // Sem check-in o atendimento não começa (o servidor também recusa)
      if (!agendamento.hora_chegada) {
        toast({
          title: "Aguardando check-in",
          description: "A recepção precisa registrar o check-in do paciente antes de iniciar o atendimento.",
          variant: "destructive",
        });
        return;
      }
      try {
        const res = await fetch(`/api/agendamentos/${id}/check-in`, {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "X-User-Data": btoa(JSON.stringify(user)),
            "X-Auth-Token": user.token,
          },
          body: JSON.stringify({ action: "iniciar" }),
        });
        if (!res.ok) {
          const result = await res.json().catch(() => ({}));
          toast({
            title: "Não foi possível iniciar o atendimento",
            description: result.error || "Tente novamente.",
            variant: "destructive",
          });
          return;
        }
      } catch {
        toast({
          title: "Não foi possível iniciar o atendimento",
          description: "Verifique a conexão e tente novamente.",
          variant: "destructive",
        });
        return;
      }
    }

    const params = new URLSearchParams({ pacienteId: agendamento.pacienteId, agendamentoId: id });
    router.push(`/iniciar-sessao?${params.toString()}`);
  };

  const handleNovoAgendamentoClick = (
    profissionalId: string,
    horario: string
  ) => {
    const [hour, minute] = horario.split(":").map(Number);
    const data = new Date(selectedDate);
    data.setHours(hour, minute, 0, 0);

    setNovoAgendamentoDefaults({
      profissionalId,
      data,
      horario,
    });
    setShowNovoAgendamento(true);
  };

  const handleNovoAgendamentoSemanalClick = (data: Date, horario: string) => {
    setNovoAgendamentoDefaults({
      profissionalId:
        selectedProfissional !== "all" ? selectedProfissional : undefined,
      data,
      horario,
    });
    setShowNovoAgendamento(true);
  };

  // Clique em um slot livre da grade — já sabe o profissional, o dia e a hora
  const handleSlotLivreGradeClick = (
    profissionalId: string,
    data: Date,
    horario: string
  ) => {
    const [hour, minute] = horario.split(":").map(Number);
    const dataHora = new Date(data);
    dataHora.setHours(hour, minute, 0, 0);

    setNovoAgendamentoDefaults({ profissionalId, data: dataHora, horario });
    setShowNovoAgendamento(true);
  };

  // Clique em um dia na grade mensal — abre o detalhe daquele dia
  const handleDiaGradeClick = (dia: Date) => {
    setSelectedDate(dia);
    setViewMode("day");
  };

  const handleAgendamentoClick = (agendamento: Agendamento) => {
    setSelectedAgendamento(agendamento);
    setShowDetalhes(true);
  };

  const handleEditarAgendamento = (agendamento: Agendamento) => {
    // Extrair horário de início
    const dataHora = new Date(agendamento.data_hora);
    const horarioInicio = `${dataHora.getHours().toString().padStart(2, "0")}:${dataHora.getMinutes().toString().padStart(2, "0")}`;

    // Extrair horário de fim
    const dataFim = new Date(agendamento.horario_fim);
    const horarioFim = `${dataFim.getHours().toString().padStart(2, "0")}:${dataFim.getMinutes().toString().padStart(2, "0")}`;

    setEditarAgendamentoDefaults({
      id: agendamento.id,
      pacienteId: agendamento.pacienteId,
      profissionalId: agendamento.profissionalId,
      data: new Date(agendamento.data_hora),
      horario: horarioInicio,
      horario_fim: horarioFim,
      sala: agendamento.salaId,
      // Agendamento anterior ao Módulo 26 não tem filial gravada. Derivar da
      // sala evita obrigar quem só quer mudar o horário a reescolher a unidade.
      // A Fase 2 (backfill) torna este fallback desnecessário.
      filialId:
        agendamento.filialId ??
        salas.find((sl) => sl.id === agendamento.salaId)?.filialId ??
        "",
      procedimento: agendamento.procedimentoId || undefined,
      status: agendamento.status,
      observacoes: agendamento.observacoes || "",
      // Particular gravado: a edição abre em Particular, com o valor da tabela
      particular: agendamento.valor_particular != null,
    });
    setSelectedAgendamento(agendamento);
    setEscopoEdicao("single");
    setShowEditarAgendamento(true);
  };

  const handleUpdateAgendamento = async (data: any) => {
    try {
      // Verificar autenticação
      if (!user) {
        throw new Error("Usuário não autenticado");
      }

      const userDataEncoded = btoa(JSON.stringify(user));

      // Criar DateTime para início e fim
      const [hourInicio, minuteInicio] = data.horario.split(":").map(Number);
      const [hourFim, minuteFim] = data.horario_fim.split(":").map(Number);

      const dataHora = new Date(data.data);
      dataHora.setHours(hourInicio, minuteInicio, 0, 0);

      const dataHoraFim = new Date(data.data);
      dataHoraFim.setHours(hourFim, minuteFim, 0, 0);

      const response = await fetch(`/api/agendamentos/${data.id}?mode=${escopoEdicao}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
        body: JSON.stringify({
          pacienteId: data.pacienteId,
          profissionalId: data.profissionalId,
          data_hora: dataHora.toISOString(),
          horario_fim: dataHoraFim.toISOString(),
          sala: data.sala,
          filialId: data.filialId,
          procedimento: data.procedimento,
          status: data.status,
          observacoes: data.observacoes,
          particular: data.particular === true,
        }),
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || "Erro ao atualizar agendamento");
      }

      const resultado = await response.json();
      const total = 1 + (resultado.propagados ?? 0);

      // Recorrência ligada durante a edição de um agendamento avulso: as datas
      // novas são criadas aqui e amarradas à mesma série do original
      const novasDatas: Date[] = data.datasAdicionais ?? [];
      let criadas = 0;
      let falhas = 0;

      if (novasDatas.length > 0) {
        const datasISO = novasDatas.map((d: Date) => {
          const inicio = new Date(d);
          inicio.setHours(hourInicio, minuteInicio, 0, 0);
          return inicio.toISOString();
        });

        const respRecorrencia = await fetch("/api/agendamentos/batch", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-User-Data": userDataEncoded,
            "X-Auth-Token": user.token,
          },
          body: JSON.stringify({
            pacienteId: data.pacienteId,
            profissionalId: data.profissionalId,
            datas: datasISO,
            horario: data.horario,
            horario_fim: data.horario_fim,
            salaId: data.sala,
            filialId: data.filialId,
            procedimento: data.procedimento,
            status: data.status,
            observacoes: data.observacoes,
            particular: data.particular === true,
            agendamentoOrigemId: data.id,
          }),
        });

        if (!respRecorrencia.ok) {
          const erro = await respRecorrencia.json();
          throw new Error(erro.error || "Erro ao criar as ocorrências da recorrência");
        }

        const resumo = (await respRecorrencia.json()) as {
          resumo?: { sucessos: number; falhas: number };
          resultados?: ResultadoLote[];
        };
        criadas = resumo.resumo?.sucessos ?? 0;
        falhas = resumo.resumo?.falhas ?? 0;
        if (falhas > 0 && resumo.resultados) setResultadoLote(resumo.resultados);
      }

      toast({
        title: "Sucesso",
        description:
          novasDatas.length > 0
            ? `${descreverResultadoSerie(total, resultado.preservados ?? 0, "atualizado")} ${criadas} ocorrência${
                criadas === 1 ? "" : "s"
              } criada${criadas === 1 ? "" : "s"}${
                falhas > 0 ? ` e ${falhas} com conflito de horário` : ""
              }.`
            : descreverResultadoSerie(total, resultado.preservados ?? 0, "atualizado"),
        variant: falhas > 0 ? "destructive" : "default",
      });

      setShowEditarAgendamento(false);
      loadAgendamentos();
    } catch (error: any) {
      toast({
        title: "Erro",
        description: error.message,
        variant: "destructive",
      });
      throw error;
    }
  };

  const navigateDate = (direction: "prev" | "next") => {
    if (viewMode === "day") {
      setSelectedDate(
        direction === "next"
          ? addDays(selectedDate, 1)
          : subDays(selectedDate, 1)
      );
    } else if (viewMode === "week") {
      setSelectedDate(
        direction === "next"
          ? addDays(selectedDate, 7)
          : subDays(selectedDate, 7)
      );
    } else {
      setSelectedDate(
        direction === "next"
          ? addMonths(selectedDate, 1)
          : subMonths(selectedDate, 1)
      );
    }
  };

  const goToToday = () => {
    setSelectedDate(new Date());
  };

  // Estatísticas
  const agendamentosHoje = agendamentos.filter(
    (a) =>
      format(new Date(a.data_hora), "yyyy-MM-dd") ===
      format(new Date(), "yyyy-MM-dd")
  );

  const profissionaisFiltrados =
    selectedProfissional === "all"
      ? profissionais
      : profissionais.filter((p) => p.id === selectedProfissional);

  if (isLoading) {
    return (
      <MainLayout breadcrumbs={breadcrumbs}>
        <div className="flex items-center justify-center h-96">
          <div className="text-center">
            <div className="text-lg">Carregando agenda...</div>
          </div>
        </div>
      </MainLayout>
    );
  }

  return (
    <MainLayout breadcrumbs={breadcrumbs}>
      <div className="space-y-6">
        {/* Header */}
        <PageHeader
          titulo="Agenda"
          subtitulo={filialSelecionada ? `Filial: ${filialSelecionada.nome}` : "Todos os agendamentos da clínica"}
          acoes={
            <ActionButton size="lg" onClick={() => setShowNovoAgendamento(true)}>
              <Plus />
              Novo Agendamento
            </ActionButton>
          }
        />

        {/* Estatísticas */}
        <div className="anim-escalonada grid gap-4 sm:grid-cols-2 xl:grid-cols-[1.25fr_1fr_1fr_1fr]">
          <StatCard tom="blue" size="hero" icone={<Calendar />} rotulo="Hoje" valor={agendamentosHoje.length} />

          <StatCard
            tom="mint"
            icone={<Clock />}
            rotulo="Confirmados"
            valor={<span className="text-success-ink">{ agendamentos.filter( (a) => a.status === StatusAgendamento.CONFIRMADO ).length }</span>}
          />

          <StatCard
            tom="lavender"
            icone={<CheckCircle2 />}
            rotulo="Finalizados"
            valor={ agendamentos.filter( (a) => a.status === StatusAgendamento.ATENDIDO ).length }
          />

          <StatCard
            tom="peach"
            icone={<XCircle />}
            rotulo="Cancelados"
            valor={<span className="text-danger-ink">{ agendamentos.filter( (a) => a.status === StatusAgendamento.CANCELADO ).length }</span>}
          />
        </div>

        {/* Um painel só, como no v2: data, abas, filtros e conteúdo moram
            juntos. Antes eram três blocos soltos — abas flutuando fora,
            um cartão só para a data e outro para a grade. */}
        <Panel>
          <div className="space-y-5">
            {/* Linha 1 — navegação de data */}
            <div className="flex flex-wrap items-center gap-3">
              <IconButton
                aria-label="Período anterior"
                onClick={() => navigateDate("prev")}
              >
                <ChevronLeft />
              </IconButton>
              <h2 className="text-[1.25rem] leading-tight font-semibold text-ink capitalize">
                {format(
                  selectedDate,
                  viewMode === "day"
                    ? "EEEE, d 'de' MMMM 'de' yyyy"
                    : viewMode === "week"
                      ? "'Semana de' d 'de' MMMM"
                      : "MMMM 'de' yyyy",
                  { locale: ptBR }
                )}
              </h2>
              <IconButton
                aria-label="Próximo período"
                onClick={() => navigateDate("next")}
              >
                <ChevronRight />
              </IconButton>
              <ActionButton variant="secondary" size="sm" onClick={goToToday}>
                Hoje
              </ActionButton>
            </div>

            {/* Linha 2 — abas à esquerda, filtros e período à direita */}
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <Segmented
                valor={activeTab}
                onChange={(v) => setActiveTab(v)}
                opcoes={[
                  { valor: "geral", rotulo: "Agenda Geral", icone: <CalendarDays /> },
                  { valor: "grade", rotulo: "Grade de Horários", icone: <LayoutGrid /> },
                ]}
              />
              <div className="flex flex-wrap items-center gap-2">
                  {/* Filtro de filial — visível apenas para admin */}
                  {isAdmin && filiais.length > 0 && (
                    <Select
                      value={selectedFilialId ?? "_todas"}
                      onValueChange={handleFilialChange}
                    >
                      <SelectTrigger className="h-9 w-[12rem] rounded-full border-hairline bg-surface-muted text-[0.8rem]">
                        <SelectValue placeholder="Filial">
                          {filialSelecionada ? (
                            <span className="flex items-center gap-2">
                              <span
                                className="inline-block w-2 h-2 rounded-full shrink-0"
                                style={{ backgroundColor: filialSelecionada.cor ?? "#6b7280" }}
                              />
                              {filialSelecionada.nome}
                            </span>
                          ) : (
                            <span className="flex items-center gap-2">
                              <Landmark className="h-4 w-4 text-muted-foreground" />
                              Todas as filiais
                            </span>
                          )}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="_todas">
                          <span className="flex items-center gap-2">
                            <Landmark className="h-4 w-4 text-muted-foreground" />
                            Todas as filiais
                          </span>
                        </SelectItem>
                        {filiais.map((f) => (
                          <SelectItem key={f.id} value={f.id}>
                            <span className="flex items-center gap-2">
                              <span
                                className="inline-block w-2 h-2 rounded-full"
                                style={{ backgroundColor: f.cor ?? "#6b7280" }}
                              />
                              {f.nome}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}

                  <Select
                    value={selectedProfissional}
                    onValueChange={setSelectedProfissional}
                  >
                    <SelectTrigger className="h-9 w-[13rem] rounded-full border-hairline bg-surface-muted text-[0.8rem]">
                      <SelectValue placeholder="Profissional" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">
                        <div className="flex items-center gap-2">
                          <Users className="h-4 w-4" />
                          Todos os profissionais
                        </div>
                      </SelectItem>
                      {profissionais.map((prof) => (
                        <SelectItem key={prof.id} value={prof.id}>
                          {prof.nome}
                        </SelectItem>
                      ))}
                      {profissionais.length === 0 && (
                        <div className="px-2 py-3 text-xs text-muted-foreground max-w-[220px]">
                          Nenhum profissional classificado como clínico. Defina o
                          tipo de vínculo na ficha em Profissionais.
                        </div>
                      )}
                    </SelectContent>
                  </Select>

                <Segmented
                  valor={viewMode}
                  onChange={(v) => setViewMode(v)}
                  opcoes={[
                    { valor: "day", rotulo: "Dia" },
                    { valor: "week", rotulo: "Semana" },
                    { valor: "month", rotulo: "Mês" },
                  ]}
                />
              </div>
            </div>

            {/* Conteúdo: caixa interna de raio 20px com borda hairline, como
                no v2 — a moldura externa já é o painel. */}
            {activeTab === "geral" && (
              <div className="scrollbar-none overflow-x-auto rounded-[1.25rem] border border-hairline bg-surface">
                {viewMode === "day" ? (
                  isAdmin && selectedProfissional === "all" ? (
                    <AgendaDiariaResumo
                      agendamentos={agendamentos}
                      selectedDate={selectedDate}
                      onNovoAgendamento={handleNovoAgendamentoSemanalClick}
                      onAgendamentoClick={handleAgendamentoClick}
                    />
                  ) : (
                    <AgendaDiaria
                      agendamentos={agendamentos}
                      profissionais={profissionaisFiltrados}
                      selectedDate={selectedDate}
                      onNovoAgendamento={handleNovoAgendamentoClick}
                      onAgendamentoClick={handleAgendamentoClick}
                    />
                  )
                ) : viewMode === "week" ? (
                  isAdmin && selectedProfissional === "all" ? (
                    <AgendaSemanalResumo
                      agendamentos={agendamentos}
                      selectedDate={selectedDate}
                      onNovoAgendamento={handleNovoAgendamentoSemanalClick}
                      onAgendamentoClick={handleAgendamentoClick}
                    />
                  ) : (
                    <AgendaSemanal
                      agendamentos={agendamentos}
                      profissionalId={
                        selectedProfissional !== "all"
                          ? selectedProfissional
                          : undefined
                      }
                      selectedDate={selectedDate}
                      onNovoAgendamento={handleNovoAgendamentoSemanalClick}
                      onAgendamentoClick={handleAgendamentoClick}
                    />
                  )
                ) : (
                  <AgendaMensal
                    agendamentos={agendamentos}
                    profissionalId={
                      selectedProfissional !== "all"
                        ? selectedProfissional
                        : undefined
                    }
                    agregado={isAdmin && selectedProfissional === "all"}
                    selectedDate={selectedDate}
                    onNovoAgendamento={handleNovoAgendamentoSemanalClick}
                    onAgendamentoClick={handleAgendamentoClick}
                  />
                )}
              </div>
            )}

            {/* Grade de Horários — disponibilidade por profissional */}
            {activeTab === "grade" && (
              <div>
                <GradeHorarios
                  profissionais={profissionaisFiltrados}
                  grades={grades}
                  agendamentos={agendamentos}
                  selectedDate={selectedDate}
                  viewMode={viewMode}
                  onSlotLivreClick={handleSlotLivreGradeClick}
                  onAgendamentoClick={handleAgendamentoClick}
                  onDiaClick={handleDiaGradeClick}
                />
              </div>
            )}
          </div>
        </Panel>
      </div>

      {/* Dialog: Novo Agendamento */}
      <Dialog open={showNovoAgendamento} onOpenChange={setShowNovoAgendamento}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Novo Agendamento</DialogTitle>
          </DialogHeader>
          <NovoAgendamentoForm
            pacientes={pacientes}
            profissionais={profissionais}
            salas={salas}
            procedimentos={procedimentos}
            convenios={convenios}
            onSubmit={handleNovoAgendamento}
            onCancel={() => setShowNovoAgendamento(false)}
            defaultValues={novoAgendamentoDefaults}
            onFetchGrade={fetchGrade}
            onFetchTabelaConvenio={fetchTabelaConvenio}
            onFetchTabelaPaciente={fetchTabelaPaciente}
            onFetchFiliais={fetchFiliaisDoProfissional}
          />
        </DialogContent>
      </Dialog>

      {/* Dialog: Detalhes do Agendamento */}
      <AgendamentoDetailsDialog
        agendamento={selectedAgendamento}
        open={showDetalhes}
        onOpenChange={setShowDetalhes}
        onConfirmar={handleConfirmarAgendamento}
        onCancelar={handleCancelarAgendamento}
        onIniciarAtendimento={podeIniciarSessao ? handleIniciarAtendimento : undefined}
        onEditar={handleEditarAgendamento}
        onDeletar={handleDeletarAgendamento}
      />

      {/* Dialog: Editar Agendamento */}
      <Dialog open={showEditarAgendamento} onOpenChange={setShowEditarAgendamento}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Editar Agendamento</DialogTitle>
          </DialogHeader>

          {/* Recorrência: escolher o alcance da edição antes de salvar */}
          {selectedAgendamento?.serieId && (
            <div className="rounded-2xl bg-surface-muted p-3 space-y-2">
              <p className="text-sm font-medium">
                Este agendamento faz parte de uma recorrência. Aplicar as alterações a:
              </p>
              <div className="space-y-1.5">
                {opcoesEscopo("editar").map((opcao) => (
                  <label
                    key={opcao.value}
                    className="flex items-start gap-2 text-sm cursor-pointer"
                  >
                    <input
                      type="radio"
                      name="escopo-edicao"
                      className="mt-1"
                      checked={escopoEdicao === opcao.value}
                      onChange={() => setEscopoEdicao(opcao.value)}
                    />
                    <span>
                      <span className="font-medium">{opcao.label}</span>
                      <span className="block text-xs text-muted-foreground">
                        {opcao.description}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                A data de cada ocorrência é preservada — o que se propaga é o horário
                e os demais campos. Atendimentos já realizados, com check-in ou com
                faturamento não são alterados.
              </p>
            </div>
          )}

          <NovoAgendamentoForm
            pacientes={pacientes}
            profissionais={profissionais}
            salas={salas}
            procedimentos={procedimentos}
            convenios={convenios}
            onSubmit={handleUpdateAgendamento}
            onCancel={() => setShowEditarAgendamento(false)}
            defaultValues={editarAgendamentoDefaults}
            onFetchGrade={fetchGrade}
            onFetchTabelaConvenio={fetchTabelaConvenio}
            onFetchTabelaPaciente={fetchTabelaPaciente}
            onFetchFiliais={fetchFiliaisDoProfissional}
          />
        </DialogContent>
      </Dialog>

      <ResultadoLoteDialog
        resultados={resultadoLote}
        open={resultadoLote !== null}
        onOpenChange={(aberto) => {
          if (!aberto) setResultadoLote(null);
        }}
      />
    </MainLayout>
  );
}

export default function AgendaPage() {
  return (
    <ProtectedRoute requiredPermission={{ resource: 'agenda', action: 'VIEW' }}>
      <AgendaPageContent />
    </ProtectedRoute>
  )
}
