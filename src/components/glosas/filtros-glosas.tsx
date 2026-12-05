"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Badge } from "@/components/ui/badge";
import { CalendarIcon, Search, X } from "lucide-react";
import { ActionButton, SearchField } from "@/components/kit";
import { format, subDays, startOfMonth, endOfMonth } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import {
  CATEGORIA_GLOSA_LABEL, STATUS_GLOSA_LABEL, STATUS_GLOSA_BADGE, SITUACAO_GLOSA_LABEL,
} from "@/types/glosa";
import type { CategoriaGlosa, StatusGlosa, GlosaFiltros, SituacaoGlosa } from "@/types/glosa";

const TODAS_CATEGORIAS = Object.keys(CATEGORIA_GLOSA_LABEL) as CategoriaGlosa[];
const TODOS_STATUS = Object.keys(STATUS_GLOSA_LABEL) as StatusGlosa[];

type Periodo = "7d" | "30d" | "90d" | "mes" | "custom";

/** Rótulo da camada: microetiqueta, mesma largura nas três para alinhar */
function Rotulo({ children }: { children: React.ReactNode }) {
  return <span className="w-16 shrink-0 text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase">{children}</span>;
}

interface FiltrosGlosasProps {
  convenios: Array<{ id: string; nome: string }>;
  onFiltrar: (filtros: GlosaFiltros) => void;
  loading?: boolean;
  /** Situação escolhida por fora (atalho dos alertas da Visão Geral) */
  situacaoAtual?: SituacaoGlosa | null;
}

export function FiltrosGlosas({ convenios, onFiltrar, loading, situacaoAtual = null }: FiltrosGlosasProps) {
  const hoje = new Date();
  const [periodo, setPeriodo] = useState<Periodo>("30d");
  const [dataInicio, setDataInicio] = useState(subDays(hoje, 29));
  const [dataFim, setDataFim] = useState(hoje);
  const [status, setStatus] = useState<StatusGlosa[]>([...TODOS_STATUS]);
  const [categoria, setCategoria] = useState<CategoriaGlosa | null>(null);
  const [convenioId, setConvenioId] = useState<string | null>(null);
  const [pacienteBusca, setPacienteBusca] = useState("");
  const [situacao, setSituacao] = useState<SituacaoGlosa | null>(situacaoAtual);
  useEffect(() => setSituacao(situacaoAtual), [situacaoAtual]);

  const handlePeriodo = (p: Periodo) => {
    setPeriodo(p);
    const now = new Date();
    if (p === "7d") { setDataInicio(subDays(now, 6)); setDataFim(now); }
    else if (p === "30d") { setDataInicio(subDays(now, 29)); setDataFim(now); }
    else if (p === "90d") { setDataInicio(subDays(now, 89)); setDataFim(now); }
    else if (p === "mes") { setDataInicio(startOfMonth(now)); setDataFim(endOfMonth(now)); }
  };

  const toggleStatus = (s: StatusGlosa) =>
    setStatus((prev) => prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]);

  const limpar = () => {
    const now = new Date();
    setPeriodo("30d"); setDataInicio(subDays(now, 29)); setDataFim(now);
    setStatus([...TODOS_STATUS]); setCategoria(null); setConvenioId(null); setPacienteBusca(""); setSituacao(null);
  };

  const aplicar = () => onFiltrar({ dataInicio, dataFim, status, categoria, convenioId, pacienteBusca, situacao });
  const pilula = "h-9 rounded-full border-hairline bg-surface-muted text-[0.8rem]";

  return (
    <div className="divide-y divide-hairline">
      {/* Camada 1 — período */}
      <div className="flex flex-col gap-2 pb-4 sm:flex-row sm:items-center">
        <Rotulo>Período</Rotulo>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1 rounded-full bg-surface-sunken p-1">
            {(["7d", "30d", "90d", "mes", "custom"] as Periodo[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => handlePeriodo(p)}
                aria-pressed={periodo === p}
                className={cn(
                  "h-7 rounded-full px-3 text-[0.78rem] font-medium transition focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none",
                  periodo === p ? "bg-surface text-ink shadow-card" : "text-ink-3 hover:text-ink"
                )}
              >
                {p === "mes" ? "Mês" : p === "custom" ? "Personalizado" : p.replace("d", " dias")}
              </button>
            ))}
          </div>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className={cn("gap-2 rounded-full", periodo !== "custom" && "opacity-70")}>
                <CalendarIcon className="h-3.5 w-3.5" />
                {format(dataInicio, "dd/MM/yyyy", { locale: ptBR })}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <Calendar mode="single" selected={dataInicio} onSelect={(d) => { if (d) { setDataInicio(d); setPeriodo("custom"); } }} locale={ptBR} />
            </PopoverContent>
          </Popover>
          <span className="text-sm text-ink-3">até</span>
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" size="sm" className={cn("gap-2 rounded-full", periodo !== "custom" && "opacity-70")}>
                <CalendarIcon className="h-3.5 w-3.5" />
                {format(dataFim, "dd/MM/yyyy", { locale: ptBR })}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <Calendar mode="single" selected={dataFim} onSelect={(d) => { if (d) { setDataFim(d); setPeriodo("custom"); } }} locale={ptBR} />
            </PopoverContent>
          </Popover>
          {situacao && (
            <span className="text-xs text-ink-3">A situação escolhida abaixo ignora o período.</span>
          )}
        </div>
      </div>

      {/* Camada 2 — paciente, categoria, convênio, situação */}
      <div className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center">
        <Rotulo>Filtros</Rotulo>
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <SearchField
            placeholder="Buscar paciente..."
            aria-label="Buscar paciente"
            value={pacienteBusca}
            onChange={(e) => setPacienteBusca(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") aplicar(); }}
            className="h-9 w-full sm:w-60"
          />
          <Select value={categoria ?? "_todas"} onValueChange={(v) => setCategoria(v === "_todas" ? null : v as CategoriaGlosa)}>
            <SelectTrigger className={cn(pilula, "w-full sm:w-[11rem]")} aria-label="Categoria"><SelectValue placeholder="Categoria" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="_todas">Todas as categorias</SelectItem>
              {TODAS_CATEGORIAS.map((c) => <SelectItem key={c} value={c}>{CATEGORIA_GLOSA_LABEL[c]}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={convenioId ?? "_todos"} onValueChange={(v) => setConvenioId(v === "_todos" ? null : v)}>
            <SelectTrigger className={cn(pilula, "w-full sm:w-[11rem]")} aria-label="Convênio"><SelectValue placeholder="Convênio" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="_todos">Todos os convênios</SelectItem>
              {convenios.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}
            </SelectContent>
          </Select>
          {/* Situação: prazo / vínculo — ignora o período */}
          <Select value={situacao ?? "_todas"} onValueChange={(v) => setSituacao(v === "_todas" ? null : v as SituacaoGlosa)}>
            <SelectTrigger className={cn(pilula, "w-full sm:w-[14rem]")} aria-label="Situação"><SelectValue placeholder="Situação" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="_todas">Todas as situações</SelectItem>
              {(Object.keys(SITUACAO_GLOSA_LABEL) as SituacaoGlosa[]).map((s) => (
                <SelectItem key={s} value={s}>{SITUACAO_GLOSA_LABEL[s]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-1.5 sm:ml-auto">
            <ActionButton size="sm" onClick={aplicar} disabled={loading}>
              <Search />
              {loading ? "Carregando..." : "Filtrar"}
            </ActionButton>
            <ActionButton size="sm" variant="secondary" onClick={limpar}>
              <X />
              Limpar
            </ActionButton>
          </div>
        </div>
      </div>

      {/* Camada 3 — status */}
      <div className="flex flex-col gap-2 pt-4 sm:flex-row sm:items-center">
        <Rotulo>Status</Rotulo>
        <div className="flex flex-wrap items-center gap-2">
          {TODOS_STATUS.map((s) => (
            <Badge key={s} variant={status.includes(s) ? "default" : "outline"}
              className={cn("cursor-pointer select-none", !status.includes(s) && STATUS_GLOSA_BADGE[s])}
              onClick={() => toggleStatus(s)}>
              {STATUS_GLOSA_LABEL[s]}
            </Badge>
          ))}
        </div>
      </div>
    </div>
  );
}
