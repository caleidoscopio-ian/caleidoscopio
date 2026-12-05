"use client";

import { useCallback, useEffect, useState } from "react";
import { Link2, Loader2 } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ActionButton, StatusPill } from "@/components/kit";
import { cn } from "@/lib/utils";

interface Candidato {
  id: string;
  data_hora: string;
  status: string;
  profissional: string | null;
  procedimento: string | null;
  ja_tem_glosa: boolean;
  mesmo_dia: boolean;
}

/**
 * Liga uma glosa SEM atendimento (guia do demonstrativo que não casou) ao
 * atendimento certo. Os candidatos são os atendimentos do paciente perto da
 * data da guia; sem paciente identificado pela carteirinha, a pessoa escolhe
 * o paciente primeiro.
 */
export function VincularAtendimento({
  glosaId,
  pacienteInicialId,
  onVinculado,
}: {
  glosaId: string;
  pacienteInicialId: string | null;
  onVinculado: () => void;
}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [pacienteId, setPacienteId] = useState<string | null>(pacienteInicialId);
  const [pacientes, setPacientes] = useState<{ id: string; name: string }[]>([]);
  const [candidatos, setCandidatos] = useState<Candidato[] | null>(null);
  const [escolhido, setEscolhido] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const headers = useCallback(
    () => ({ "X-User-Data": btoa(JSON.stringify(user)), "X-Auth-Token": user!.token }),
    [user]
  );

  // Sem paciente provável: lista os pacientes para escolher
  useEffect(() => {
    if (!user || pacienteInicialId) return;
    fetch("/api/pacientes", { headers: headers() })
      .then((r) => r.json())
      .then((d) => { if (d.success) setPacientes(d.data.map((p: { id: string; name: string }) => ({ id: p.id, name: p.name }))); })
      .catch(() => {});
  }, [user, pacienteInicialId, headers]);

  useEffect(() => {
    if (!user || !pacienteId) return;
    setCarregando(true);
    setEscolhido(null);
    const q = pacienteId !== pacienteInicialId ? `?pacienteId=${encodeURIComponent(pacienteId)}` : "";
    fetch(`/api/glosas/${glosaId}/vincular${q}`, { headers: headers() })
      .then((r) => r.json())
      .then((d) => {
        const lista: Candidato[] = d.success ? d.data.candidatos : [];
        setCandidatos(lista);
        // Um único atendimento no mesmo dia: já deixa marcado
        const mesmoDia = lista.filter((c) => c.mesmo_dia);
        if (mesmoDia.length === 1) setEscolhido(mesmoDia[0].id);
      })
      .catch(() => setCandidatos([]))
      .finally(() => setCarregando(false));
  }, [user, glosaId, pacienteId, pacienteInicialId, headers]);

  const vincular = async () => {
    if (!escolhido || !user) return;
    setSalvando(true);
    try {
      const res = await fetch(`/api/glosas/${glosaId}/vincular`, {
        method: "PATCH",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify({ agendamentoId: escolhido }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Não foi possível vincular");
      toast({ title: "Atendimento vinculado" });
      onVinculado();
    } catch (e) {
      toast({ title: "Erro", description: e instanceof Error ? e.message : "Tente novamente", variant: "destructive" });
    } finally {
      setSalvando(false);
    }
  };

  return (
    <section className="space-y-3 rounded-2xl border border-violet/30 bg-violet-soft/40 p-4">
      <div className="flex items-start gap-2">
        <Link2 className="mt-0.5 size-4 shrink-0 text-violet-ink" />
        <div className="text-sm">
          <p className="font-semibold text-ink">Sem atendimento vinculado</p>
          <p className="text-xs text-ink-3">
            A guia veio glosada no demonstrativo, mas não casou com nenhum atendimento. Vincule para acompanhar o
            recurso com os dados do atendimento.
          </p>
        </div>
      </div>

      {!pacienteInicialId && (
        <Select value={pacienteId ?? ""} onValueChange={setPacienteId}>
          <SelectTrigger className="h-10 rounded-full border-hairline bg-surface" aria-label="Paciente">
            <SelectValue placeholder="Escolha o paciente" />
          </SelectTrigger>
          <SelectContent>
            {pacientes.map((p) => (
              <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {carregando && <p className="flex items-center gap-2 text-xs text-ink-3"><Loader2 className="size-3.5 animate-spin" />Buscando atendimentos...</p>}

      {!carregando && pacienteId && candidatos?.length === 0 && (
        <p className="text-xs text-ink-3">Nenhum atendimento deste paciente perto da data da guia.</p>
      )}

      {!carregando && candidatos && candidatos.length > 0 && (
        <ul role="radiogroup" aria-label="Atendimentos possíveis" className="space-y-1.5">
          {candidatos.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                role="radio"
                aria-checked={escolhido === c.id}
                onClick={() => setEscolhido(c.id)}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-2xl px-3.5 py-2.5 text-left text-sm transition focus-visible:ring-2 focus-visible:ring-brand/40 focus-visible:outline-none",
                  escolhido === c.id ? "bg-brand text-white" : "bg-surface hover:bg-brand-soft/60"
                )}
              >
                <span className="min-w-0">
                  <span className="tabular block font-medium">
                    {format(new Date(c.data_hora), "dd/MM/yyyy HH:mm", { locale: ptBR })}
                  </span>
                  <span className={cn("block truncate text-xs", escolhido === c.id ? "text-white/80" : "text-ink-3")}>
                    {[c.profissional, c.procedimento].filter(Boolean).join(" · ") || "—"}
                  </span>
                </span>
                <span className="flex shrink-0 gap-1">
                  {c.mesmo_dia && <StatusPill tom="success">Mesmo dia</StatusPill>}
                  {c.ja_tem_glosa && <StatusPill tom="warning">Já tem glosa</StatusPill>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <ActionButton size="sm" onClick={vincular} disabled={!escolhido || salvando}>
        {salvando ? <Loader2 className="animate-spin" /> : <Link2 />}
        Vincular atendimento
      </ActionButton>
    </section>
  );
}
