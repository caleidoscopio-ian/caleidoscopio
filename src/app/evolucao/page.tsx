/* eslint-disable react-hooks/exhaustive-deps */
"use client";

import { useEffect, useState, useCallback } from "react";
import { useAuth } from "@/hooks/useAuth";
import { MainLayout } from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Loader2,
  AlertCircle,
  CheckCircle2,
  TrendingUp,
  Unlink,
  ChevronUp,
  ChevronDown,
  Settings2,
  History,
  Edit,
  Plus,
  Trash2,
  Save,
  ChevronRight,
  ListChecks,
} from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { FaseBadge, FASE_LABELS } from "@/components/evolucao/fase-badge";
import ProtectedRoute from "@/components/ProtectedRoute";
import { usePermissions } from "@/hooks/usePermissions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  ActionButton,
  Carregando,
  EstadoVazio,
  FasePill,
  PageHeader,
  Panel,
  SearchField,
  StatusPill,
} from "@/components/kit";

// ============ Interfaces ============

interface InstrucaoFaseData {
  id: string;
  fase: string;
  porcentagem_acerto: number;
  qtd_sessoes_consecutivas: number;
  fase_se_atingir: string | null;
  fase_se_nao_atingir: string | null;
}

interface InstrucaoHistorico {
  id: string;
  faseAnterior: string;
  faseNova: string;
  motivo: string;
  alterado_em: string;
  alterado_por: string | null;
}

interface InstrucaoPontuacaoData {
  id: string;
  fase: string;
  ordem: number;
  sigla: string;
  grau: string;
}

interface Instrucao {
  id: string;
  ordem: number;
  texto: string;
  faseAtual: string;
  qtd_tentativas_alvo?: number;
  fases?: InstrucaoFaseData[];
  historico?: InstrucaoHistorico[];
  pontuacoes?: InstrucaoPontuacaoData[];
}

interface Pontuacao {
  id: string;
  ordem: number;
  sigla: string;
  grau: string;
}

interface AtividadeFase {
  id: string;
  fase: string;
  porcentagem_acerto: number;
  qtd_sessoes_consecutivas: number;
  fase_se_atingir: string | null;
  fase_se_nao_atingir: string | null;
}

interface FaseHistorico {
  id: string;
  faseAnterior: string;
  faseNova: string;
  motivo: string;
  alterado_em: string;
  alterado_por: string | null;
}

interface AtividadeClone {
  id: string;
  atividadeOriginalId: string | null;
  ordem: number;
  nome: string;
  protocolo: string | null;
  habilidade: string | null;
  marco_codificacao: string | null;
  tipo_ensino: string | null;
  qtd_alvos_sessao: number | null;
  qtd_tentativas_alvo: number | null;
  como_aplicar: string | null;
  observacao: string | null;
  procedimento_correcao: string | null;
  materiais_utilizados: string | null;
  faseAtual: string;
  instrucoes: Instrucao[];
  pontuacoes: Pontuacao[];
  fases: AtividadeFase[];
  historico: FaseHistorico[];
}

interface PacienteCurriculumData {
  id: string;
  curriculum: { id: string; nome: string };
  atividadesClone: AtividadeClone[];
  /**
   * Atividades que estão no currículo e não neste plano.
   *
   * O plano é um snapshot da atribuição: atividade incluída no currículo depois
   * não entra sozinha, porque o clone é editado por paciente e propagar por
   * cima apagaria o trabalho do terapeuta.
   */
  faltando?: { id: string; nome: string }[];
}

interface Paciente {
  id: string;
  name: string;
}

// ============ Constants ============

const FASES_ORDEM = [
  "LINHA_BASE",
  "INTERVENCAO",
  "MANUTENCAO",
  "GENERALIZACAO",
];
const SIGLAS = ["-", "AFT", "AFP", "AI", "AG", "AVE", "AVG", "+"];
const GRAUS = ["Erro", "Independente", "Alta", "Média", "Baixa"];

const breadcrumbs = [
  { label: "Dashboard", href: "/dashboard" },
  { label: "Evolução" },
];

// ============ Component ============

function EvolucaoPageContent() {
  const { user, isAuthenticated } = useAuth();

  const [pacientes, setPacientes] = useState<Paciente[]>([]);
  const [pacienteSelecionado, setPacienteSelecionado] = useState<string>("");
  const [atribuicoes, setAtribuicoes] = useState<PacienteCurriculumData[]>([]);
  const [curriculumSelecionado, setCurriculumSelecionado] =
    useState<string>("");
  const [loading, setLoading] = useState(false);
  const [loadingPacientes, setLoadingPacientes] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtroFase, setFiltroFase] = useState<string>("TODAS");
  const [busca, setBusca] = useState("");

  // Modal states
  const [detalhesAberto, setDetalhesAberto] = useState(false);
  const [cloneSelecionado, setCloneSelecionado] =
    useState<AtividadeClone | null>(null);
  const [detalhesTab, setDetalhesTab] = useState("detalhes");
  const [criteriosAberto, setCriteriosAberto] = useState(false);
  const [faseCriterio, setFaseCriterio] = useState<string>("");
  const [criterioForm, setCriterioForm] = useState({
    porcentagem_acerto: 80,
    qtd_sessoes_consecutivas: 1,
    fase_se_atingir: "" as string,
    fase_se_nao_atingir: "" as string,
  });
  const [salvandoCriterio, setSalvandoCriterio] = useState(false);
  const [salvandoFase, setSalvandoFase] = useState(false);
  const [instrucaoParaCriterios, setInstrucaoParaCriterios] =
    useState<Instrucao | null>(null);

  // Instruction detail modal states
  const [instrucaoDetalheAberto, setInstrucaoDetalheAberto] = useState(false);
  const [instrucaoSelecionada, setInstrucaoSelecionada] =
    useState<Instrucao | null>(null);
  const [instrucaoDetalheTab, setInstrucaoDetalheTab] = useState("evolucao");
  const [fasePontuacao, setFasePontuacao] = useState<string>("");
  const [salvandoPontuacao, setSalvandoPontuacao] = useState(false);

  // Edit clone states
  const [salvandoClone, setSalvandoClone] = useState(false);
  const [geralForm, setGeralForm] = useState({
    nome: "",
    protocolo: "",
    habilidade: "",
    marco_codificacao: "",
    tipo_ensino: "",
    qtd_alvos_sessao: 1,
    qtd_tentativas_alvo: 1,
    como_aplicar: "",
    observacao: "",
    procedimento_correcao: "",
    materiais_utilizados: "",
  });
  const [instrucoesList, setInstrucoesList] = useState<Instrucao[]>([]);
  const [instrucaoDialogAberto, setInstrucaoDialogAberto] = useState(false);
  const [instrucaoEditIndex, setInstrucaoEditIndex] = useState<number | null>(
    null,
  );
  const [instrucaoForm, setInstrucaoForm] = useState({
    texto: "",
  });
  const [pontuacoesList, setPontuacoesList] = useState<Pontuacao[]>([]);
  const [pontuacaoDialogAberto, setPontuacaoDialogAberto] = useState(false);
  const [pontuacaoEditIndex, setPontuacaoEditIndex] = useState<number | null>(
    null,
  );
  const [pontuacaoForm, setPontuacaoForm] = useState({ sigla: "", grau: "" });

  // ============ Fetch pacientes ============

  const fetchPacientes = useCallback(async () => {
    if (!isAuthenticated || !user) return;

    try {
      setLoadingPacientes(true);
      const userDataEncoded = btoa(JSON.stringify(user));

      const response = await fetch("/api/pacientes", {
        headers: {
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
      });

      const result = await response.json();
      if (result.success) {
        setPacientes(result.data || []);
      }
    } catch (err) {
      console.error("Erro ao buscar pacientes:", err);
    } finally {
      setLoadingPacientes(false);
    }
  }, [isAuthenticated, user]);

  // ============ Fetch evolução ============

  const fetchEvolucao = useCallback(
    async (autoSelectFirst = false) => {
      if (!isAuthenticated || !user || !pacienteSelecionado) return;

      try {
        setLoading(true);
        setError(null);
        const userDataEncoded = btoa(JSON.stringify(user));

        const response = await fetch(
          `/api/evolucao?pacienteId=${pacienteSelecionado}`,
          {
            headers: {
              "X-User-Data": userDataEncoded,
              "X-Auth-Token": user.token,
            },
          },
        );

        const result = await response.json();
        if (result.success) {
          setAtribuicoes(result.data || []);
          if (autoSelectFirst && result.data.length > 0) {
            setCurriculumSelecionado(result.data[0].id);
          }
        } else {
          setError(result.error);
        }
      } catch (err) {
        console.error("Erro ao buscar evolução:", err);
        setError("Erro ao carregar dados de evolução");
      } finally {
        setLoading(false);
      }
    },
    [isAuthenticated, user, pacienteSelecionado],
  );

  // ============ Desassociar plano do paciente ============

  // Quem só pode VER atividade não desassocia; o DELETE exige `edit_activities`
  const { can, loading: permsLoading } = usePermissions();
  const podeDesassociar = permsLoading || can("atividades", "UPDATE");

  const [confirmandoRemocao, setConfirmandoRemocao] = useState(false);
  const [removendo, setRemovendo] = useState(false);

  const desassociarPlano = async () => {
    if (!user || !curriculumSelecionado) return;
    try {
      setRemovendo(true);
      const response = await fetch(
        `/api/curriculum/atribuir?id=${curriculumSelecionado}`,
        {
          method: "DELETE",
          headers: {
            "X-User-Data": btoa(JSON.stringify(user)),
            "X-Auth-Token": user.token,
          },
        },
      );
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Não foi possível remover o plano");
      }
      setConfirmandoRemocao(false);
      setAvisoSincronia(
        "Plano removido deste paciente. O histórico foi preservado e ele pode ser atribuído de novo quando precisar.",
      );
      setCurriculumSelecionado("");
      await fetchEvolucao(true);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Erro ao remover o plano do paciente",
      );
      setConfirmandoRemocao(false);
    } finally {
      setRemovendo(false);
    }
  };

  // ============ Sincronizar plano com o currículo ============

  const [sincronizando, setSincronizando] = useState(false);
  const [avisoSincronia, setAvisoSincronia] = useState<string | null>(null);

  const sincronizarPlano = async () => {
    if (!user || !curriculumSelecionado) return;
    try {
      setSincronizando(true);
      const response = await fetch("/api/evolucao/sincronizar", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": btoa(JSON.stringify(user)),
          "X-Auth-Token": user.token,
        },
        body: JSON.stringify({ pacienteCurriculumId: curriculumSelecionado }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.error || "Não foi possível atualizar o plano");
      }
      setAvisoSincronia(result.mensagem as string);
      await fetchEvolucao();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao atualizar o plano",
      );
    } finally {
      setSincronizando(false);
    }
  };

  // ============ Salvar critérios ============

  const salvarCriterios = async () => {
    if (!user || !cloneSelecionado) return;

    try {
      setSalvandoCriterio(true);
      const userDataEncoded = btoa(JSON.stringify(user));

      const body = instrucaoParaCriterios
        ? {
            instrucaoId: instrucaoParaCriterios.id,
            fase: faseCriterio,
            ...criterioForm,
            fase_se_atingir: criterioForm.fase_se_atingir || null,
            fase_se_nao_atingir: criterioForm.fase_se_nao_atingir || null,
          }
        : {
            atividadeCloneId: cloneSelecionado.id,
            fase: faseCriterio,
            ...criterioForm,
            fase_se_atingir: criterioForm.fase_se_atingir || null,
            fase_se_nao_atingir: criterioForm.fase_se_nao_atingir || null,
          };

      const response = await fetch("/api/evolucao/criterios", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
        body: JSON.stringify(body),
      });

      const result = await response.json();
      if (result.success) {
        await fetchEvolucao();
        setCriteriosAberto(false);
        setInstrucaoParaCriterios(null);
      } else {
        setError(result.error);
      }
    } catch (err) {
      console.error("Erro ao salvar critérios:", err);
      setError("Erro ao salvar critérios");
    } finally {
      setSalvandoCriterio(false);
    }
  };

  // ============ Abrir critérios por instrução ============

  const abrirCriteriosInstrucao = (
    instrucao: Instrucao,
    clone: AtividadeClone,
  ) => {
    setCloneSelecionado(clone);
    setInstrucaoParaCriterios(instrucao);
    setFaseCriterio(instrucao.faseAtual);

    const criterioExistente = instrucao.fases?.find(
      (f) => f.fase === instrucao.faseAtual,
    );
    if (criterioExistente) {
      setCriterioForm({
        porcentagem_acerto: criterioExistente.porcentagem_acerto,
        qtd_sessoes_consecutivas: criterioExistente.qtd_sessoes_consecutivas,
        fase_se_atingir: criterioExistente.fase_se_atingir || "",
        fase_se_nao_atingir: criterioExistente.fase_se_nao_atingir || "",
      });
    } else {
      setCriterioForm({
        porcentagem_acerto: 80,
        qtd_sessoes_consecutivas: 1,
        fase_se_atingir: "",
        fase_se_nao_atingir: "",
      });
    }

    setCriteriosAberto(true);
  };

  // ============ Abrir detalhes da instrução ============

  // Helper: filtra pontuações por fase e ordena com "+" sempre por último
  const filtrarPontuacoesFase = (
    pontuacoes: InstrucaoPontuacaoData[],
    fase: string,
  ) =>
    pontuacoes
      .filter((p) => p.fase === fase)
      .sort((a, b) => {
        if (a.sigla === "+") return 1;
        if (b.sigla === "+") return -1;
        return a.ordem - b.ordem;
      })
      .map((p) => ({ id: p.id, ordem: p.ordem, sigla: p.sigla, grau: p.grau }));

  const abrirDetalhesInstrucao = (
    instrucao: Instrucao,
    clone: AtividadeClone,
  ) => {
    setInstrucaoSelecionada(instrucao);
    setCloneSelecionado(clone);
    setInstrucaoDetalheTab("evolucao");
    setFasePontuacao(instrucao.faseAtual);
    setPontuacoesList(
      filtrarPontuacoesFase(instrucao.pontuacoes || [], instrucao.faseAtual),
    );
    setInstrucaoDetalheAberto(true);
  };

  // Trocar fase no tab de pontuação — recarrega lista da fase selecionada
  const trocarFasePontuacao = (fase: string) => {
    if (!instrucaoSelecionada) return;
    setFasePontuacao(fase);
    setPontuacoesList(
      filtrarPontuacoesFase(instrucaoSelecionada.pontuacoes || [], fase),
    );
  };

  // Salvar pontuações por instrução por fase
  const salvarPontuacoesInstrucao = async () => {
    if (!user || !instrucaoSelecionada || !fasePontuacao) return;

    try {
      setSalvandoPontuacao(true);
      const userDataEncoded = btoa(JSON.stringify(user));

      const response = await fetch("/api/evolucao/pontuacoes", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
        body: JSON.stringify({
          instrucaoId: instrucaoSelecionada.id,
          fase: fasePontuacao,
          pontuacoes: pontuacoesList.map((p) => ({
            sigla: p.sigla,
            grau: p.grau,
          })),
        }),
      });

      const result = await response.json();
      if (result.success) {
        await fetchEvolucao();
      } else {
        setError(result.error);
      }
    } catch (err) {
      console.error("Erro ao salvar pontuações:", err);
      setError("Erro ao salvar pontuações");
    } finally {
      setSalvandoPontuacao(false);
    }
  };

  // ============ Alterar fase de uma instrução manualmente ============

  const alterarFaseInstrucao = async (
    instrucaoId: string,
    novaFase: string,
  ) => {
    if (!user) return;

    try {
      setSalvandoFase(true);
      const userDataEncoded = btoa(JSON.stringify(user));

      const response = await fetch("/api/evolucao/fase", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
        body: JSON.stringify({ instrucaoId, novaFase }),
      });

      const result = await response.json();
      if (result.success) {
        await fetchEvolucao();
        setInstrucaoDetalheAberto(false);
        setInstrucaoSelecionada(null);
      } else {
        setError(result.error);
      }
    } catch (err) {
      console.error("Erro ao alterar fase da instrução:", err);
      setError("Erro ao alterar fase");
    } finally {
      setSalvandoFase(false);
    }
  };

  // ============ Abrir detalhes da atividade (com edição) ============

  const abrirDetalhes = (clone: AtividadeClone) => {
    setCloneSelecionado(clone);
    setDetalhesTab("geral");

    // Preencher formulários de edição
    setGeralForm({
      nome: clone.nome || "",
      protocolo: clone.protocolo || "",
      habilidade: clone.habilidade || "",
      marco_codificacao: clone.marco_codificacao || "",
      tipo_ensino: clone.tipo_ensino || "",
      qtd_alvos_sessao: clone.qtd_alvos_sessao || 1,
      qtd_tentativas_alvo: clone.qtd_tentativas_alvo || 1,
      como_aplicar: clone.como_aplicar || "",
      observacao: clone.observacao || "",
      procedimento_correcao: clone.procedimento_correcao || "",
      materiais_utilizados: clone.materiais_utilizados || "",
    });
    setInstrucoesList(clone.instrucoes.map((i) => ({ ...i })));

    setDetalhesAberto(true);
  };

  // ============ Salvar clone (geral/instruções/pontuações) ============

  const salvarClone = async (tipo: "geral" | "instrucoes" | "pontuacoes") => {
    if (!user || !cloneSelecionado) return;

    try {
      setSalvandoClone(true);
      const userDataEncoded = btoa(JSON.stringify(user));

      const payload: Record<string, unknown> = {
        atividadeCloneId: cloneSelecionado.id,
      };

      if (tipo === "geral") {
        Object.assign(payload, geralForm);
      } else if (tipo === "instrucoes") {
        payload.instrucoes = instrucoesList.map((i) => ({
          id: i.id.startsWith("temp-") ? undefined : i.id,
          texto: i.texto,
        }));
      } else if (tipo === "pontuacoes") {
        payload.pontuacoes = pontuacoesList.map((p) => ({
          sigla: p.sigla,
          grau: p.grau,
        }));
      }

      const response = await fetch("/api/evolucao/clone", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
        body: JSON.stringify(payload),
      });

      const result = await response.json();
      if (result.success) {
        alert("Salvo com sucesso!");
        await fetchEvolucao();
        // Atualizar clone selecionado com dados retornados
        if (result.data) {
          setCloneSelecionado(result.data);
          setInstrucoesList(result.data.instrucoes || []);
          setPontuacoesList(result.data.pontuacoes || []);
        }
      } else {
        alert(result.error || "Erro ao salvar");
      }
    } catch (err) {
      console.error("Erro ao salvar clone:", err);
      alert("Erro ao salvar");
    } finally {
      setSalvandoClone(false);
    }
  };

  // ============ Instrução CRUD helpers ============

  const abrirInstrucaoDialog = (index?: number) => {
    if (index !== undefined) {
      const instr = instrucoesList[index];
      setInstrucaoEditIndex(index);
      setInstrucaoForm({
        texto: instr.texto,
      });
    } else {
      setInstrucaoEditIndex(null);
      setInstrucaoForm({
        texto: "",
      });
    }
    setInstrucaoDialogAberto(true);
  };

  const salvarInstrucaoLocal = () => {
    if (!instrucaoForm.texto.trim()) {
      alert("O texto da instrução é obrigatório");
      return;
    }

    const novaInstrucao: Instrucao = {
      id:
        instrucaoEditIndex !== null
          ? instrucoesList[instrucaoEditIndex].id
          : `temp-${Date.now()}`,
      ordem:
        instrucaoEditIndex !== null
          ? instrucoesList[instrucaoEditIndex].ordem
          : instrucoesList.length + 1,
      faseAtual:
        instrucaoEditIndex !== null
          ? instrucoesList[instrucaoEditIndex].faseAtual
          : "LINHA_BASE",
      texto: instrucaoForm.texto,
    };

    if (instrucaoEditIndex !== null) {
      const novaLista = [...instrucoesList];
      novaLista[instrucaoEditIndex] = novaInstrucao;
      setInstrucoesList(novaLista);
    } else {
      setInstrucoesList([...instrucoesList, novaInstrucao]);
    }
    setInstrucaoDialogAberto(false);
  };

  const removerInstrucao = (index: number) => {
    const novaLista = instrucoesList
      .filter((_, i) => i !== index)
      .map((instr, i) => ({
        ...instr,
        ordem: i + 1,
      }));
    setInstrucoesList(novaLista);
  };

  // ============ Pontuação CRUD helpers ============

  const abrirPontuacaoDialog = (index?: number) => {
    if (index !== undefined) {
      const pont = pontuacoesList[index];
      setPontuacaoEditIndex(index);
      setPontuacaoForm({ sigla: pont.sigla, grau: pont.grau });
    } else {
      setPontuacaoEditIndex(null);
      setPontuacaoForm({ sigla: "", grau: "" });
    }
    setPontuacaoDialogAberto(true);
  };

  const salvarPontuacaoLocal = () => {
    if (!pontuacaoForm.sigla || !pontuacaoForm.grau) {
      alert("Sigla e grau de intrusividade são obrigatórios");
      return;
    }

    const novaPontuacao: Pontuacao = {
      id:
        pontuacaoEditIndex !== null
          ? pontuacoesList[pontuacaoEditIndex].id
          : `temp-${Date.now()}`,
      ordem:
        pontuacaoEditIndex !== null
          ? pontuacoesList[pontuacaoEditIndex].ordem
          : pontuacoesList.length + 1,
      sigla: pontuacaoForm.sigla,
      grau: pontuacaoForm.grau,
    };

    if (pontuacaoEditIndex !== null) {
      const novaLista = [...pontuacoesList];
      novaLista[pontuacaoEditIndex] = novaPontuacao;
      setPontuacoesList(novaLista);
    } else {
      setPontuacoesList([...pontuacoesList, novaPontuacao]);
    }
    setPontuacaoDialogAberto(false);
  };

  const removerPontuacao = (index: number) => {
    const novaLista = pontuacoesList
      .filter((_, i) => i !== index)
      .map((pont, i) => ({
        ...pont,
        ordem: i + 1,
      }));
    setPontuacoesList(novaLista);
  };

  // ============ Effects ============

  useEffect(() => {
    fetchPacientes();
  }, [fetchPacientes]);

  useEffect(() => {
    if (pacienteSelecionado) {
      setCurriculumSelecionado("");
      fetchEvolucao(true);
    }
  }, [pacienteSelecionado]);

  // ============ Derived data ============

  const atribuicaoAtual = atribuicoes.find(
    (a) => a.id === curriculumSelecionado,
  );

  const atividadesFiltradas = (atribuicaoAtual?.atividadesClone || []).filter(
    (clone) => {
      const matchFase =
        filtroFase === "TODAS" || clone.faseAtual === filtroFase;
      const matchBusca =
        !busca || clone.nome.toLowerCase().includes(busca.toLowerCase());
      return matchFase && matchBusca;
    },
  );

  // ============ Render ============

  return (
    <MainLayout breadcrumbs={breadcrumbs}>
      <div className="space-y-6">
        {/* Header */}
        <PageHeader
          icone={<TrendingUp />}
          titulo="Painel de Evolução"
          subtitulo="Acompanhe a evolução das atividades por fase de cada paciente"
        />

        {/* Seleção de Paciente e Curriculum */}
        <Panel>
          <div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Paciente</Label>
                <Select
                  value={pacienteSelecionado}
                  onValueChange={setPacienteSelecionado}
                >
                  <SelectTrigger>
                    <SelectValue
                      placeholder={
                        loadingPacientes
                          ? "Carregando..."
                          : "Selecione um paciente"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {pacientes.map((p) => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label>Plano Terapêutico</Label>
                <div className="flex items-center gap-2">
                  <Select
                    value={curriculumSelecionado}
                    onValueChange={setCurriculumSelecionado}
                    disabled={!pacienteSelecionado || atribuicoes.length === 0}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Selecione um plano" />
                    </SelectTrigger>
                    <SelectContent>
                      {atribuicoes.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.curriculum.nome}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {atribuicaoAtual && podeDesassociar && (
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      title="Remover este plano do paciente"
                      aria-label="Remover este plano do paciente"
                      onClick={() => setConfirmandoRemocao(true)}
                      className="shrink-0 text-destructive hover:text-destructive"
                    >
                      <Unlink className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </Panel>

        {/* Loading */}
        {loading && <Carregando texto="Carregando evolução..." className="py-12" />}

        {/* Error */}
        {error && (
          <div className="flex items-center gap-2 rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">
            <AlertCircle className="size-5 shrink-0" />
            {error}
          </div>
        )}

        {/* Empty state */}
        {!loading && pacienteSelecionado && atribuicoes.length === 0 && (
          <EstadoVazio
            icone={<AlertCircle />}
            titulo="Nenhum plano atribuído"
            texto="Este paciente não possui planos terapêuticos atribuídos com
                atividades clonadas."
          />
        )}

        <AlertDialog
          open={confirmandoRemocao}
          onOpenChange={setConfirmandoRemocao}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Remover &quot;{atribuicaoAtual?.curriculum.nome}&quot; deste
                paciente?
              </AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-2 text-sm">
                  <p>
                    O plano sai da lista deste paciente e deixa de aparecer na
                    evolução e nas sessões.
                  </p>
                  <p>
                    <span className="font-medium">Nada é apagado.</span> As
                    atividades do paciente, as fases em que elas estão, os
                    critérios e todo o histórico ficam guardados — se o plano
                    for atribuído de novo, ele volta do jeito que estava.
                  </p>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={removendo}>
                Cancelar
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  desassociarPlano();
                }}
                disabled={removendo}
                className="gap-2"
              >
                {removendo && <Loader2 className="h-4 w-4 animate-spin" />}
                Remover plano
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {avisoSincronia && (
          <div className="flex items-center gap-2 rounded-2xl border border-success/40 bg-success-soft px-4 py-3 text-sm text-success-ink">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {avisoSincronia}
          </div>
        )}

        {/* Plano desalinhado do currículo: diz o que falta e oferece a ação.
            Aditivo — o botão clona só o que não existe, nunca mexe no resto. */}
        {atribuicaoAtual &&
          !loading &&
          (atribuicaoAtual.faltando?.length ?? 0) > 0 && (
            <div className="rounded-3xl border border-warning/40 bg-warning-soft px-5 py-4">
              <div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="h-5 w-5 text-warning-ink mt-0.5 shrink-0" />
                    <div className="text-sm text-warning-ink">
                      <p className="font-medium">
                        {atribuicaoAtual.faltando!.length === 1
                          ? "O currículo tem 1 atividade que não está neste plano"
                          : `O currículo tem ${atribuicaoAtual.faltando!.length} atividades que não estão neste plano`}
                      </p>
                      <p className="text-xs mt-0.5">
                        {atribuicaoAtual
                          .faltando!.map((a) => a.nome)
                          .join(", ")}{" "}
                        — foram incluídas no currículo depois que este plano foi
                        atribuído.
                      </p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    onClick={sincronizarPlano}
                    disabled={sincronizando}
                    className="gap-2"
                  >
                    {sincronizando && (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    )}
                    {atribuicaoAtual.faltando!.length === 1
                      ? "Adicionar ao plano"
                      : "Adicionar ao plano"}
                  </Button>
                </div>
              </div>
            </div>
          )}

        {/* Atividades do plano — um painel só: filtros em cima, blocos embaixo */}
        {atribuicaoAtual && !loading && (
          <Panel
            icone={<ListChecks />}
            titulo="Atividades do plano"
            subtitulo={`${atividadesFiltradas.length} de ${atribuicaoAtual.atividadesClone.length} atividades`}
          >
            <div className="space-y-5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <Select value={filtroFase} onValueChange={setFiltroFase}>
                  <SelectTrigger
                    aria-label="Filtrar por fase"
                    className="h-9 w-full rounded-full border-hairline bg-surface-muted text-[0.8rem] sm:w-[13rem]"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="TODAS">Todas as fases</SelectItem>
                    {FASES_ORDEM.map((f) => (
                      <SelectItem key={f} value={f}>
                        {FASE_LABELS[f]?.label || f}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <SearchField
                  className="flex-1"
                  placeholder="Buscar atividade..."
                  aria-label="Buscar atividade"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                />
              </div>

              {atividadesFiltradas.length === 0 ? (
                <EstadoVazio
                  icone={<ListChecks />}
                  titulo="Nenhuma atividade encontrada"
                  texto="Ajuste o filtro de fase ou a busca."
                />
              ) : (
                <ul className="space-y-3">
                  {atividadesFiltradas.map((clone) => {
                    // Progresso: % de instruções já em GENERALIZACAO
                    const totalInstrucoes = clone.instrucoes.length;
                    const instrucoesGeneralizacao = clone.instrucoes.filter(
                      (i) => i.faseAtual === "GENERALIZACAO",
                    ).length;
                    const progresso =
                      totalInstrucoes > 0
                        ? Math.round((instrucoesGeneralizacao / totalInstrucoes) * 100)
                        : 0;

                    return (
                      <li key={clone.id} className="space-y-4 rounded-2xl bg-surface-muted p-4 md:p-5">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 space-y-1.5">
                            <h3 className="text-[1.05rem] font-semibold text-ink">{clone.nome}</h3>
                            {(clone.protocolo || clone.habilidade || clone.historico.length > 0) && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {clone.protocolo && <StatusPill tom="neutral">{clone.protocolo}</StatusPill>}
                                {clone.habilidade && <StatusPill tom="info">{clone.habilidade}</StatusPill>}
                                {clone.historico.length > 0 && (
                                  <span className="inline-flex items-center gap-1 text-xs text-ink-3">
                                    <History className="size-3.5" />
                                    {clone.historico.length} mudança(s) de fase
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                          <ActionButton
                            variant="secondary"
                            size="sm"
                            className="shrink-0 self-start"
                            onClick={() => abrirDetalhes(clone)}
                          >
                            <Edit />
                            Ver / Editar
                          </ActionButton>
                        </div>

                        {/* Progresso da atividade */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-ink-3">Progresso da atividade</span>
                            <span className="tabular font-medium text-ink-2">
                              {progresso}% · {instrucoesGeneralizacao}/{totalInstrucoes} em generalização
                            </span>
                          </div>
                          <Progress
                            value={progresso}
                            aria-label={`Progresso de ${clone.nome}: ${progresso}%`}
                            className="h-2 bg-surface-sunken [&>[data-slot=progress-indicator]]:rounded-full [&>[data-slot=progress-indicator]]:bg-brand"
                          />
                        </div>

                        {/* Instruções — caixa branca, separadas por hairline */}
                        {clone.instrucoes.length > 0 && (
                          <ol className="rounded-2xl bg-surface px-4">
                            {clone.instrucoes.map((instrucao, idx) => (
                              <li
                                key={instrucao.id}
                                className="grid grid-cols-[auto_1fr] items-center gap-3 border-b border-hairline py-3 last:border-none sm:grid-cols-[auto_1fr_auto]"
                              >
                                <span className="tabular grid size-7 place-items-center rounded-full bg-surface-muted text-xs font-semibold text-ink-2">
                                  {idx + 1}
                                </span>
                                <span className="min-w-0 text-sm text-ink-2">{instrucao.texto}</span>
                                <div className="col-span-2 flex items-center justify-end gap-2 sm:col-span-1">
                                  <FasePill fase={instrucao.faseAtual} />
                                  <ActionButton
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => abrirDetalhesInstrucao(instrucao, clone)}
                                    aria-label={`Ver ou editar a instrução ${idx + 1}`}
                                  >
                                    <ChevronRight />
                                    Ver
                                  </ActionButton>
                                </div>
                              </li>
                            ))}
                          </ol>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </Panel>
        )}
      </div>

      {/* ============ Modal Detalhes da Atividade (Geral + Instruções) ============ */}
      <Dialog open={detalhesAberto} onOpenChange={setDetalhesAberto}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          {cloneSelecionado && (
            <>
              <DialogHeader>
                <DialogTitle>{cloneSelecionado.nome}</DialogTitle>
                <DialogDescription>
                  Edite os dados gerais e instruções desta atividade
                </DialogDescription>
              </DialogHeader>

              <Tabs value={detalhesTab} onValueChange={setDetalhesTab}>
                <TabsList>
                  <TabsTrigger value="geral">Geral</TabsTrigger>
                  <TabsTrigger value="instrucoes">Instruções</TabsTrigger>
                </TabsList>

                {/* ---- Aba Geral ---- */}
                <TabsContent value="geral" className="space-y-4 mt-4">
                  <div className="grid gap-4">
                    <div className="grid gap-2">
                      <Label>Protocolo</Label>
                      <Select
                        value={geralForm.protocolo || "SEM_PROTOCOLO"}
                        onValueChange={(v) =>
                          setGeralForm({
                            ...geralForm,
                            protocolo: v === "SEM_PROTOCOLO" ? "" : v,
                          })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Selecione o protocolo" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="SEM_PROTOCOLO">Nenhum</SelectItem>
                          <SelectItem value="VB-MAPP">VB-MAPP</SelectItem>
                          <SelectItem value="AFLS">AFLS</SelectItem>
                          <SelectItem value="Socially Savvy">
                            Socially Savvy
                          </SelectItem>
                          <SelectItem value="Barreiras comportamentais">
                            Barreiras comportamentais
                          </SelectItem>
                          <SelectItem value="Portage">Portage</SelectItem>
                          <SelectItem value="Denver">Denver</SelectItem>
                          <SelectItem value="Escala de Desenvolvimento Motor">
                            Escala de Desenvolvimento Motor
                          </SelectItem>
                          <SelectItem value="Vineland-3">Vineland-3</SelectItem>
                          <SelectItem value="Outros">Outros</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="grid gap-2">
                      <Label>
                        Nome da Atividade{" "}
                        <span className="text-danger-ink">*</span>
                      </Label>
                      <Input
                        value={geralForm.nome}
                        onChange={(e) =>
                          setGeralForm({ ...geralForm, nome: e.target.value })
                        }
                      />
                    </div>

                    <div className="grid gap-2">
                      <Label>Habilidade</Label>
                      <Select
                        value={geralForm.habilidade || "SEM_HABILIDADE"}
                        onValueChange={(v) =>
                          setGeralForm({
                            ...geralForm,
                            habilidade: v === "SEM_HABILIDADE" ? "" : v,
                          })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Selecione a habilidade" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="SEM_HABILIDADE">
                            Nenhuma
                          </SelectItem>
                          <SelectItem value="Competências Sociais">
                            Competências Sociais
                          </SelectItem>
                          <SelectItem value="Comportamentos de Atenção Conjunta">
                            Comportamentos de Atenção Conjunta
                          </SelectItem>
                          <SelectItem value="Competências Sociais com Pares">
                            Competências Sociais com Pares
                          </SelectItem>
                          <SelectItem value="Cognição">Cognição</SelectItem>
                          <SelectItem value="Jogo">Jogo</SelectItem>
                          <SelectItem value="Jogo de Representação">
                            Jogo de Representação
                          </SelectItem>
                          <SelectItem value="Motricidade Fina">
                            Motricidade Fina
                          </SelectItem>
                          <SelectItem value="Motricidade Grossa">
                            Motricidade Grossa
                          </SelectItem>
                          <SelectItem value="Comportamento">
                            Comportamento
                          </SelectItem>
                          <SelectItem value="Comunicação Receptiva">
                            Comunicação Receptiva
                          </SelectItem>
                          <SelectItem value="Comunicação Expressiva">
                            Comunicação Expressiva
                          </SelectItem>
                          <SelectItem value="Independência Pessoal">
                            Independência Pessoal
                          </SelectItem>
                          <SelectItem value="Independência Pessoal:Alimentação">
                            Independência Pessoal:Alimentação
                          </SelectItem>
                          <SelectItem value="Independência Pessoal:Vestir">
                            Independência Pessoal:Vestir
                          </SelectItem>
                          <SelectItem value="Independência Pessoal:Higiene">
                            Independência Pessoal:Higiene
                          </SelectItem>
                          <SelectItem value="Independência Pessoal:Tarefas">
                            Independência Pessoal:Tarefas
                          </SelectItem>
                          <SelectItem value="Independência Pessoal:Adultos">
                            Independência Pessoal:Adultos
                          </SelectItem>
                          <SelectItem value="Imitação Motora">
                            Imitação Motora
                          </SelectItem>
                          <SelectItem value="Outros">Outros</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="grid gap-2">
                      <Label>Marco/Codificação</Label>
                      <Input
                        value={geralForm.marco_codificacao}
                        onChange={(e) =>
                          setGeralForm({
                            ...geralForm,
                            marco_codificacao: e.target.value,
                          })
                        }
                      />
                    </div>

                    <div className="grid gap-2">
                      <Label>Tipo de Ensino</Label>
                      <Select
                        value={geralForm.tipo_ensino || "SEM_TIPO"}
                        onValueChange={(v) =>
                          setGeralForm({
                            ...geralForm,
                            tipo_ensino: v === "SEM_TIPO" ? "" : v,
                          })
                        }
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Selecione o tipo" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="SEM_TIPO">Nenhum</SelectItem>
                          <SelectItem value="Ensino Estruturado">
                            Ensino Estruturado
                          </SelectItem>
                          <SelectItem value="Ensino Naturalístico">
                            Ensino Naturalístico
                          </SelectItem>
                          <SelectItem value="Duração">Duração</SelectItem>
                          <SelectItem value="Frequência">Frequência</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="grid gap-2">
                        <Label>Qtd. Instruções</Label>
                        <Input
                          type="number"
                          min={1}
                          max={50}
                          value={geralForm.qtd_alvos_sessao}
                          onChange={(e) =>
                            setGeralForm({
                              ...geralForm,
                              qtd_alvos_sessao: parseInt(e.target.value) || 1,
                            })
                          }
                        />
                      </div>
                      {/* Tentativas agora são configuradas por instrução individual */}
                    </div>

                    {/* Aplicação da atividade (nível atividade) */}
                    <div className="grid gap-2">
                      <Label>Como Aplicar</Label>
                      <Textarea
                        rows={3}
                        value={geralForm.como_aplicar}
                        onChange={(e) =>
                          setGeralForm({
                            ...geralForm,
                            como_aplicar: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="grid gap-2">
                      <Label>Observação</Label>
                      <Textarea
                        rows={2}
                        value={geralForm.observacao}
                        onChange={(e) =>
                          setGeralForm({
                            ...geralForm,
                            observacao: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="grid gap-2">
                      <Label>Procedimento de Correção</Label>
                      <Textarea
                        rows={2}
                        value={geralForm.procedimento_correcao}
                        onChange={(e) =>
                          setGeralForm({
                            ...geralForm,
                            procedimento_correcao: e.target.value,
                          })
                        }
                      />
                    </div>
                    <div className="grid gap-2">
                      <Label>Materiais Utilizados</Label>
                      <Textarea
                        rows={2}
                        value={geralForm.materiais_utilizados}
                        onChange={(e) =>
                          setGeralForm({
                            ...geralForm,
                            materiais_utilizados: e.target.value,
                          })
                        }
                      />
                    </div>
                  </div>

                  <Button
                    onClick={() => salvarClone("geral")}
                    disabled={salvandoClone || !geralForm.nome}
                    className="w-full"
                  >
                    {salvandoClone ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4 mr-2" />
                    )}
                    Salvar Informações Gerais
                  </Button>
                </TabsContent>

                {/* ---- Aba Instruções ---- */}
                <TabsContent value="instrucoes" className="space-y-4 mt-4">
                  <div className="flex justify-between items-center">
                    <h4 className="font-semibold">
                      Instruções ({instrucoesList.length})
                    </h4>
                    <Button size="sm" onClick={() => abrirInstrucaoDialog()}>
                      <Plus className="h-4 w-4 mr-1" />
                      Adicionar
                    </Button>
                  </div>

                  {instrucoesList.length === 0 ? (
                    <p className="text-center text-muted-foreground py-4">
                      Nenhuma instrução cadastrada
                    </p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-16">#</TableHead>
                          <TableHead>Texto</TableHead>
                          <TableHead className="w-24 text-right">
                            Ações
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {instrucoesList.map((instr, index) => (
                          <TableRow key={instr.id}>
                            <TableCell>{index + 1}</TableCell>
                            <TableCell className="max-w-sm truncate">
                              {instr.texto}
                            </TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-9 size-9"
                                  onClick={() => abrirInstrucaoDialog(index)}
                                >
                                  <Edit className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-9 size-9"
                                  onClick={() => removerInstrucao(index)}
                                >
                                  <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}

                  <Button
                    onClick={() => salvarClone("instrucoes")}
                    disabled={salvandoClone}
                    className="w-full"
                  >
                    {salvandoClone ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4 mr-2" />
                    )}
                    Salvar Instruções
                  </Button>
                </TabsContent>
              </Tabs>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ============ Modal Detalhes da Instrução (Evolução + Pontuação) ============ */}
      <Dialog
        open={instrucaoDetalheAberto}
        onOpenChange={(open) => {
          setInstrucaoDetalheAberto(open);
          if (!open) setInstrucaoSelecionada(null);
        }}
      >
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          {instrucaoSelecionada && cloneSelecionado && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <FaseBadge fase={instrucaoSelecionada.faseAtual} />
                  <span className="truncate">{instrucaoSelecionada.texto}</span>
                </DialogTitle>
                <DialogDescription>
                  Atividade: {cloneSelecionado.nome}
                </DialogDescription>
              </DialogHeader>

              <Tabs
                value={instrucaoDetalheTab}
                onValueChange={setInstrucaoDetalheTab}
              >
                <TabsList>
                  <TabsTrigger value="evolucao">Evolução</TabsTrigger>
                  <TabsTrigger value="pontuacao">Pontuação</TabsTrigger>
                </TabsList>

                {/* ---- Aba Evolução da Instrução ---- */}
                <TabsContent value="evolucao" className="space-y-6 mt-4">
                  {/* Tentativas por instrução */}
                  <div className="flex items-center gap-3">
                    <Label className="whitespace-nowrap">
                      Tentativas por sessão
                    </Label>
                    <Input
                      type="number"
                      min={1}
                      max={50}
                      className="w-20"
                      value={instrucaoSelecionada.qtd_tentativas_alvo || 1}
                      onChange={async (e) => {
                        const val = parseInt(e.target.value) || 1;
                        if (!user) return;
                        const userDataEncoded = btoa(JSON.stringify(user));
                        await fetch("/api/evolucao/clone", {
                          method: "PUT",
                          headers: {
                            "Content-Type": "application/json",
                            "X-User-Data": userDataEncoded,
                            "X-Auth-Token": user.token,
                          },
                          body: JSON.stringify({
                            instrucaoId: instrucaoSelecionada.id,
                            qtd_tentativas_alvo: val,
                          }),
                        });
                        // Atualizar estado local
                        setInstrucaoSelecionada({
                          ...instrucaoSelecionada,
                          qtd_tentativas_alvo: val,
                        });
                        fetchEvolucao();
                      }}
                    />
                  </div>

                  {/* Critérios da fase atual */}
                  <div>
                    <h4 className="font-semibold mb-2">
                      Critérios da Fase Atual (
                      {FASE_LABELS[instrucaoSelecionada.faseAtual]?.label ||
                        instrucaoSelecionada.faseAtual}
                      )
                    </h4>
                    {(() => {
                      const criterio = instrucaoSelecionada.fases?.find(
                        (f) => f.fase === instrucaoSelecionada.faseAtual,
                      );
                      if (!criterio)
                        return (
                          <p className="text-sm text-muted-foreground">
                            Sem critérios configurados
                          </p>
                        );
                      return (
                        <div className="grid grid-cols-2 gap-3 text-sm">
                          <div className="p-3 bg-muted rounded text-center">
                            <div className="font-semibold text-lg">
                              {criterio.porcentagem_acerto}%
                            </div>
                            <div className="text-muted-foreground">
                              % mínima de acerto
                            </div>
                          </div>
                          <div className="p-3 bg-muted rounded text-center">
                            <div className="font-semibold text-lg">
                              {criterio.qtd_sessoes_consecutivas}
                            </div>
                            <div className="text-muted-foreground">
                              Sessões consecutivas
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Histórico de fases da instrução */}
                  {(instrucaoSelecionada.historico?.length ?? 0) > 0 && (
                    <div>
                      <h4 className="font-semibold mb-2">
                        Histórico de Mudanças
                      </h4>
                      <div className="space-y-2">
                        {instrucaoSelecionada.historico?.map((h) => (
                          <div
                            key={h.id}
                            className="flex items-center gap-3 p-3 bg-muted rounded text-sm"
                          >
                            <FaseBadge fase={h.faseAnterior} size="sm" />
                            <span>→</span>
                            <FaseBadge fase={h.faseNova} size="sm" />
                            <span className="text-muted-foreground ml-auto">
                              {h.motivo === "CRITERIO_ATINGIDO"
                                ? "Critério atingido"
                                : h.motivo === "CRITERIO_NAO_ATINGIDO"
                                  ? "Critério não atingido"
                                  : "Manual"}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {new Date(h.alterado_em).toLocaleDateString(
                                "pt-BR",
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Botões de fase */}
                  <div className="flex flex-wrap gap-2 pt-2">
                    {(() => {
                      const faseIndex = FASES_ORDEM.indexOf(
                        instrucaoSelecionada.faseAtual,
                      );
                      const podVoltar = faseIndex > 0;
                      const podAvancar = faseIndex < FASES_ORDEM.length - 1;

                      return (
                        <>
                          {podVoltar && (
                            <Button
                              variant="outline"
                              onClick={() =>
                                alterarFaseInstrucao(
                                  instrucaoSelecionada.id,
                                  FASES_ORDEM[faseIndex - 1],
                                )
                              }
                              disabled={salvandoFase}
                            >
                              <ChevronDown className="h-4 w-4 mr-1" />
                              Voltar Fase
                            </Button>
                          )}
                          {podAvancar && (
                            <Button
                              onClick={() =>
                                alterarFaseInstrucao(
                                  instrucaoSelecionada.id,
                                  FASES_ORDEM[faseIndex + 1],
                                )
                              }
                              disabled={salvandoFase}
                            >
                              {salvandoFase ? (
                                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
                              ) : (
                                <ChevronUp className="h-4 w-4 mr-1" />
                              )}
                              Avançar Fase
                            </Button>
                          )}
                          <Button
                            variant="outline"
                            onClick={() =>
                              abrirCriteriosInstrucao(
                                instrucaoSelecionada,
                                cloneSelecionado,
                              )
                            }
                          >
                            <Settings2 className="h-4 w-4 mr-1" />
                            Editar Critérios
                          </Button>
                        </>
                      );
                    })()}
                  </div>
                </TabsContent>

                {/* ---- Aba Pontuação da Instrução (por fase) ---- */}
                <TabsContent value="pontuacao" className="space-y-4 mt-4">
                  {/* Seletor de fase */}
                  <div className="space-y-2">
                    <Label>Fase</Label>
                    <Select
                      value={fasePontuacao}
                      onValueChange={trocarFasePontuacao}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {FASES_ORDEM.map((f) => (
                          <SelectItem key={f} value={f}>
                            {FASE_LABELS[f]?.label || f}
                            {f === instrucaoSelecionada?.faseAtual
                              ? " (atual)"
                              : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex justify-between items-center">
                    <h4 className="font-semibold">
                      Pontuação/Dicas ({pontuacoesList.length})
                    </h4>
                    <Button size="sm" onClick={() => abrirPontuacaoDialog()}>
                      <Plus className="h-4 w-4 mr-1" />
                      Adicionar
                    </Button>
                  </div>

                  {pontuacoesList.length === 0 ? (
                    <p className="text-center text-muted-foreground py-4">
                      Nenhuma pontuação cadastrada para esta fase
                    </p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="w-16">#</TableHead>
                          <TableHead>Sigla</TableHead>
                          <TableHead>Grau de Intrusividade</TableHead>
                          <TableHead className="w-24 text-right">
                            Ações
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {pontuacoesList.map((pont, index) => (
                          <TableRow key={pont.id}>
                            <TableCell>{index + 1}</TableCell>
                            <TableCell>{pont.sigla}</TableCell>
                            <TableCell>{pont.grau}</TableCell>
                            <TableCell className="text-right">
                              <div className="flex justify-end gap-1">
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-9 size-9"
                                  onClick={() => abrirPontuacaoDialog(index)}
                                >
                                  <Edit className="h-4 w-4" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="size-9 size-9"
                                  onClick={() => removerPontuacao(index)}
                                >
                                  <Trash2 className="h-4 w-4 text-destructive" />
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}

                  <Button
                    onClick={salvarPontuacoesInstrucao}
                    disabled={salvandoPontuacao}
                    className="w-full"
                  >
                    {salvandoPontuacao ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4 mr-2" />
                    )}
                    Salvar Pontuações (
                    {FASE_LABELS[fasePontuacao]?.label || fasePontuacao})
                  </Button>
                </TabsContent>
              </Tabs>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ============ Dialog Instrução Add/Edit ============ */}
      <Dialog
        open={instrucaoDialogAberto}
        onOpenChange={setInstrucaoDialogAberto}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {instrucaoEditIndex !== null
                ? "Editar Instrução"
                : "Nova Instrução"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label>
                Texto da Instrução <span className="text-danger-ink">*</span>
              </Label>
              <Textarea
                value={instrucaoForm.texto}
                onChange={(e) =>
                  setInstrucaoForm({ ...instrucaoForm, texto: e.target.value })
                }
                rows={4}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setInstrucaoDialogAberto(false)}
            >
              Cancelar
            </Button>
            <Button onClick={salvarInstrucaoLocal}>
              {instrucaoEditIndex !== null ? "Atualizar" : "Adicionar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============ Dialog Pontuação Add/Edit ============ */}
      <Dialog
        open={pontuacaoDialogAberto}
        onOpenChange={setPontuacaoDialogAberto}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {pontuacaoEditIndex !== null
                ? "Editar Pontuação"
                : "Nova Pontuação"}
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Sigla</Label>
              <Select
                value={pontuacaoForm.sigla || "SELECIONE"}
                onValueChange={(v) =>
                  setPontuacaoForm({
                    ...pontuacaoForm,
                    sigla: v === "SELECIONE" ? "" : v,
                  })
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SELECIONE" disabled>
                    Selecione
                  </SelectItem>
                  {SIGLAS.map((s) => (
                    <SelectItem key={s} value={s}>
                      {s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Grau de Intrusividade</Label>
              <Select
                value={pontuacaoForm.grau || "SELECIONE"}
                onValueChange={(v) =>
                  setPontuacaoForm({
                    ...pontuacaoForm,
                    grau: v === "SELECIONE" ? "" : v,
                  })
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="SELECIONE" disabled>
                    Selecione
                  </SelectItem>
                  {GRAUS.map((g) => (
                    <SelectItem key={g} value={g}>
                      {g}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setPontuacaoDialogAberto(false)}
            >
              Cancelar
            </Button>
            <Button onClick={salvarPontuacaoLocal}>
              {pontuacaoEditIndex !== null ? "Atualizar" : "Adicionar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============ Modal Critérios ============ */}
      <Dialog
        open={criteriosAberto}
        onOpenChange={(open) => {
          setCriteriosAberto(open);
          if (!open) setInstrucaoParaCriterios(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Critérios de Evolução -{" "}
              {FASE_LABELS[faseCriterio]?.label || faseCriterio}
            </DialogTitle>
            <DialogDescription>
              {instrucaoParaCriterios
                ? `Instrução: "${instrucaoParaCriterios.texto}"`
                : "Configure os critérios para avançar ou regredir de fase"}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label>% mínima de acerto por sessão</Label>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={1}
                  max={100}
                  value={criterioForm.porcentagem_acerto}
                  onChange={(e) =>
                    setCriterioForm((prev) => ({
                      ...prev,
                      porcentagem_acerto: parseFloat(e.target.value) || 80,
                    }))
                  }
                />
                <span className="text-muted-foreground font-medium">%</span>
              </div>
              <p className="text-xs text-muted-foreground">
                Ex: 80 = o paciente precisa acertar 80% das tentativas da sessão
              </p>
            </div>

            <div className="space-y-2">
              <Label>Sessões consecutivas</Label>
              <Input
                type="number"
                min={1}
                value={criterioForm.qtd_sessoes_consecutivas}
                onChange={(e) =>
                  setCriterioForm((prev) => ({
                    ...prev,
                    qtd_sessoes_consecutivas: parseInt(e.target.value) || 1,
                  }))
                }
              />
            </div>

            <div className="space-y-2">
              <Label>Se atingir critério, ir para:</Label>
              <Select
                value={criterioForm.fase_se_atingir || "NENHUMA"}
                onValueChange={(v) =>
                  setCriterioForm((prev) => ({
                    ...prev,
                    fase_se_atingir: v === "NENHUMA" ? "" : v,
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Concluída (nenhuma)" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NENHUMA">Concluída (nenhuma)</SelectItem>
                  {FASES_ORDEM.filter((f) => f !== faseCriterio).map((f) => (
                    <SelectItem key={f} value={f}>
                      {FASE_LABELS[f]?.label || f}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Se NÃO atingir critério, ir para:</Label>
              <Select
                value={criterioForm.fase_se_nao_atingir || "NENHUMA"}
                onValueChange={(v) =>
                  setCriterioForm((prev) => ({
                    ...prev,
                    fase_se_nao_atingir: v === "NENHUMA" ? "" : v,
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue placeholder="Permanecer na fase atual" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="NENHUMA">
                    Permanecer na fase atual
                  </SelectItem>
                  {FASES_ORDEM.filter((f) => f !== faseCriterio).map((f) => (
                    <SelectItem key={f} value={f}>
                      {FASE_LABELS[f]?.label || f}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setCriteriosAberto(false)}>
              Cancelar
            </Button>
            <Button onClick={salvarCriterios} disabled={salvandoCriterio}>
              {salvandoCriterio ? (
                <Loader2 className="h-4 w-4 mr-1 animate-spin" />
              ) : null}
              Salvar Critérios
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </MainLayout>
  );
}

export default function EvolucaoPage() {
  return (
    <ProtectedRoute
      requiredPermission={{ resource: "evolucao", action: "VIEW" }}
    >
      <EvolucaoPageContent />
    </ProtectedRoute>
  );
}
