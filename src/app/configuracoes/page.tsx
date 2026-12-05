"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileSearch,
  KeyRound,
  Link2,
  Loader2,
  PlugZap,
  Save,
  Search,
  Server,
  Settings,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import ProtectedRoute from "@/components/ProtectedRoute";
import { MainLayout } from "@/components/main-layout";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ActionButton, Carregando, PageHeader, Panel, Segmented, StatusPill } from "@/components/kit";
import { useAuth } from "@/hooks/useAuth";
import { usePermissions } from "@/hooks/usePermissions";
import { useToast } from "@/hooks/use-toast";
import { CONFIG_SAP_VAZIA, urlLoginSap, type ConfigSapPublica } from "@/lib/sap/config";
import type { DiagnosticoSap } from "@/lib/sap/cliente";
import { DiagnosticoSapView } from "@/components/sap/diagnostico-sap";

type Aba = "sap";

/** Estado do formulário: números como texto (inputs), senha só quando digitada */
interface Formulario {
  ativo: boolean;
  ambiente: ConfigSapPublica["ambiente"];
  url_homologacao: string;
  url_producao: string;
  tempo_limite_segundos: string;
  usuario: string;
  senha: string;
  bpl_padrao: string;
  projeto_padrao: string;
  item_padrao: string;
  item_pedido_compra: string;
  usage_convenio: string;
  usage_particular: string;
  vencimento_padrao_dias: string;
  agrupamento: ConfigSapPublica["agrupamento"];
  prefixo_referencia: string;
}

const paraFormulario = (c: ConfigSapPublica): Formulario => ({
  ativo: c.ativo,
  ambiente: c.ambiente,
  url_homologacao: c.url_homologacao ?? "",
  url_producao: c.url_producao ?? "",
  tempo_limite_segundos: String(c.tempo_limite_segundos),
  usuario: c.usuario ?? "",
  senha: "",
  bpl_padrao: c.bpl_padrao != null ? String(c.bpl_padrao) : "",
  projeto_padrao: c.projeto_padrao ?? "",
  item_padrao: c.item_padrao ?? "",
  item_pedido_compra: c.item_pedido_compra ?? "",
  usage_convenio: c.usage_convenio != null ? String(c.usage_convenio) : "",
  usage_particular: c.usage_particular != null ? String(c.usage_particular) : "",
  vencimento_padrao_dias: String(c.vencimento_padrao_dias),
  agrupamento: c.agrupamento,
  prefixo_referencia: c.prefixo_referencia,
});

/** Resposta de GET /api/configuracoes/sap/consultar */
interface ResultadoConsulta {
  ok: boolean;
  mensagem: string;
  docNum?: string;
  cancelado?: boolean | null;
  status?: string | null;
  diagnostico: DiagnosticoSap | null;
}

const fmtDataHora = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "";

function Campo({
  id,
  rotulo,
  dica,
  children,
}: {
  id: string;
  rotulo: string;
  dica?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{rotulo}</Label>
      {children}
      {dica && <p className="text-xs text-ink-3">{dica}</p>}
    </div>
  );
}

function ConfiguracoesConteudo() {
  const { user } = useAuth();
  const { can } = usePermissions();
  const { toast } = useToast();
  const podeEditar = can("configuracoes", "UPDATE");

  const [aba, setAba] = useState<Aba>("sap");
  const [config, setConfig] = useState<ConfigSapPublica>(CONFIG_SAP_VAZIA);
  const [form, setForm] = useState<Formulario>(paraFormulario(CONFIG_SAP_VAZIA));
  const [criptoOk, setCriptoOk] = useState(true);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [testando, setTestando] = useState(false);
  const [limparSenha, setLimparSenha] = useState(false);
  // Só da sessão atual: o que o último "Testar conexão" enviou e recebeu
  const [diagnostico, setDiagnostico] = useState<DiagnosticoSap | null>(null);
  // Ferramenta "Consultar pedido" (status no SAP)
  const [tipoConsulta, setTipoConsulta] = useState<"PV" | "PC">("PV");
  const [docNumConsulta, setDocNumConsulta] = useState("");
  const [consultando, setConsultando] = useState(false);
  const [consulta, setConsulta] = useState<ResultadoConsulta | null>(null);

  const headers = useCallback(
    () => ({ "Content-Type": "application/json", "X-User-Data": btoa(JSON.stringify(user)), "X-Auth-Token": user!.token }),
    [user]
  );

  const aplicar = (c: ConfigSapPublica, cripto: boolean) => {
    setConfig(c);
    setForm(paraFormulario(c));
    setCriptoOk(cripto);
    setLimparSenha(false);
  };

  useEffect(() => {
    if (!user) return;
    fetch("/api/configuracoes/sap", { headers: headers() })
      .then((r) => r.json())
      .then((d) => {
        if (d.success) aplicar(d.data, d.criptoDisponivel);
        else toast({ title: "Erro", description: d.error, variant: "destructive" });
      })
      .catch(() => toast({ title: "Erro ao carregar as configurações", variant: "destructive" }))
      .finally(() => setCarregando(false));
  }, [user, headers, toast]);

  const set = <K extends keyof Formulario>(k: K, v: Formulario[K]) => setForm((f) => ({ ...f, [k]: v }));

  // Alterações ainda não salvas: o teste usa a configuração SALVA
  const original = paraFormulario(config);
  const alterado = limparSenha || (Object.keys(form) as (keyof Formulario)[]).some((k) => form[k] !== original[k]);

  const salvar = async () => {
    setSalvando(true);
    try {
      const res = await fetch("/api/configuracoes/sap", {
        method: "PUT",
        headers: headers(),
        body: JSON.stringify({
          ...form,
          senha: form.senha || undefined,
          limparSenha: limparSenha || undefined,
        }),
      });
      const d = await res.json();
      if (!res.ok || !d.success) throw new Error(d.error || "Não foi possível salvar");
      aplicar(d.data, d.criptoDisponivel);
      toast({ title: "Configurações salvas" });
    } catch (e) {
      toast({ title: "Erro ao salvar", description: e instanceof Error ? e.message : "", variant: "destructive" });
    } finally {
      setSalvando(false);
    }
  };

  const testar = async () => {
    setTestando(true);
    try {
      const res = await fetch("/api/configuracoes/sap/testar", { method: "POST", headers: headers() });
      const d = await res.json();
      if (!res.ok || !d.success) throw new Error(d.error || "Não foi possível testar");
      setConfig(d.data);
      setDiagnostico(d.diagnostico ?? null);
      toast({
        title: d.ok ? "Conexão com o SAP funcionando" : "Falha na conexão com o SAP",
        description: d.mensagem,
        variant: d.ok ? undefined : "destructive",
      });
    } catch (e) {
      toast({ title: "Erro ao testar", description: e instanceof Error ? e.message : "", variant: "destructive" });
    } finally {
      setTestando(false);
    }
  };

  const consultar = async () => {
    setConsultando(true);
    setConsulta(null);
    try {
      const p = new URLSearchParams({ tipo: tipoConsulta, docNum: docNumConsulta.trim() });
      const res = await fetch(`/api/configuracoes/sap/consultar?${p}`, { headers: headers() });
      const d: ResultadoConsulta & { success: boolean; error?: string } = await res.json();
      if (!res.ok || !d.success) throw new Error(d.error || "Não foi possível consultar");
      setConsulta(d);
    } catch (e) {
      toast({ title: "Erro ao consultar", description: e instanceof Error ? e.message : "", variant: "destructive" });
    } finally {
      setConsultando(false);
    }
  };

  if (carregando) return <Carregando texto="Carregando configurações..." className="py-16" />;

  const desabilitado = !podeEditar || salvando;

  return (
    <div className="space-y-6">
      <Segmented<Aba>
        opcoes={[{ valor: "sap", rotulo: "Integração SAP", icone: <Link2 /> }]}
        valor={aba}
        onChange={setAba}
      />

      {!podeEditar && (
        <p className="rounded-2xl bg-surface-muted px-4 py-3 text-sm text-ink-3">
          Você pode ver estas configurações, mas não alterá-las.
        </p>
      )}

      {/* Situação */}
      <Panel
        icone={<PlugZap />}
        titulo="Integração com o SAP"
        subtitulo="Envio do faturamento (Pedido de Venda) e do repasse (Pedido de Compra) dos atendimentos"
        acoes={
          <StatusPill tom={config.ativo ? "success" : "neutral"} ponto>
            {config.ativo ? "Ativa" : "Inativa"}
          </StatusPill>
        }
      >
        <div className="grid gap-4 md:grid-cols-2">
          <label htmlFor="sap-ativo" className="flex items-center justify-between gap-4 rounded-2xl bg-surface-muted p-4">
            <span>
              <span className="block text-sm font-semibold text-ink">Integração ativa</span>
              <span className="block text-xs text-ink-3">Desligada, nenhum envio ao SAP é feito.</span>
            </span>
            <Switch id="sap-ativo" checked={form.ativo} onCheckedChange={(v) => set("ativo", v)} disabled={desabilitado} />
          </label>

          <div className="space-y-2 rounded-2xl bg-surface-muted p-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-semibold text-ink">Último teste de conexão</span>
              {config.ultimo_teste_ok === null ? (
                <StatusPill tom="neutral">Nunca testado</StatusPill>
              ) : config.ultimo_teste_ok ? (
                <StatusPill tom="success" ponto>Funcionando</StatusPill>
              ) : (
                <StatusPill tom="danger" ponto>Falhou</StatusPill>
              )}
            </div>
            {config.ultimo_teste_mensagem && (
              <p className="text-xs text-ink-2">
                {config.ultimo_teste_mensagem}
                {config.ultimo_teste_em && <span className="text-ink-4"> · {fmtDataHora(config.ultimo_teste_em)}</span>}
              </p>
            )}
            <ActionButton
              size="sm"
              variant="secondary"
              onClick={testar}
              disabled={!podeEditar || testando || alterado || !config.existe}
              title={alterado ? "Salve as alterações antes de testar" : undefined}
            >
              {testando ? <Loader2 className="animate-spin" /> : <PlugZap />}
              Testar conexão
            </ActionButton>
            {alterado && <p className="text-xs text-warning-ink">Salve as alterações para testar com elas.</p>}
          </div>
        </div>
      </Panel>

      {/* Consultar status de um pedido (base do "Gerar Conciliação") */}
      {podeEditar && (
        <Panel
          icone={<Search />}
          titulo="Consultar pedido no SAP"
          subtitulo="Busca o status de um Pedido de Venda ou de Compra pelo docNum, no ambiente em uso. Só leitura."
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label>Tipo</Label>
                <Segmented<"PV" | "PC">
                  opcoes={[
                    { valor: "PV", rotulo: "Pedido de Venda" },
                    { valor: "PC", rotulo: "Pedido de Compra" },
                  ]}
                  valor={tipoConsulta}
                  onChange={(v) => { setTipoConsulta(v); setConsulta(null); }}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sap-docnum">docNum</Label>
                <Input
                  id="sap-docnum"
                  inputMode="numeric"
                  className="w-40"
                  value={docNumConsulta}
                  onChange={(e) => setDocNumConsulta(e.target.value.replace(/\D/g, ""))}
                  onKeyDown={(e) => e.key === "Enter" && docNumConsulta && !consultando && consultar()}
                  placeholder="Ex.: 2185"
                />
              </div>
              <ActionButton
                size="sm"
                onClick={consultar}
                disabled={!docNumConsulta || consultando || !config.existe || alterado}
                title={alterado ? "Salve as alterações antes de consultar" : undefined}
              >
                {consultando ? <Loader2 className="animate-spin" /> : <Search />}
                Consultar
              </ActionButton>
            </div>

            {consulta && (
              <div className="space-y-3 rounded-2xl bg-surface-muted p-4">
                {consulta.ok ? (
                  <div className="flex flex-wrap items-center gap-2 text-sm text-ink">
                    <span className="font-semibold">
                      {tipoConsulta === "PV" ? "Pedido de Venda" : "Pedido de Compra"} {consulta.docNum}
                    </span>
                    <StatusPill tom="info" ponto>{consulta.status ?? "sem status"}</StatusPill>
                    {consulta.cancelado ? (
                      <StatusPill tom="danger" ponto>Cancelado</StatusPill>
                    ) : consulta.cancelado === false ? (
                      <StatusPill tom="success">Não cancelado</StatusPill>
                    ) : null}
                  </div>
                ) : (
                  <p className="flex items-start gap-2 text-sm text-danger-ink">
                    <XCircle className="mt-0.5 size-4 shrink-0" />
                    {consulta.mensagem}
                  </p>
                )}
                {consulta.diagnostico && (
                  <details>
                    <summary className="cursor-pointer text-[0.8rem] font-medium text-brand">Diagnóstico (enviado e recebido)</summary>
                    <div className="mt-2"><DiagnosticoSapView diagnostico={consulta.diagnostico} /></div>
                  </details>
                )}
              </div>
            )}
          </div>
        </Panel>
      )}

      {/* Diagnóstico do último teste (só desta sessão; senha e token mascarados) */}
      {diagnostico && (
        <Panel
          icone={<FileSearch />}
          titulo="Diagnóstico do teste"
          subtitulo="O que foi enviado ao SAP e o que ele respondeu. Senha e token aparecem mascarados."
        >
          <DiagnosticoSapView diagnostico={diagnostico} />
        </Panel>
      )}

      <div className="grid gap-6 xl:grid-cols-2">
        {/* Conexão */}
        <Panel icone={<Server />} titulo="Conexão" subtitulo="Endereços da API ServiceSAP">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Ambiente em uso</Label>
              <Segmented<Formulario["ambiente"]>
                opcoes={[
                  { valor: "HOMOLOGACAO", rotulo: "Homologação" },
                  { valor: "PRODUCAO", rotulo: "Produção" },
                ]}
                valor={form.ambiente}
                onChange={(v) => !desabilitado && set("ambiente", v)}
              />
              {form.ambiente === "PRODUCAO" && (
                <p className="text-xs text-warning-ink">Em produção, os pedidos enviados viram documentos reais no SAP.</p>
              )}
            </div>
            <Campo
              id="sap-url-h"
              rotulo="URL de homologação"
              dica={
                form.url_homologacao.trim()
                  ? `O teste chamará: ${urlLoginSap(form.url_homologacao)}`
                  : "Endereço base, terminando em /service-sap (sem /api nem /swagger)."
              }
            >
              <Input id="sap-url-h" type="url" value={form.url_homologacao} onChange={(e) => set("url_homologacao", e.target.value)} disabled={desabilitado} placeholder="https://.../service-sap" />
            </Campo>
            <Campo
              id="sap-url-p"
              rotulo="URL de produção"
              dica={form.url_producao.trim() ? `O teste chamará: ${urlLoginSap(form.url_producao)}` : undefined}
            >
              <Input id="sap-url-p" type="url" value={form.url_producao} onChange={(e) => set("url_producao", e.target.value)} disabled={desabilitado} placeholder="https://.../service-sap" />
            </Campo>
            <Campo id="sap-timeout" rotulo="Tempo limite das chamadas (segundos)" dica="Entre 5 e 120. Passado esse tempo, o envio fica como &quot;verificar no SAP&quot;.">
              <Input id="sap-timeout" inputMode="numeric" value={form.tempo_limite_segundos} onChange={(e) => set("tempo_limite_segundos", e.target.value)} disabled={desabilitado} className="w-32" />
            </Campo>
          </div>
        </Panel>

        {/* Credenciais */}
        <Panel icone={<KeyRound />} titulo="Credenciais" subtitulo="Usuário e senha fornecidos pela equipe do SAP">
          <div className="space-y-4">
            {!criptoOk && (
              <p className="flex items-start gap-2 rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning-ink">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                A chave de criptografia do servidor (CONFIG_SECRET_KEY) não está configurada. A senha não pode ser salva até isso ser feito.
              </p>
            )}
            <Campo id="sap-usuario" rotulo="Usuário">
              <Input id="sap-usuario" autoComplete="off" value={form.usuario} onChange={(e) => set("usuario", e.target.value)} disabled={desabilitado} />
            </Campo>
            <Campo
              id="sap-senha"
              rotulo="Senha"
              dica={
                config.senhaDefinida && !limparSenha
                  ? "Já existe uma senha salva (criptografada). Deixe em branco para mantê-la."
                  : "Guardada criptografada. Depois de salva, não é exibida de novo."
              }
            >
              <Input
                id="sap-senha"
                type="password"
                autoComplete="new-password"
                value={form.senha}
                onChange={(e) => { set("senha", e.target.value); setLimparSenha(false); }}
                disabled={desabilitado || !criptoOk}
                placeholder={config.senhaDefinida && !limparSenha ? "••••••••  (definida)" : ""}
              />
            </Campo>
            {config.senhaDefinida && podeEditar && (
              <ActionButton size="sm" variant="secondary" onClick={() => { setLimparSenha((v) => !v); set("senha", ""); }}>
                <XCircle />
                {limparSenha ? "Manter a senha salva" : "Remover a senha salva"}
              </ActionButton>
            )}
          </div>
        </Panel>
      </div>

      {/* Padrões */}
      <Panel
        icone={<SlidersHorizontal />}
        titulo="Padrões dos pedidos"
        subtitulo="Itens e utilização valem para todos os pedidos; o projeto padrão, só para unidades sem projeto no cadastro da filial. A Filial SAP (BPL) vem do cadastro de cada filial (Filiais). Os centros de custo vêm do convênio (ou paciente, se particular) e do procedimento."
      >
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {/* BPL saiu daqui (05/12/2026): vem da filial do atendimento. A coluna
              bpl_padrao segue no banco, sem uso, e o valor salvo vai e volta. */}
          <Campo id="sap-proj" rotulo="Projeto padrão" dica="projectCode, para unidades sem projeto no cadastro da filial. Vazio = null.">
            <Input id="sap-proj" maxLength={50} value={form.projeto_padrao} onChange={(e) => set("projeto_padrao", e.target.value)} disabled={desabilitado} />
          </Campo>
          <Campo id="sap-item" rotulo="Item PV (itemCode)" dica="Linhas do Pedido de Venda (faturamento).">
            <Input id="sap-item" maxLength={50} value={form.item_padrao} onChange={(e) => set("item_padrao", e.target.value)} disabled={desabilitado} />
          </Campo>
          <Campo id="sap-item-pc" rotulo="Item PC (itemCode)" dica="Linhas do Pedido de Compra (repasse).">
            <Input id="sap-item-pc" maxLength={50} value={form.item_pedido_compra} onChange={(e) => set("item_pedido_compra", e.target.value)} disabled={desabilitado} />
          </Campo>
          <Campo id="sap-usage-c" rotulo="Utilização — convênio" dica="usage do Pedido de Venda de convênio.">
            <Input id="sap-usage-c" inputMode="numeric" value={form.usage_convenio} onChange={(e) => set("usage_convenio", e.target.value)} disabled={desabilitado} />
          </Campo>
          <Campo id="sap-usage-p" rotulo="Utilização — particular" dica="usage do Pedido de Venda particular.">
            <Input id="sap-usage-p" inputMode="numeric" value={form.usage_particular} onChange={(e) => set("usage_particular", e.target.value)} disabled={desabilitado} />
          </Campo>
          <Campo id="sap-venc" rotulo="Vencimento padrão (dias)" dica="Convênio sem prazo de pagamento e particular.">
            <Input id="sap-venc" inputMode="numeric" value={form.vencimento_padrao_dias} onChange={(e) => set("vencimento_padrao_dias", e.target.value)} disabled={desabilitado} />
          </Campo>
          {/* Sem opção de agrupamento: a regra é fixa — um pedido por cardCode
              (convênio, paciente particular ou profissional), uma linha por
              atendimento (decisão de 05/12/2026). A coluna `agrupamento` segue
              no banco, sem uso, e o valor salvo vai e volta intacto. */}
          <Campo id="sap-prefixo" rotulo="Prefixo de referência" dica="Identifica a origem no campo comments do pedido.">
            <Input id="sap-prefixo" maxLength={20} value={form.prefixo_referencia} onChange={(e) => set("prefixo_referencia", e.target.value)} disabled={desabilitado} />
          </Campo>
        </div>
      </Panel>

      {/* Salvar */}
      {podeEditar && (
        <div className="sticky bottom-4 z-10 flex flex-col gap-3 rounded-3xl border border-rim bg-surface/95 px-5 py-4 shadow-card backdrop-blur sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-ink-3">
            {alterado ? (
              <span className="font-medium text-warning-ink">Há alterações não salvas.</span>
            ) : config.atualizado_por_nome ? (
              <>Última alteração por {config.atualizado_por_nome} em {fmtDataHora(config.updatedAt)}.</>
            ) : (
              "Nenhuma configuração salva ainda."
            )}
          </p>
          <div className="flex gap-2">
            {alterado && (
              <ActionButton variant="secondary" onClick={() => aplicar(config, criptoOk)} disabled={salvando}>
                Descartar
              </ActionButton>
            )}
            <ActionButton onClick={salvar} disabled={salvando || !alterado}>
              {salvando ? <Loader2 className="animate-spin" /> : alterado ? <Save /> : <CheckCircle2 />}
              {alterado ? "Salvar configurações" : "Salvo"}
            </ActionButton>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ConfiguracoesPage() {
  return (
    <ProtectedRoute requiredPermission={{ resource: "configuracoes", action: "VIEW" }}>
      <MainLayout>
        <div className="space-y-7">
          <PageHeader
            icone={<Settings />}
            titulo="Configurações"
            subtitulo="Integrações e padrões da clínica. Nada daqui fica fixo no código."
          />
          <ConfiguracoesConteudo />
        </div>
      </MainLayout>
    </ProtectedRoute>
  );
}
