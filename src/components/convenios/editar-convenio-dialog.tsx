/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useAuth } from "@/hooks/useAuth";
import { useFilial } from "@/hooks/useFilial";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { SecaoIntegracaoSap } from "@/components/sap/secao-integracao-sap";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import {
  convenioSchema,
  type ConvenioFormData,
  type Convenio,
  TIPO_CONVENIO_LABELS,
  STATUS_CONVENIO_LABELS,
} from "@/types/convenio";

interface EditarConvenioDialogProps {
  convenio: Convenio;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess: () => void;
}

export function EditarConvenioDialog({
  convenio,
  open,
  onOpenChange,
  onSuccess,
}: EditarConvenioDialogProps) {
  const { user } = useAuth();
  const { filiais } = useFilial();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);

  const form = useForm<ConvenioFormData>({
    resolver: zodResolver(convenioSchema) as any,
  });

  // Reidrata o formulário só quando o diálogo abre ou troca de registro.
  // Depender do objeto faria o form.reset() disparar a cada refetch em segundo
  // plano (as telas têm polling de 60s), apagando o que o usuário digitou.
  const convenioId = convenio?.id ?? null;
  useEffect(() => {
    if (!open) return;
    if (convenio) {
      form.reset({
        razao_social: convenio.razao_social,
        nome_fantasia: convenio.nome_fantasia || "",
        cnpj: convenio.cnpj,
        registro_ans: convenio.registro_ans || "",
        codigo_externo_1: convenio.codigo_externo_1 || "",
        codigo_externo_2: convenio.codigo_externo_2 || "",
        tipo: convenio.tipo,
        status: convenio.status,
        telefone: convenio.telefone || "",
        email: convenio.email || "",
        site: convenio.site || "",
        endereco: convenio.endereco || "",
        contato_nome: convenio.contato_nome || "",
        contato_telefone: convenio.contato_telefone || "",
        contato_email: convenio.contato_email || "",
        prazo_pagamento_dias: convenio.prazo_pagamento_dias ?? null,
        prazo_recurso_dias: convenio.prazo_recurso_dias ?? 30,
        dia_fechamento: convenio.dia_fechamento ?? null,
        dia_entrega_guias: convenio.dia_entrega_guias ?? null,
        percentual_repasse: convenio.percentual_repasse ?? null,
        observacoes: convenio.observacoes || "",
        filialId: convenio.filialId ?? null,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, convenioId]);

  const onSubmit = async (data: ConvenioFormData) => {
    if (!user) return;
    setLoading(true);
    try {
      const response = await fetch("/api/convenios", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": btoa(JSON.stringify(user)),
          "X-Auth-Token": user.token,
        },
        body: JSON.stringify({ id: convenio.id, ...data }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Erro ao atualizar convênio");
      }

      toast({ title: "Convênio atualizado com sucesso!" });
      onOpenChange(false);
      onSuccess();
    } catch (error) {
      toast({
        title: "Erro ao atualizar convênio",
        description: error instanceof Error ? error.message : "Erro inesperado",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Editar Convênio</DialogTitle>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            {/* Dados Básicos */}
            <div>
              <h3 className="mb-3 text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase">
                Dados Básicos
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="razao_social"
                  render={({ field }) => (
                    <FormItem className="md:col-span-2">
                      <FormLabel>Razão Social *</FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="nome_fantasia"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nome Fantasia</FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="cnpj"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>CNPJ *</FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="tipo"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Tipo *</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {Object.entries(TIPO_CONVENIO_LABELS).map(([value, label]) => (
                            <SelectItem key={value} value={value}>{label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="status"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Status</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {Object.entries(STATUS_CONVENIO_LABELS).map(([value, label]) => (
                            <SelectItem key={value} value={value}>{label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="registro_ans"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Registro ANS</FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            {/* Contato */}
            <div>
              <h3 className="mb-3 text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase">
                Contato
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="telefone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Telefone</FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>E-mail</FormLabel>
                      <FormControl>
                        <Input type="email" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="contato_nome"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nome do Contato</FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="contato_telefone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Telefone do Contato</FormLabel>
                      <FormControl>
                        <Input {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            {/* Config Financeira */}
            <div>
              <h3 className="mb-3 text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase">
                Configurações Financeiras
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <FormField
                  control={form.control}
                  name="prazo_pagamento_dias"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Prazo de Pagamento (dias)</FormLabel>
                      <FormControl>
                        <Input type="number" {...field} value={field.value ?? ''} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="prazo_recurso_dias"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Prazo de Recurso de Glosa (dias)</FormLabel>
                      <FormControl>
                        <Input type="number" min={1} max={365} placeholder="30" {...field} value={field.value ?? ''} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="dia_fechamento"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Dia de Fechamento</FormLabel>
                      <FormControl>
                        <Input type="number" min={1} max={31} {...field} value={field.value ?? ''} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="dia_entrega_guias"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Dia de Entrega de Guias</FormLabel>
                      <FormControl>
                        <Input type="number" min={1} max={31} {...field} value={field.value ?? ''} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            {filiais.length > 0 && (
              <FormField
                control={form.control}
                name="filialId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Filial</FormLabel>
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
                )}
              />
            )}

            <FormField
              control={form.control}
              name="observacoes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Observações</FormLabel>
                  <FormControl>
                    <Textarea className="resize-none" rows={3} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {/* Integração SAP (Módulo 30) */}
            <SecaoIntegracaoSap descricao="Externo 1 identifica o convênio como cliente no SAP (cardCode). Externo 2 é o centro de custo (costingCode) dos pedidos de convênio.">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="codigo_externo_1"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Código Externo 1</FormLabel>
                      <FormControl>
                        <Input placeholder="Ex.: C000045" maxLength={50} {...field} value={field.value ?? ""} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="codigo_externo_2"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Código Externo 2 (centro de custo)</FormLabel>
                      <FormControl>
                        <Input maxLength={50} {...field} value={field.value ?? ""} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </SecaoIntegracaoSap>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={loading}>
                {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                Salvar Alterações
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
