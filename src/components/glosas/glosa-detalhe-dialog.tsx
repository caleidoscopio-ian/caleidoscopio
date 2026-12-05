"use client";

import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Loader2, CheckCircle2, XCircle, ArrowRight, Clock } from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { formatBRL } from "@/lib/preco-procedimento";
import { CATEGORIA_GLOSA_LABEL, STATUS_GLOSA_LABEL } from "@/types/glosa";
import { ActionButton, Carregando, LinhaDado, PersonAvatar, StatusPill, type TomStatus } from "@/components/kit";
import type { Glosa, GlosaHistoricoItem, StatusGlosa } from "@/types/glosa";
import { VincularAtendimento } from "@/components/glosas/vincular-atendimento";

function fmtDt(iso: string | null): string {
  if (!iso) return "—";
  return format(new Date(iso), "dd/MM/yyyy HH:mm", { locale: ptBR });
}

/** Data civil (prazo é dia, não instante) */
function fmtDia(iso: string | null): string {
  if (!iso) return "—";
  return format(new Date(iso), "dd/MM/yyyy", { locale: ptBR });
}

function PillPrazo({ dias }: { dias: number }) {
  if (dias < 0) return <StatusPill tom="danger" ponto>Prazo vencido há {-dias} {-dias === 1 ? "dia" : "dias"}</StatusPill>;
  if (dias === 0) return <StatusPill tom="danger" ponto>Prazo vence hoje</StatusPill>;
  if (dias <= 7) return <StatusPill tom="warning" ponto>Prazo vence em {dias} {dias === 1 ? "dia" : "dias"}</StatusPill>;
  return <StatusPill tom="neutral">Prazo em {dias} dias</StatusPill>;
}

const TOM_STATUS: Record<StatusGlosa, TomStatus> = {
  PENDENTE: "warning",
  EM_RECURSO: "info",
  RECUPERADA: "success",
  PARCIAL: "violet",
  NEGADA: "danger",
  ACATADA: "neutral",
};

interface GlosaDetalheDialogProps {
  glosaId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAtualizada: () => void;
}

export function GlosaDetalheDialog({ glosaId, open, onOpenChange, onAtualizada }: GlosaDetalheDialogProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [glosa, setGlosa] = useState<(Glosa & { historico: GlosaHistoricoItem[] }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [acao, setAcao] = useState<"interpor" | "resultado" | "acatar" | null>(null);
  const [valorParcial, setValorParcial] = useState("");
  const [descricao, setDescricao] = useState("");
  const [actionLoading, setActionLoading] = useState(false);

  const headers = () => ({
    "X-User-Data": btoa(JSON.stringify(user)),
    "X-Auth-Token": user!.token,
  });

  useEffect(() => {
    if (!open || !glosaId || !user) return;
    setLoading(true);
    setAcao(null);
    fetch(`/api/glosas/${glosaId}`, { headers: headers() })
      .then((r) => r.json())
      .then((d) => { if (d.success) setGlosa(d.data); })
      .catch(() => {})
      .finally(() => setLoading(false));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, glosaId]);

  const recarregar = async () => {
    if (!glosa) return;
    const r = await fetch(`/api/glosas/${glosa.id}`, { headers: headers() });
    const d = await r.json();
    if (d.success) setGlosa(d.data);
  };

  const executarAcao = async (acaoKey: string, extra?: Record<string, unknown>) => {
    if (!user || !glosa) return;
    setActionLoading(true);
    try {
      const res = await fetch(`/api/glosas/${glosa.id}/recurso`, {
        method: "PATCH",
        headers: { ...headers(), "Content-Type": "application/json" },
        body: JSON.stringify({ acao: acaoKey, descricao, ...extra }),
      });
      const result = await res.json();
      if (!res.ok) throw new Error(result.error || "Erro ao executar ação");
      toast({ title: "Ação executada com sucesso!" });
      setAcao(null);
      setDescricao("");
      setValorParcial("");
      onAtualizada();
      // Recarregar glosa
      const r2 = await fetch(`/api/glosas/${glosa.id}`, { headers: headers() });
      const d2 = await r2.json();
      if (d2.success) setGlosa(d2.data);
    } catch (err) {
      toast({ title: "Erro", description: err instanceof Error ? err.message : "Tente novamente", variant: "destructive" });
    } finally {
      setActionLoading(false);
    }
  };

  if (!glosa && !loading) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader className="text-left">
          <DialogTitle className="flex flex-wrap items-center gap-2 text-[1.3rem]">
            Detalhes da Glosa
            {glosa && (
              <StatusPill tom={TOM_STATUS[glosa.status as StatusGlosa] ?? "neutral"} ponto>
                {STATUS_GLOSA_LABEL[glosa.status as StatusGlosa]}
              </StatusPill>
            )}
            {glosa?.status === "PENDENTE" && glosa.dias_para_prazo !== null && <PillPrazo dias={glosa.dias_para_prazo} />}
          </DialogTitle>
        </DialogHeader>

        {loading && <Carregando texto="Carregando glosa..." className="py-10" />}

        {glosa && !loading && (
          <div className="space-y-5">
            {/* Paciente */}
            <div className="flex items-center gap-3 rounded-2xl bg-surface-muted p-4">
              <PersonAvatar nome={glosa.paciente.nome} tamanho={44} />
              <div className="min-w-0">
                <p className={glosa.paciente_identificado ? "truncate font-semibold text-ink" : "truncate font-semibold text-ink-3"}>{glosa.paciente.nome}</p>
                <p className="text-xs text-ink-3">
                  {glosa.sem_vinculo && glosa.paciente_identificado ? "Paciente provável (pela carteirinha)" : "Paciente"}
                </p>
              </div>
            </div>

            {glosa.sem_vinculo && (
              <VincularAtendimento
                glosaId={glosa.id}
                pacienteInicialId={glosa.paciente_identificado ? glosa.paciente.id : null}
                onVinculado={() => { recarregar(); onAtualizada(); }}
              />
            )}

            {/* Atendimento */}
            <div className="rounded-2xl border border-hairline px-4 py-3">
              <LinhaDado rotulo="Data do atendimento"><span className="tabular">{fmtDt(glosa.data_atendimento)}</span></LinhaDado>
              <LinhaDado rotulo="Profissional">{glosa.profissional?.nome}</LinhaDado>
              <LinhaDado rotulo="Procedimento">{glosa.procedimento?.nome}</LinhaDado>
              <LinhaDado rotulo="Convênio">
                {glosa.convenio && <span className="text-brand">{glosa.convenio.nome}</span>}
              </LinhaDado>
              {glosa.guia && (
                <>
                  <LinhaDado rotulo="Operadora">{glosa.guia.operadora_nome}</LinhaDado>
                  <LinhaDado rotulo="Carteirinha"><span className="tabular">{glosa.guia.numero_carteira}</span></LinhaDado>
                  <LinhaDado rotulo="Senha / Guia">
                    <span className="tabular">{[glosa.guia.senha, glosa.guia.numero_guia_prestador].filter(Boolean).join(" · ")}</span>
                  </LinhaDado>
                </>
              )}
              <LinhaDado rotulo="Prazo para recurso">
                {glosa.prazo_recurso && <span className="tabular">{fmtDia(glosa.prazo_recurso)}</span>}
              </LinhaDado>
            </div>

            {/* Valores */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-2xl bg-surface-muted p-3 text-center">
                <p className="text-xs text-ink-3">Cobrado</p>
                <p className="tabular mt-1 text-[1.05rem] font-semibold text-ink">{formatBRL(glosa.valor_cobrado)}</p>
              </div>
              <div className="rounded-2xl bg-danger-soft p-3 text-center">
                <p className="text-xs text-danger-ink">Glosado</p>
                <p className="tabular mt-1 text-[1.05rem] font-semibold text-danger-ink">{formatBRL(glosa.valor_glosado)}</p>
              </div>
              <div className="rounded-2xl bg-success-soft p-3 text-center">
                <p className="text-xs text-success-ink">Recuperado</p>
                <p className="tabular mt-1 text-[1.05rem] font-semibold text-success-ink">
                  {glosa.valor_recuperado !== null ? formatBRL(glosa.valor_recuperado) : formatBRL(0)}
                </p>
              </div>
            </div>

            {/* Categoria + motivo */}
            <div className="space-y-2.5 text-sm">
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-ink-3">Categoria:</span>
                <span className="font-medium text-ink">{CATEGORIA_GLOSA_LABEL[glosa.categoria]}</span>
                {glosa.codigo_glosa && <span className="tabular text-xs text-ink-4">({glosa.codigo_glosa})</span>}
              </p>
              <div className="rounded-2xl bg-surface-muted px-4 py-3">
                <p className="mb-1 text-xs text-ink-3">Motivo da glosa:</p>
                <p className="text-ink">{glosa.motivo}</p>
              </div>
              {glosa.observacoes && (
                <div className="rounded-2xl bg-surface-muted px-4 py-3">
                  <p className="mb-1 text-xs text-ink-3">Observações:</p>
                  <p className="text-ink">{glosa.observacoes}</p>
                </div>
              )}
            </div>

            {/* Processo de recurso */}
            <section className="space-y-3 border-t border-hairline pt-5">
              <h3 className="text-[0.95rem] font-semibold text-ink">Processo de Recurso</h3>

              {glosa.status === "PENDENTE" && !acao && (
                <div className="flex flex-wrap gap-2">
                  <ActionButton variant="secondary" size="sm" className="text-brand" onClick={() => setAcao("interpor")}>
                    <ArrowRight />
                    Interpor Recurso
                  </ActionButton>
                  <ActionButton variant="secondary" size="sm" onClick={() => setAcao("acatar")}>
                    <XCircle />
                    Acatar Glosa
                  </ActionButton>
                </div>
              )}

              {glosa.status === "EM_RECURSO" && !acao && (
                <div className="flex flex-wrap gap-2">
                  <ActionButton size="sm" className="bg-success text-white hover:bg-success/90" onClick={() => executarAcao("recuperada", {})} disabled={actionLoading}>
                    <CheckCircle2 />
                    Recuperado Integral
                  </ActionButton>
                  <ActionButton variant="secondary" size="sm" className="text-success-ink" onClick={() => setAcao("resultado")}>
                    <CheckCircle2 />
                    Recuperado Parcial
                  </ActionButton>
                  <ActionButton variant="danger" size="sm" onClick={() => executarAcao("negada", {})} disabled={actionLoading}>
                    <XCircle />
                    Recurso Negado
                  </ActionButton>
                </div>
              )}

              {!["PENDENTE", "EM_RECURSO"].includes(glosa.status) && !acao && (
                <p className="text-sm text-ink-3">Processo encerrado — sem ações pendentes.</p>
              )}

              {acao === "interpor" && (
                <div className="space-y-2.5 rounded-2xl bg-surface-muted p-4">
                  <p className="text-sm font-medium text-brand">Interpor Recurso</p>
                  <Textarea placeholder="Argumentação para o recurso..." value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={3} />
                  <div className="flex gap-2">
                    <ActionButton size="sm" onClick={() => executarAcao("interpor")} disabled={actionLoading}>
                      {actionLoading && <Loader2 className="animate-spin" />}
                      Confirmar
                    </ActionButton>
                    <ActionButton variant="secondary" size="sm" onClick={() => setAcao(null)}>Cancelar</ActionButton>
                  </div>
                </div>
              )}

              {acao === "resultado" && (
                <div className="space-y-2.5 rounded-2xl bg-surface-muted p-4">
                  <p className="text-sm font-medium text-success-ink">Recuperação Parcial</p>
                  <Input type="number" step="0.01" min="0" placeholder="Valor recuperado (R$)" value={valorParcial} onChange={(e) => setValorParcial(e.target.value)} />
                  <Textarea placeholder="Observações sobre a resolução..." value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={2} />
                  <div className="flex gap-2">
                    <ActionButton size="sm" onClick={() => executarAcao("parcial", { valor_recuperado: Number(valorParcial) })} disabled={actionLoading || !valorParcial}>
                      {actionLoading && <Loader2 className="animate-spin" />}
                      Confirmar
                    </ActionButton>
                    <ActionButton variant="secondary" size="sm" onClick={() => setAcao(null)}>Cancelar</ActionButton>
                  </div>
                </div>
              )}

              {acao === "acatar" && (
                <div className="space-y-2.5 rounded-2xl bg-surface-muted p-4">
                  <p className="text-sm font-medium text-ink">Acatar a glosa</p>
                  <p className="text-xs text-ink-3">A perda de {formatBRL(glosa.valor_glosado)} será registrada sem recurso.</p>
                  <Textarea placeholder="Motivo de não recorrer (opcional)..." value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={2} />
                  <div className="flex gap-2">
                    <ActionButton variant="danger" size="sm" onClick={() => executarAcao("acatar")} disabled={actionLoading}>
                      {actionLoading && <Loader2 className="animate-spin" />}
                      Confirmar
                    </ActionButton>
                    <ActionButton variant="secondary" size="sm" onClick={() => setAcao(null)}>Cancelar</ActionButton>
                  </div>
                </div>
              )}
            </section>

            {/* Histórico — linha do tempo */}
            {glosa.historico && glosa.historico.length > 0 && (
              <section className="space-y-3 border-t border-hairline pt-5">
                <h3 className="text-[0.95rem] font-semibold text-ink">Histórico</h3>
                <ol>
                  {glosa.historico.map((h, i) => (
                    <li key={h.id} className="relative flex gap-3 pb-4 last:pb-0">
                      {i < glosa.historico!.length - 1 && (
                        <span className="absolute top-8 bottom-0 left-[0.9rem] w-px bg-hairline" aria-hidden />
                      )}
                      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-soft text-brand">
                        <Clock className="size-3.5" />
                      </span>
                      <div className="min-w-0 space-y-1 pt-0.5 text-sm">
                        <p className="font-semibold text-ink">{h.titulo}</p>
                        {h.status_anterior && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StatusPill tom={TOM_STATUS[h.status_anterior] ?? "neutral"}>{STATUS_GLOSA_LABEL[h.status_anterior]}</StatusPill>
                            <ArrowRight className="size-3 text-ink-4" />
                            <StatusPill tom={TOM_STATUS[h.status_novo] ?? "neutral"}>{STATUS_GLOSA_LABEL[h.status_novo]}</StatusPill>
                          </div>
                        )}
                        {h.descricao && <p className="text-ink-2">{h.descricao}</p>}
                        <p className="tabular text-xs text-ink-3">
                          {h.usuario_nome} · {fmtDt(h.createdAt)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
