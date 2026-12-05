"use client";

import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Loader2, LogIn, KeyRound } from "lucide-react";
import type { AgendamentoCheckIn } from "@/types/check-in";

interface CheckinSenhaDialogProps {
  agendamento: AgendamentoCheckIn | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (senha: string, numeroGuia: string, senhaNaoAplica: boolean) => Promise<void>;
}

/**
 * Check-in: a senha de autorização é obrigatória para QUALQUER paciente — é a
 * chave da conciliação de glosas. Quem não tem senha (particular, atendimento
 * sem autorização) marca "Senha não se aplica"; deixar em branco não fecha.
 */
export function CheckinSenhaDialog({ agendamento, open, onOpenChange, onConfirm }: CheckinSenhaDialogProps) {
  const [senha, setSenha] = useState("");
  const [numeroGuia, setNumeroGuia] = useState("");
  const [naoAplica, setNaoAplica] = useState(false);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const temConvenio = !!agendamento?.paciente?.convenioId;
  const convenioNome = agendamento?.paciente?.convenio
    ? (agendamento.paciente.convenio.nome_fantasia || agendamento.paciente.convenio.razao_social)
    : null;

  useEffect(() => {
    if (open) {
      setSenha(agendamento?.senha_autorizacao ?? "");
      setNumeroGuia(agendamento?.numero_guia ?? "");
      setNaoAplica(agendamento?.senha_nao_aplica === true);
      setErro(null);
    }
  }, [open, agendamento]);

  const handleConfirm = async () => {
    if (!naoAplica && !senha.trim()) {
      setErro('Informe a senha de autorização ou marque "Senha não se aplica".');
      return;
    }
    setLoading(true);
    try {
      await onConfirm(naoAplica ? "" : senha.trim(), numeroGuia.trim(), naoAplica);
      onOpenChange(false);
    } catch {
      // Erro já exibido via toast pelo handler; mantém o dialog aberto para correção
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LogIn className="h-5 w-5 text-primary" />
            Check-in do Paciente
          </DialogTitle>
          <DialogDescription>
            {agendamento?.paciente.nome}
            {convenioNome && (
              <Badge variant="outline" className="ml-2 text-xs text-brand border-brand">{convenioNome}</Badge>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="flex items-start gap-2 rounded-md border border-warning-soft bg-warning-soft px-3 py-2 text-xs text-warning-ink">
            <KeyRound className="mt-0.5 h-4 w-4 flex-shrink-0" />
            <span>
              {temConvenio
                ? "Paciente com convênio. A senha de autorização é usada para conciliar as glosas com o retorno do convênio."
                : "Paciente sem convênio cadastrado. Se for particular, marque \"Senha não se aplica\"."}
            </span>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="senha">
              Senha de Autorização {!naoAplica && <span className="text-danger-ink">*</span>}
            </Label>
            <Input
              id="senha"
              value={naoAplica ? "" : senha}
              onChange={(e) => { setSenha(e.target.value); setErro(null); }}
              placeholder={naoAplica ? "Não se aplica" : "Ex: JSA5LZ6"}
              disabled={naoAplica}
              aria-invalid={!!erro}
              autoFocus
              onKeyDown={(e) => { if (e.key === "Enter") handleConfirm(); }}
            />
            <label htmlFor="senha-nao-aplica" className="flex cursor-pointer items-center gap-2 pt-1 text-sm text-ink-2">
              <Checkbox
                id="senha-nao-aplica"
                checked={naoAplica}
                onCheckedChange={(v) => { setNaoAplica(v === true); setErro(null); }}
              />
              Senha não se aplica (particular ou atendimento sem autorização)
            </label>
            {erro && <p role="alert" className="text-xs text-danger-ink">{erro}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="guia">Número da Guia (opcional)</Label>
            <Input
              id="guia"
              value={numeroGuia}
              onChange={(e) => setNumeroGuia(e.target.value)}
              placeholder="Ex: 1640421337"
              onKeyDown={(e) => { if (e.key === "Enter") handleConfirm(); }}
            />
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>Cancelar</Button>
          <Button onClick={handleConfirm} disabled={loading} className="gap-2">
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            Confirmar Check-in
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
