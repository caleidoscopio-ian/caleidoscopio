"use client";

import { useState } from "react";
import { CalendarIcon, X } from "lucide-react";
import { endOfMonth, format, startOfMonth, subDays, subMonths } from "date-fns";
import { ptBR } from "date-fns/locale";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ActionButton, SearchField, Segmented } from "@/components/kit";
import { useFilial } from "@/hooks/useFilial";
import { cn } from "@/lib/utils";
import { ROTULO_STATUS_FINANCEIRO, STATUS_FINANCEIRO } from "@/lib/financeiro/status-financeiro";
import type { StatusFinanceiro } from "@prisma/client";
import type { FiltrosFinanceiro } from "@/types/financeiro";

export type Periodo = "7d" | "30d" | "mes" | "mes_anterior" | "custom";

export function intervaloDoPeriodo(p: Exclude<Periodo, "custom">): { dataInicio: Date; dataFim: Date } {
  const hoje = new Date();
  if (p === "7d") return { dataInicio: subDays(hoje, 6), dataFim: hoje };
  if (p === "30d") return { dataInicio: subDays(hoje, 29), dataFim: hoje };
  if (p === "mes") return { dataInicio: startOfMonth(hoje), dataFim: endOfMonth(hoje) };
  const anterior = subMonths(hoje, 1);
  return { dataInicio: startOfMonth(anterior), dataFim: endOfMonth(anterior) };
}

const PILULA = "h-9 rounded-full border-hairline bg-surface-muted text-[0.8rem]";

interface Props {
  valor: FiltrosFinanceiro;
  /** Controle discreto aplica na hora; período customizado espera o "Aplicar" */
  onChange: (f: FiltrosFinanceiro) => void;
  profissionais: { id: string; nome: string }[];
  convenios: { id: string; nome: string }[];
  procedimentos: { id: string; nome: string; codigo: string | null }[];
}

export function FiltrosFinanceiroBarra({ valor, onChange, profissionais, convenios, procedimentos }: Props) {
  const { filiais } = useFilial();
  const [periodo, setPeriodo] = useState<Periodo>("30d");
  const [inicioCustom, setInicioCustom] = useState<Date>(valor.dataInicio);
  const [fimCustom, setFimCustom] = useState<Date>(valor.dataFim);
  const [busca, setBusca] = useState(valor.busca);

  const aplicar = (parcial: Partial<FiltrosFinanceiro>) => onChange({ ...valor, ...parcial });

  const escolherPeriodo = (p: Periodo) => {
    setPeriodo(p);
    if (p === "custom") return;
    const intervalo = intervaloDoPeriodo(p);
    setInicioCustom(intervalo.dataInicio);
    setFimCustom(intervalo.dataFim);
    aplicar(intervalo);
  };

  const temFiltroExtra =
    !!valor.busca || !!valor.profissionalId || !!valor.convenioId || !!valor.procedimentoId || !!valor.filialId ||
    valor.status.length > 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented<Periodo>
          opcoes={[
            { valor: "7d", rotulo: "7 dias" },
            { valor: "30d", rotulo: "30 dias" },
            { valor: "mes", rotulo: "Mês atual" },
            { valor: "mes_anterior", rotulo: "Mês anterior" },
            { valor: "custom", rotulo: "Personalizado" },
          ]}
          valor={periodo}
          onChange={escolherPeriodo}
        />
        {periodo === "custom" && (
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["início", inicioCustom, setInicioCustom],
                ["fim", fimCustom, setFimCustom],
              ] as const
            ).map(([rotulo, data, setData]) => (
              <Popover key={rotulo}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Data de ${rotulo}`}
                    className={cn(PILULA, "inline-flex items-center gap-2 border px-3.5 text-ink")}
                  >
                    <CalendarIcon className="size-3.5 text-ink-3" />
                    {format(data, "dd/MM/yyyy", { locale: ptBR })}
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0">
                  <Calendar mode="single" selected={data} onSelect={(d) => d && setData(d)} locale={ptBR} />
                </PopoverContent>
              </Popover>
            ))}
            <ActionButton
              size="sm"
              onClick={() => aplicar({ dataInicio: inicioCustom, dataFim: fimCustom })}
              disabled={fimCustom < inicioCustom}
            >
              Aplicar
            </ActionButton>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <SearchField
          placeholder="Buscar paciente..."
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && aplicar({ busca: busca.trim() })}
          onBlur={() => busca.trim() !== valor.busca && aplicar({ busca: busca.trim() })}
          className="h-9 w-52"
          aria-label="Buscar paciente"
        />

        <Select value={valor.profissionalId ?? "_todos"} onValueChange={(v) => aplicar({ profissionalId: v === "_todos" ? null : v })}>
          <SelectTrigger className={cn(PILULA, "w-[13rem]")} aria-label="Profissional"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="_todos">Todos os profissionais</SelectItem>
            {profissionais.map((p) => <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>)}
          </SelectContent>
        </Select>

        <Select value={valor.convenioId ?? "_todos"} onValueChange={(v) => aplicar({ convenioId: v === "_todos" ? null : v })}>
          <SelectTrigger className={cn(PILULA, "w-[12rem]")} aria-label="Convênio"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="_todos">Convênios e particular</SelectItem>
            <SelectItem value="particular">Particular</SelectItem>
            {convenios.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}
          </SelectContent>
        </Select>

        <Select value={valor.procedimentoId ?? "_todos"} onValueChange={(v) => aplicar({ procedimentoId: v === "_todos" ? null : v })}>
          <SelectTrigger className={cn(PILULA, "w-[13rem]")} aria-label="Procedimento"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="_todos">Todos os procedimentos</SelectItem>
            {procedimentos.map((p) => (
              <SelectItem key={p.id} value={p.id}>{p.codigo ? `${p.codigo} – ` : ""}{p.nome}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={valor.status.length === 1 ? valor.status[0] : "_todos"}
          onValueChange={(v) => aplicar({ status: v === "_todos" ? [] : [v as StatusFinanceiro] })}
        >
          <SelectTrigger className={cn(PILULA, "w-[11rem]")} aria-label="Status"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="_todos">Todos os status</SelectItem>
            {STATUS_FINANCEIRO.map((s) => <SelectItem key={s} value={s}>{ROTULO_STATUS_FINANCEIRO[s]}</SelectItem>)}
          </SelectContent>
        </Select>

        {filiais.length > 1 && (
          <Select value={valor.filialId ?? "_todas"} onValueChange={(v) => aplicar({ filialId: v === "_todas" ? null : v })}>
            <SelectTrigger className={cn(PILULA, "w-[12rem]")} aria-label="Filial"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="_todas">Todas as filiais</SelectItem>
              {filiais.map((f) => <SelectItem key={f.id} value={f.id}>{f.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        )}

        {temFiltroExtra && (
          <ActionButton
            size="sm"
            variant="ghost"
            onClick={() => {
              setBusca("");
              aplicar({ busca: "", profissionalId: null, convenioId: null, procedimentoId: null, filialId: null, status: [] });
            }}
          >
            <X />
            Limpar filtros
          </ActionButton>
        )}
      </div>
    </div>
  );
}
