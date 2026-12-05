"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useAuth } from "@/hooks/useAuth";
import { useFilial } from "@/hooks/useFilial";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  Form, FormControl, FormField, FormItem, FormLabel, FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { SecaoIntegracaoSap } from "@/components/sap/secao-integracao-sap";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import { ColorPicker } from "@/components/ui/color-picker";
import { IconPicker } from "@/components/ui/icon-picker";
import { procedimentoSchema, type ProcedimentoFormData, type Procedimento, ESPECIALIDADES } from "@/types/procedimento";

interface ProcedimentoFormDialogProps {
  procedimento?: Procedimento | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function ProcedimentoFormDialog({ procedimento, open, onOpenChange, onSuccess }: ProcedimentoFormDialogProps) {
  const { user } = useAuth();
  const { filiais } = useFilial();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const isEditing = !!procedimento;

  const authHeaders = () => ({
    "X-User-Data": btoa(JSON.stringify(user)),
    "X-Auth-Token": user!.token,
    "Content-Type": "application/json",
  });

  const form = useForm<ProcedimentoFormData>({
    resolver: zodResolver(procedimentoSchema),
    defaultValues: {
      nome: "",
      codigo: "",
      codigo_externo: "",
      descricao: "",
      especialidade: null,
      requer_autorizacao: false,
      observacoes: "",
      cor: null,
      icone: null,
      duracao_padrao: undefined,
    },
  });

  // Reidrata o formulário só quando o diálogo abre ou troca de registro.
  // Depender do objeto faria o form.reset() disparar a cada refetch em segundo
  // plano (as telas têm polling de 60s), apagando o que o usuário digitou.
  const procedimentoId = procedimento?.id ?? null;
  useEffect(() => {
    if (!open) return;
    if (procedimento) {
      form.reset({
        nome: procedimento.nome,
        codigo: procedimento.codigo || "",
        codigo_externo: procedimento.codigo_externo || "",
        descricao: procedimento.descricao || "",
        especialidade: procedimento.especialidade || null,
        duracao_padrao: procedimento.duracao_padrao ?? undefined,
        requer_autorizacao: procedimento.requer_autorizacao,
        observacoes: procedimento.observacoes || "",
        cor: procedimento.cor || null,
        icone: procedimento.icone || null,
        filialId: procedimento.filialId ?? null,
      });
    } else {
      form.reset({
        nome: "", codigo: "", codigo_externo: "", descricao: "",
        especialidade: null, requer_autorizacao: false,
        duracao_padrao: undefined,
        observacoes: "", cor: null, icone: null, filialId: null,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, procedimentoId]);

  const onSubmit = async (data: ProcedimentoFormData) => {
    if (!user) return;
    setLoading(true);
    try {
      const url = "/api/procedimentos";
      const method = isEditing ? "PUT" : "POST";
      const body = isEditing ? { id: procedimento!.id, ...data } : data;

      const res = await fetch(url, { method, headers: authHeaders(), body: JSON.stringify(body) });
      const result = await res.json();

      if (!result.success) {
        toast({ title: isEditing ? "Erro ao atualizar" : "Erro ao criar", description: result.error, variant: "destructive" });
        return;
      }

      toast({ title: isEditing ? "Procedimento atualizado" : "Procedimento criado" });
      onOpenChange(false);
      onSuccess();
    } catch {
      toast({ title: "Erro inesperado", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Editar Procedimento" : "Novo Procedimento"}</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            {/* Identificação */}
            <div className="space-y-3">
              <p className="text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase">Identificação</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField control={form.control} name="nome" render={({ field }) => (
                  <FormItem className="col-span-2">
                    <FormLabel>Nome *</FormLabel>
                    <FormControl><Input placeholder="Ex: Sessão de Fonoaudiologia" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="codigo" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Código (TUSS)</FormLabel>
                    <FormControl><Input placeholder="Ex: 22.01.01.40-6" {...field} value={field.value ?? ""} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="especialidade" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Especialidade</FormLabel>
                    <Select onValueChange={(v) => field.onChange(v === "_none" ? null : v)} value={field.value ?? "_none"}>
                      <FormControl><SelectTrigger className="w-full"><SelectValue placeholder="Selecionar" /></SelectTrigger></FormControl>
                      <SelectContent>
                        <SelectItem value="_none">Nenhuma</SelectItem>
                        {ESPECIALIDADES.map((e) => <SelectItem key={e} value={e}>{e}</SelectItem>)}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="duracao_padrao" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Duração da Sessão (minutos) *</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        min={1}
                        max={600}
                        step={1}
                        placeholder="Ex: 45"
                        name={field.name}
                        ref={field.ref}
                        onBlur={field.onBlur}
                        value={field.value ?? ""}
                        onChange={(e) =>
                          field.onChange(e.target.value === "" ? undefined : Number(e.target.value))
                        }
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            </div>

            {/* Visual */}
            <div className="space-y-3">
              <p className="text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase">Identificação Visual</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <FormField control={form.control} name="cor" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Cor</FormLabel>
                    <FormControl><ColorPicker value={field.value ?? null} onChange={field.onChange} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="icone" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Ícone</FormLabel>
                    <FormControl><IconPicker value={field.value ?? null} onChange={field.onChange} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            </div>

            {/* Valores e duração foram removidos: o valor passou a ser definido por convênio
                (página de Convênios → aba Tabela de Valores). */}

            {/* Controle */}
            <div className="space-y-3">
              <p className="text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase">Controle</p>
              <FormField control={form.control} name="requer_autorizacao" render={({ field }) => (
                <FormItem className="flex items-center gap-3">
                  <FormControl><Switch checked={field.value ?? false} onCheckedChange={field.onChange} /></FormControl>
                  <FormLabel className="!mt-0">Requer autorização prévia</FormLabel>
                </FormItem>
              )} />
              <FormField control={form.control} name="descricao" render={({ field }) => (
                <FormItem>
                  <FormLabel>Descrição</FormLabel>
                  <FormControl><Textarea rows={2} placeholder="Descrição do procedimento..." {...field} value={field.value ?? ""} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="observacoes" render={({ field }) => (
                <FormItem>
                  <FormLabel>Observações internas</FormLabel>
                  <FormControl><Textarea rows={2} placeholder="Observações para uso interno..." {...field} value={field.value ?? ""} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </div>

            {filiais.length > 0 && (
              <div className="space-y-3">
                <p className="text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase">Filial</p>
                <FormField control={form.control} name="filialId" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Restringir à filial</FormLabel>
                    <Select onValueChange={(v) => field.onChange(v === "_global" ? null : v)} value={field.value ?? "_global"}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Todas as filiais (global)" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="_global">Todas as filiais (global)</SelectItem>
                        {filiais.map((f) => (
                          <SelectItem key={f.id} value={f.id}>
                            <span className="flex items-center gap-2">
                              <span className="inline-block w-2 h-2 rounded-full" style={{ backgroundColor: f.cor ?? '#6b7280' }} />
                              {f.nome}
                            </span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            )}

            {/* Integração SAP (Módulo 30) */}
            <SecaoIntegracaoSap descricao="Vai no centro de custo 2 (costingCode2) de cada linha do pedido. Não é o código TUSS.">
              <FormField control={form.control} name="codigo_externo" render={({ field }) => (
                <FormItem>
                  <FormLabel>Código SAP (centro de custo 2)</FormLabel>
                  <FormControl><Input placeholder="Ex.: SRV-ABA-30" maxLength={50} {...field} value={field.value ?? ""} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
            </SecaoIntegracaoSap>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
              <Button type="submit" disabled={loading}>
                {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                {isEditing ? "Salvar alterações" : "Criar procedimento"}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
