/* eslint-disable @typescript-eslint/no-unused-vars */
"use client";

import { useState, useEffect } from "react";
import { useForm, useFieldArray } from "react-hook-form";
import { useFilial } from "@/hooks/useFilial";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarIcon, Loader2, Edit, Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { SecaoIntegracaoSap } from "@/components/sap/secao-integracao-sap";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/useAuth";
import { formatCPF, formatPhone, formatCEP, isValidCPF, UF_OPTIONS } from "@/lib/masks";
import { buscarEnderecoPorCep } from "@/lib/viacep";

const PARENTESCO_OPTIONS = [
  { value: "PAI", label: "Pai" },
  { value: "MAE", label: "Mãe" },
  { value: "TUTOR_LEGAL", label: "Tutor Legal" },
  { value: "AVO", label: "Avô(ó)" },
  { value: "IRMAO", label: "Irmão(ã)" },
  { value: "OUTRO", label: "Outro" },
];

// Schema de validação
const pacienteSchema = z.object({
  nome: z
    .string()
    .min(2, "Nome deve ter pelo menos 2 caracteres")
    .max(100, "Nome muito longo"),
  nascimento: z.date({
    message: "Data de nascimento é obrigatória",
  }),
  sexo: z.enum(["MASCULINO", "FEMININO", "OUTRO", "PREFIRO_NAO_INFORMAR"], {
    message: "Sexo é obrigatório",
  }),
  cpf: z
    .string()
    .optional()
    .refine(
      (val) => !val || /^\d{11}$/.test(val.replace(/\D/g, "")),
      "CPF deve ter 11 dígitos"
    ),
  email: z.string().email("Email inválido").optional().or(z.literal("")),
  telefone: z.string().optional(),
  cep: z.string().optional(),
  logradouro: z.string().optional(),
  numero: z.string().optional(),
  complemento: z.string().optional(),
  bairro: z.string().optional(),
  cidade: z.string().optional(),
  estado: z.string().optional(),
  escolaridade: z.string().optional(),
  estado_civil: z.string().optional(),
  responsaveis: z
    .array(
      z.object({
        nome: z.string().min(2, "Nome do responsável é obrigatório"),
        telefone: z.string().optional(),
        parentesco: z.enum(["PAI", "MAE", "TUTOR_LEGAL", "AVO", "IRMAO", "OUTRO"], {
          message: "Parentesco é obrigatório",
        }),
        cpf: z
          .string()
          .optional()
          .refine((val) => !val || isValidCPF(val), "CPF inválido"),
        financeiro: z.boolean().optional(),
      })
    )
    .optional(),
  convenios: z
    .array(
      z.object({
        convenioId: z.string().min(1, "Selecione um convênio"),
        numero_carteirinha: z.string().optional(),
        principal: z.boolean().optional(),
      })
    )
    .optional(),
  profissionalId: z.string().optional(),
  cor_agenda: z.string().optional(),
  // Integração SAP (Módulo 30) — opcionais
  codigo_externo_1: z.string().max(50, "No máximo 50 caracteres").optional(),
  codigo_externo_2: z.string().max(50, "No máximo 50 caracteres").optional(),
});

type PacienteFormData = z.infer<typeof pacienteSchema>;

interface ConvenioOption {
  id: string;
  razao_social: string;
  nome_fantasia: string | null;
}

interface ProfissionalOption {
  id: string;
  name: string;
  especialidade: string;
}

interface ResponsavelData {
  id?: string;
  nome: string;
  telefone?: string | null;
  parentesco: string;
  cpf?: string | null;
  financeiro: boolean;
}

interface ConvenioVinculado {
  id?: string;
  convenioId: string;
  numero_carteirinha?: string | null;
  principal: boolean;
  convenio?: { id: string; razao_social: string; nome_fantasia: string | null };
}

interface Patient {
  id: string;
  name: string;
  cpf: string;
  birthDate: string;
  email?: string;
  phone?: string;
  address?: string;
  sexo?: string | null;
  cep?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  estado?: string | null;
  escolaridade?: string;
  estado_civil?: string;
  guardianName?: string;
  guardianPhone?: string;
  healthInsurance?: string;
  convenioId?: string | null;
  healthInsuranceNumber?: string;
  codigo_externo_1?: string | null;
  codigo_externo_2?: string | null;
  profissionalId?: string | null;
  profissional?: { id: string; nome: string; especialidade: string } | null;
  responsaveis?: ResponsavelData[];
  convenios?: ConvenioVinculado[];
  createdAt: string;
  updatedAt: string;
}

interface EditarPacienteFormProps {
  patient: Patient;
  onSuccess?: () => void;
}

export function EditarPacienteForm({
  patient,
  onSuccess,
}: EditarPacienteFormProps) {
  const { user, isAdmin } = useAuth();
  const { filialAtiva } = useFilial();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [convenios, setConvenios] = useState<ConvenioOption[]>([]);
  const [profissionais, setProfissionais] = useState<ProfissionalOption[]>([]);

  // Fallback: paciente antigo sem PacienteResponsavel, mas com guardianName legado
  const responsaveisIniciais =
    patient.responsaveis && patient.responsaveis.length > 0
      ? patient.responsaveis.map((r) => ({
          nome: r.nome,
          telefone: r.telefone || "",
          parentesco: r.parentesco as "PAI" | "MAE" | "TUTOR_LEGAL" | "AVO" | "IRMAO" | "OUTRO",
          cpf: r.cpf || "",
          financeiro: r.financeiro,
        }))
      : patient.guardianName
        ? [
            {
              nome: patient.guardianName,
              telefone: patient.guardianPhone || "",
              parentesco: "OUTRO" as const,
              cpf: "",
              financeiro: true,
            },
          ]
        : [];

  // Fallback: paciente antigo sem PacienteConvenio, mas com convenioId legado
  const conveniosIniciais =
    patient.convenios && patient.convenios.length > 0
      ? patient.convenios.map((c) => ({
          convenioId: c.convenioId,
          numero_carteirinha: c.numero_carteirinha || "",
          principal: c.principal,
        }))
      : patient.convenioId
        ? [
            {
              convenioId: patient.convenioId,
              numero_carteirinha: patient.healthInsuranceNumber || "",
              principal: true,
            },
          ]
        : [];

  const form = useForm<PacienteFormData>({
    resolver: zodResolver(pacienteSchema),
    defaultValues: {
      nome: patient.name,
      nascimento: new Date(patient.birthDate),
      sexo: (patient.sexo as PacienteFormData["sexo"]) || undefined,
      cpf: patient.cpf,
      email: patient.email || "",
      telefone: patient.phone || "",
      cep: patient.cep || "",
      logradouro: patient.logradouro || "",
      numero: patient.numero || "",
      complemento: patient.complemento || "",
      bairro: patient.bairro || "",
      cidade: patient.cidade || "",
      estado: patient.estado || "",
      escolaridade: patient.escolaridade || "",
      estado_civil: patient.estado_civil || "",
      responsaveis: responsaveisIniciais,
      convenios: conveniosIniciais,
      profissionalId: patient.profissionalId || "",
      cor_agenda: "#4ECDC4",
      codigo_externo_1: patient.codigo_externo_1 ?? "",
      codigo_externo_2: patient.codigo_externo_2 ?? "",
    },
  });

  const responsaveisArray = useFieldArray({ control: form.control, name: "responsaveis" });
  const conveniosArray = useFieldArray({ control: form.control, name: "convenios" });

  // Autopreencher endereço a partir do CEP (ViaCEP)
  const handleCepBlur = async (cep: string) => {
    const endereco = await buscarEnderecoPorCep(cep);
    if (endereco) {
      form.setValue("logradouro", endereco.logradouro);
      form.setValue("bairro", endereco.bairro);
      form.setValue("cidade", endereco.localidade);
      form.setValue("estado", endereco.uf);
    }
  };

  // Cores predefinidas para a agenda
  const coresAgenda = [
    { value: "#FF6B6B", label: "Vermelho", color: "#FF6B6B" },
    { value: "#4ECDC4", label: "Verde Água", color: "#4ECDC4" },
    { value: "#45B7D1", label: "Azul", color: "#45B7D1" },
    { value: "#9B59B6", label: "Roxo", color: "#9B59B6" },
    { value: "#F39C12", label: "Laranja", color: "#F39C12" },
    { value: "#E74C3C", label: "Vermelho Escuro", color: "#E74C3C" },
    { value: "#2ECC71", label: "Verde", color: "#2ECC71" },
    { value: "#3498DB", label: "Azul Claro", color: "#3498DB" },
  ];

  // Carregar convênios e profissionais ao abrir o dialog
  useEffect(() => {
    if (!open || !user) return;
    const headers = {
      "X-User-Data": btoa(JSON.stringify(user)),
      "X-Auth-Token": user.token,
    };
    fetch("/api/convenios", { headers })
      .then(r => r.json())
      .then(result => { if (result.success) setConvenios(result.data); })
      .catch(() => {});
    fetch("/api/terapeutas?atende=true", { headers })
      .then(r => r.json())
      .then(result => { if (result.success) setProfissionais(result.data); })
      .catch(() => {});
  }, [user, open]);

  const onSubmit = async (data: PacienteFormData) => {
    try {
      setLoading(true);

      if (!user) {
        throw new Error("Usuário não autenticado");
      }

      console.log("✏️ Editando dados do paciente:", data);

      // Preparar dados para a API
      const patientData = {
        id: patient.id,
        name: data.nome,
        cpf: data.cpf?.replace(/\D/g, ""),
        birthDate: data.nascimento.toISOString(),
        email: data.email || undefined,
        phone: data.telefone,
        sexo: data.sexo,
        cep: data.cep?.replace(/\D/g, "") || undefined,
        logradouro: data.logradouro,
        numero: data.numero,
        complemento: data.complemento,
        bairro: data.bairro,
        cidade: data.cidade,
        estado: data.estado,
        escolaridade: data.escolaridade || undefined,
        estado_civil: data.estado_civil || undefined,
        responsaveis: data.responsaveis,
        convenios: data.convenios,
        // Vazio = limpar o código no SAP
        codigo_externo_1: data.codigo_externo_1 || null,
        codigo_externo_2: data.codigo_externo_2 || null,
        profissionalId: data.profissionalId && data.profissionalId !== "_none" ? data.profissionalId : null,
        filialId: filialAtiva?.id ?? null,
      };

      // Preparar headers com dados do usuário
      const userDataEncoded = btoa(JSON.stringify(user));

      const response = await fetch("/api/pacientes", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "X-User-Data": userDataEncoded,
          "X-Auth-Token": user.token,
        },
        body: JSON.stringify(patientData),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Erro ao atualizar paciente");
      }

      console.log("✅ Paciente atualizado com sucesso:", result.data.name);

      // Fechar modal
      setOpen(false);

      // Callback de sucesso (recarregar lista)
      if (onSuccess) {
        onSuccess();
      }
    } catch (error) {
      console.error("❌ Erro ao atualizar paciente:", error);
      alert(
        error instanceof Error ? error.message : "Erro ao atualizar paciente"
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <Edit className="h-4 w-4" />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Editar Paciente</DialogTitle>
          <DialogDescription>
            Atualize as informações do paciente. Campos marcados com * são
            obrigatórios.
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            {/* Seção: Dados Pessoais */}
            <div className="space-y-4">
              <h3 className="text-lg font-semibold border-b pb-2">
                Dados Pessoais
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Nome */}
                <FormField
                  control={form.control}
                  name="nome"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Nome Completo *</FormLabel>
                      <FormControl>
                        <Input placeholder="Ex: João Silva Santos" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Data de Nascimento */}
                <FormField
                  control={form.control}
                  name="nascimento"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Data de Nascimento *</FormLabel>
                      <Popover>
                        <PopoverTrigger asChild>
                          <FormControl>
                            <Button
                              variant="outline"
                              className={cn(
                                "h-11 w-full justify-between rounded-xl border-hairline bg-surface-muted px-3.5 text-left font-normal text-ink shadow-none hover:bg-surface-sunken",
                                !field.value && "text-ink-4"
                              )}
                            >
                              {field.value ? (
                                format(field.value, "dd/MM/yyyy", {
                                  locale: ptBR,
                                })
                              ) : (
                                <span>Selecione a data</span>
                              )}
                              <CalendarIcon className="ml-auto h-4 w-4 opacity-50" />
                            </Button>
                          </FormControl>
                        </PopoverTrigger>
                        <PopoverContent className="w-auto p-0" align="start">
                          <Calendar
                            mode="single"
                            selected={field.value}
                            onSelect={field.onChange}
                            disabled={(date) =>
                              date > new Date() || date < new Date("1900-01-01")
                            }
                            initialFocus
                            locale={ptBR}
                          />
                        </PopoverContent>
                      </Popover>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Sexo */}
                <FormField
                  control={form.control}
                  name="sexo"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Sexo *</FormLabel>
                      <Select onValueChange={field.onChange} value={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione o sexo" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="MASCULINO">Masculino</SelectItem>
                          <SelectItem value="FEMININO">Feminino</SelectItem>
                          <SelectItem value="OUTRO">Outro</SelectItem>
                          <SelectItem value="PREFIRO_NAO_INFORMAR">Prefiro não informar</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* CPF */}
                <FormField
                  control={form.control}
                  name="cpf"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>CPF</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="000.000.000-00"
                          {...field}
                          onChange={(e) => {
                            const formatted = formatCPF(e.target.value);
                            field.onChange(formatted);
                          }}
                          maxLength={14}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Cor da Agenda */}
                <FormField
                  control={form.control}
                  name="cor_agenda"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Cor na Agenda</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        defaultValue={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione uma cor" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {coresAgenda.map((cor) => (
                            <SelectItem key={cor.value} value={cor.value}>
                              <div className="flex items-center gap-2">
                                <div
                                  className="w-4 h-4 rounded"
                                  style={{ backgroundColor: cor.color }}
                                />
                                {cor.label}
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Escolaridade */}
                <FormField
                  control={form.control}
                  name="escolaridade"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Escolaridade</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione a escolaridade" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="NAO_ALFABETIZADO">Não Alfabetizado</SelectItem>
                          <SelectItem value="FUNDAMENTAL_INCOMPLETO">Fundamental Incompleto</SelectItem>
                          <SelectItem value="FUNDAMENTAL_COMPLETO">Fundamental Completo</SelectItem>
                          <SelectItem value="MEDIO_INCOMPLETO">Médio Incompleto</SelectItem>
                          <SelectItem value="MEDIO_COMPLETO">Médio Completo</SelectItem>
                          <SelectItem value="SUPERIOR_INCOMPLETO">Superior Incompleto</SelectItem>
                          <SelectItem value="SUPERIOR_COMPLETO">Superior Completo</SelectItem>
                          <SelectItem value="POS_GRADUACAO">Pós-Graduação</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Estado Civil */}
                <FormField
                  control={form.control}
                  name="estado_civil"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Estado Civil</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione o estado civil" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="SOLTEIRO">Solteiro(a)</SelectItem>
                          <SelectItem value="CASADO">Casado(a)</SelectItem>
                          <SelectItem value="DIVORCIADO">Divorciado(a)</SelectItem>
                          <SelectItem value="VIUVO">Viúvo(a)</SelectItem>
                          <SelectItem value="UNIAO_ESTAVEL">União Estável</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </div>

            {/* Seção: Contato */}
            <div className="space-y-4">
              <h3 className="text-lg font-semibold border-b pb-2">
                Informações de Contato
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Email */}
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>E-mail</FormLabel>
                      <FormControl>
                        <Input
                          type="email"
                          placeholder="joao@email.com"
                          {...field}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                {/* Telefone */}
                <FormField
                  control={form.control}
                  name="telefone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Telefone</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="(11) 99999-9999"
                          {...field}
                          onChange={(e) => {
                            const formatted = formatPhone(e.target.value);
                            field.onChange(formatted);
                          }}
                          maxLength={15}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {/* Endereço */}
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <FormField
                    control={form.control}
                    name="cep"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>CEP</FormLabel>
                        <FormControl>
                          <Input
                            placeholder="00000-000"
                            {...field}
                            onChange={(e) => field.onChange(formatCEP(e.target.value))}
                            onBlur={(e) => {
                              field.onBlur();
                              handleCepBlur(e.target.value);
                            }}
                            maxLength={9}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="logradouro"
                    render={({ field }) => (
                      <FormItem className="md:col-span-2">
                        <FormLabel>Logradouro</FormLabel>
                        <FormControl>
                          <Input placeholder="Rua, Avenida..." {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <FormField
                    control={form.control}
                    name="numero"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Número</FormLabel>
                        <FormControl>
                          <Input placeholder="Ex: 123 ou S/N" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="complemento"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Complemento</FormLabel>
                        <FormControl>
                          <Input placeholder="Apto, bloco..." {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="bairro"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Bairro</FormLabel>
                        <FormControl>
                          <Input placeholder="Bairro" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <FormField
                    control={form.control}
                    name="cidade"
                    render={({ field }) => (
                      <FormItem className="md:col-span-2">
                        <FormLabel>Cidade</FormLabel>
                        <FormControl>
                          <Input placeholder="Cidade" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="estado"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Estado</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger>
                              <SelectValue placeholder="UF" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            {UF_OPTIONS.map((uf) => (
                              <SelectItem key={uf.value} value={uf.value}>
                                {uf.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              </div>
            </div>

            {/* Seção: Responsáveis */}
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="text-lg font-semibold">Responsáveis</h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    responsaveisArray.append({
                      nome: "",
                      telefone: "",
                      parentesco: "OUTRO",
                      cpf: "",
                      financeiro: responsaveisArray.fields.length === 0,
                    })
                  }
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Adicionar responsável
                </Button>
              </div>

              {responsaveisArray.fields.length === 0 && (
                <p className="text-sm text-muted-foreground italic">
                  Nenhum responsável adicionado.
                </p>
              )}

              {responsaveisArray.fields.map((item, index) => (
                <div key={item.id} className="rounded-2xl bg-surface-muted p-4 space-y-4 relative">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute top-2 right-2 h-7 w-7"
                    onClick={() => responsaveisArray.remove(index)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pr-8">
                    <FormField
                      control={form.control}
                      name={`responsaveis.${index}.nome`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Nome *</FormLabel>
                          <FormControl>
                            <Input placeholder="Nome do responsável" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name={`responsaveis.${index}.parentesco`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Parentesco *</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Selecione o parentesco" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {PARENTESCO_OPTIONS.map((p) => (
                                <SelectItem key={p.value} value={p.value}>
                                  {p.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pr-8">
                    <FormField
                      control={form.control}
                      name={`responsaveis.${index}.telefone`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Telefone</FormLabel>
                          <FormControl>
                            <Input
                              placeholder="(11) 99999-9999"
                              {...field}
                              onChange={(e) => field.onChange(formatPhone(e.target.value))}
                              maxLength={15}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name={`responsaveis.${index}.cpf`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>CPF</FormLabel>
                          <FormControl>
                            <Input
                              placeholder="000.000.000-00"
                              {...field}
                              onChange={(e) => field.onChange(formatCPF(e.target.value))}
                              maxLength={14}
                            />
                          </FormControl>
                          <FormDescription>Usado para emissão de NFe</FormDescription>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <FormField
                    control={form.control}
                    name={`responsaveis.${index}.financeiro`}
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2 space-y-0">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={(checked) => {
                              field.onChange(!!checked);
                              if (checked) {
                                responsaveisArray.fields.forEach((_, i) => {
                                  if (i !== index) form.setValue(`responsaveis.${i}.financeiro`, false);
                                });
                              }
                            }}
                          />
                        </FormControl>
                        <FormLabel className="!mt-0 cursor-pointer">Responsável financeiro</FormLabel>
                      </FormItem>
                    )}
                  />
                </div>
              ))}
            </div>

            {/* Seção: Terapeuta */}
            {isAdmin && (
              <div className="space-y-4">
                <h3 className="text-lg font-semibold border-b pb-2">
                  Terapeuta Responsável
                </h3>
                <FormField
                  control={form.control}
                  name="profissionalId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Terapeuta</FormLabel>
                      <Select
                        onValueChange={(v) => field.onChange(v === "_none" ? "" : v)}
                        value={field.value || "_none"}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione o terapeuta" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="_none">Não atribuído</SelectItem>
                          {profissionais.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.name} {p.especialidade ? `— ${p.especialidade}` : ""}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            )}

            {/* Seção: Convênios */}
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b pb-2">
                <h3 className="text-lg font-semibold">Convênios / Plano de Saúde</h3>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    conveniosArray.append({
                      convenioId: "",
                      numero_carteirinha: "",
                      principal: conveniosArray.fields.length === 0,
                    })
                  }
                >
                  <Plus className="h-4 w-4 mr-1" />
                  Adicionar convênio
                </Button>
              </div>

              {conveniosArray.fields.length === 0 && (
                <p className="text-sm text-muted-foreground italic">
                  Particular (sem convênio).
                </p>
              )}

              {conveniosArray.fields.map((item, index) => (
                <div key={item.id} className="rounded-2xl bg-surface-muted p-4 space-y-4 relative">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute top-2 right-2 h-7 w-7"
                    onClick={() => conveniosArray.remove(index)}
                  >
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pr-8">
                    <FormField
                      control={form.control}
                      name={`convenios.${index}.convenioId`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Convênio *</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue placeholder="Selecione o convênio" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              {convenios.map((c) => (
                                <SelectItem key={c.id} value={c.id}>
                                  {c.nome_fantasia || c.razao_social}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name={`convenios.${index}.numero_carteirinha`}
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Número da Carteirinha</FormLabel>
                          <FormControl>
                            <Input placeholder="Número do convênio" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <FormField
                    control={form.control}
                    name={`convenios.${index}.principal`}
                    render={({ field }) => (
                      <FormItem className="flex items-center gap-2 space-y-0">
                        <FormControl>
                          <Checkbox
                            checked={field.value}
                            onCheckedChange={(checked) => {
                              field.onChange(!!checked);
                              if (checked) {
                                conveniosArray.fields.forEach((_, i) => {
                                  if (i !== index) form.setValue(`convenios.${i}.principal`, false);
                                });
                              }
                            }}
                          />
                        </FormControl>
                        <FormLabel className="!mt-0 cursor-pointer">Convênio principal</FormLabel>
                      </FormItem>
                    )}
                  />
                </div>
              ))}
            </div>

            {/* Integração SAP (Módulo 30) */}
            <SecaoIntegracaoSap descricao="Usados quando o atendimento é particular. Externo 1 identifica o paciente como cliente no SAP (cardCode); Externo 2 é o centro de custo (costingCode).">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="codigo_externo_1"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Código Externo 1</FormLabel>
                      <FormControl>
                        <Input placeholder="Ex.: C000123" maxLength={50} {...field} value={field.value ?? ""} />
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

            {/* Botões */}
            <div className="flex justify-end gap-2 pt-4 border-t">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
                disabled={loading}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={loading}>
                {loading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Salvando...
                  </>
                ) : (
                  "Salvar Alterações"
                )}
              </Button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
