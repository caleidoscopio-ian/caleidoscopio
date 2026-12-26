"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, FlaskConical, Loader2, Send, XCircle } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { ActionButton, Carregando, StatusPill } from "@/components/kit";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DiagnosticoSapView } from "@/components/sap/diagnostico-sap";
import { apiPost } from "@/lib/api";
import { formatBRL } from "@/lib/preco-procedimento";
import {
  FORMAS_PAGAMENTO_SAP,
  ROTULO_FORMA_PAGAMENTO,
  contaDoPedido,
  formaPedeConta,
  payloadComPagamento,
  type ContaParaPedido,
  type FormaPagamentoSap,
  type PedidoMontado,
} from "@/lib/sap/montar-pedidos";
import type { RespostaTesteSap } from "@/types/financeiro";

interface Props {
  /** teste: homologação, não grava nada · real: grava o envio e exige integração ativa */
  modo: "teste" | "real";
  open: boolean;
  onOpenChange: (o: boolean) => void;
  tipo: "PV" | "PC";
  ids: string[];
  /** chamado ao fechar depois de um envio real (para recarregar a tabela) */
  onEnviado?: () => void;
}

const NOME = { PV: "Pedido de Venda", PC: "Pedido de Compra" } as const;

/**
 * Evidência do envio para guardar ou repassar: uma linha por atendimento, com
 * o pedido em que foi (ou o motivo de não ter ido). `;` e BOM por causa do
 * Excel pt-BR, como nas outras exportações.
 */
function baixarRelatorio(envio: RespostaTesteSap, tipo: "PV" | "PC", real: boolean) {
  const cel = (v: string | number | null | undefined) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const linhas: string[] = [
    ["Pedido", "Parceiro", "cardCode", "Situação", "docNum", "Atendimento", "Valor", "Mensagem"].map(cel).join(";"),
  ];
  for (const r of envio.resultados ?? []) {
    const situacao = r.ok ? "Criado" : r.incerto ? "Verificar no SAP" : "Erro";
    for (const l of r.linhas ?? [{ agendamentoId: "", descricao: "", valor: r.total }]) {
      linhas.push(
        [r.referencia ?? "(teste)", r.parceiro, r.cardCode, situacao, r.docNum, l.descricao, l.valor.toFixed(2).replace(".", ","), r.mensagem]
          .map(cel).join(";")
      );
    }
  }
  const enviados = (envio.resultados ?? []).length;
  for (const p of (envio.pedidos ?? []).slice(enviados)) {
    for (const l of p.linhas) {
      linhas.push(
        ["", p.parceiro, p.cardCode, "Não enviado", "", l.descricao, l.valor.toFixed(2).replace(".", ","), "O envio parou antes deste pedido"]
          .map(cel).join(";")
      );
    }
  }
  for (const r of envio.recusados ?? []) {
    linhas.push(["", "", "", "Não entrou", "", r.descricao, "", r.motivos.join(" | ")].map(cel).join(";"));
  }
  const agora = new Date();
  const carimbo = `${agora.getFullYear()}${String(agora.getMonth() + 1).padStart(2, "0")}${String(agora.getDate()).padStart(2, "0")}-${String(agora.getHours()).padStart(2, "0")}${String(agora.getMinutes()).padStart(2, "0")}`;
  const blob = new Blob(["﻿" + linhas.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `envio-sap-${real ? "" : "teste-"}${tipo.toLowerCase()}-${carimbo}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
/** Título do envio real; o PV já diz "Pedido de Venda", sem repetir o nome do documento. */
const TITULO_ENVIO = { PV: "Gerar Pedido de Venda no SAP", PC: "Gerar Repasse — Pedido de Compra no SAP" } as const;
const MICRO = "text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase";

/** "Conta Clínica · Itaú · Ag. 7199 · CC 01933-7" (+ filial, se o pedido junta mais de uma) */
const rotuloConta = (c: ContaParaPedido, p: PedidoMontado) =>
  `${c.nome_conta} · ${c.banco} · Ag. ${c.agencia} · CC ${c.conta}${p.filiais.length > 1 ? ` (${c.filial})` : ""}`;

/**
 * Prévia e envio ao SAP. Abre SEMPRE na prévia: o JSON de cada pedido, o que
 * foi recusado e por quê. Só envia no clique.
 */
export function EnvioSapDialog({ modo, open, onOpenChange, tipo, ids, onEnviado }: Props) {
  const real = modo === "real";
  const endpoint = real ? "/api/financeiro/sap/pedidos" : "/api/financeiro/sap/teste";
  const [previa, setPrevia] = useState<RespostaTesteSap | null>(null);
  const [envio, setEnvio] = useState<RespostaTesteSap | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  // Pedido de Venda (26/12/2026): forma e data valem para o lote; conta é por pedido
  const pv = tipo === "PV";
  const [forma, setForma] = useState<FormaPagamentoSap | "">("");
  const [dataRecebimento, setDataRecebimento] = useState("");
  const [contasEscolhidas, setContasEscolhidas] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    let ativo = true;
    setPrevia(null);
    setEnvio(null);
    setErro(null);
    setForma("");
    setDataRecebimento("");
    setContasEscolhidas({});
    apiPost(endpoint, { tipo, ids })
      .then((r) => r.json())
      .then((d: RespostaTesteSap) => {
        if (!ativo) return;
        if (d.success) setPrevia(d);
        else setErro(d.error ?? "Não foi possível montar a prévia");
      })
      .catch(() => ativo && setErro("Não foi possível montar a prévia"));
    return () => {
      ativo = false;
    };
  }, [open, tipo, ids, endpoint]);

  const enviar = async () => {
    setEnviando(true);
    setErro(null);
    try {
      const pagamento = pv ? { forma, dataRecebimento, contas: contasEscolhidas } : undefined;
      const r = await apiPost(endpoint, { tipo, ids, enviar: true, pagamento });
      const d: RespostaTesteSap = await r.json();
      if (!d.success) setErro(d.error ?? "Não foi possível enviar");
      else setEnvio(d);
    } catch {
      setErro("Não foi possível enviar");
    } finally {
      setEnviando(false);
    }
  };

  const fechar = (o: boolean) => {
    if (enviando) return;
    if (!o && real && envio) onEnviado?.();
    onOpenChange(o);
  };

  const res = envio?.resultados ?? [];
  const soma = (rs: typeof res) => rs.reduce((s, r) => s + r.atendimentos, 0);
  const resumo = {
    criados: res.filter((r) => r.ok).length,
    atendCriados: soma(res.filter((r) => r.ok)),
    erros: res.filter((r) => !r.ok && !r.incerto).length,
    atendErros: soma(res.filter((r) => !r.ok && !r.incerto)),
    incertos: res.filter((r) => r.incerto).length,
    atendIncertos: soma(res.filter((r) => r.incerto)),
    fora:
      (envio?.recusados?.length ?? 0) +
      (envio?.pedidos ?? []).slice(res.length).reduce((s, p) => s + p.atendimentos.length, 0),
  };

  const pedidos = previa?.pedidos ?? [];
  const homologacao = previa?.ambiente === "HOMOLOGACAO";
  const liberado = real ? previa?.ativo === true : homologacao;
  const pedeConta = forma !== "" && formaPedeConta(forma);
  const contaDe = (p: PedidoMontado) => (pedeConta ? contaDoPedido(p, contasEscolhidas) : null);
  const pagamentoOk = !pv || (forma !== "" && dataRecebimento !== "" && (!pedeConta || pedidos.every((p) => contaDe(p))));
  const podeEnviar =
    !!previa && liberado && (previa.bloqueios?.length ?? 0) === 0 && pedidos.length > 0 && !envio && pagamentoOk;
  /** JSON mostrado na prévia: no PV, já com o que foi escolhido no modal */
  const payloadDe = (p: PedidoMontado) =>
    pv && forma !== "" && dataRecebimento !== "" ? payloadComPagamento(p.payload, forma, dataRecebimento, contaDe(p)) : p.payload;

  return (
    <Dialog open={open} onOpenChange={fechar}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {real ? <Send className="size-5 text-brand" /> : <FlaskConical className="size-5 text-brand" />}
            {real ? TITULO_ENVIO[tipo] : `Teste de ${NOME[tipo]} no SAP`}
          </DialogTitle>
          <DialogDescription>
            {ids.length} {ids.length === 1 ? "atendimento selecionado" : "atendimentos selecionados"}.{" "}
            {real
              ? `Cada pedido fica registrado no atendimento, com o número do envio e o docNum do SAP${previa ? ` (ambiente: ${homologacao ? "homologação" : "PRODUÇÃO"})` : ""}.`
              : "O teste não grava nada no atendimento — o número do pedido aparece só aqui."}
          </DialogDescription>
        </DialogHeader>

        {erro && <p className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">{erro}</p>}

        {!previa && !erro && <Carregando texto="Montando a prévia..." className="py-10" />}

        {previa && !envio && (
          <div className="space-y-4">
            {real && !previa.ativo && (
              <p className="flex items-start gap-2 rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                A integração está desligada. Ligue &quot;Integração ativa&quot; em Configurações › Integração SAP para enviar.
              </p>
            )}
            {!real && !homologacao && (
              <p className="flex items-start gap-2 rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                O ambiente em uso é Produção. O envio de teste só é feito em Homologação (Configurações).
              </p>
            )}
            {real && previa.ativo && !homologacao && (
              <p className="flex items-start gap-2 rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning-ink">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                Ambiente de PRODUÇÃO: estes pedidos viram documentos reais no SAP.
              </p>
            )}
            {(previa.bloqueios?.length ?? 0) > 0 && (
              <div className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">
                <p className="font-semibold">Falta em Configurações:</p>
                <ul className="mt-1 list-disc pl-5">{previa.bloqueios!.map((b) => <li key={b}>{b}</li>)}</ul>
              </div>
            )}
            {(previa.avisos ?? []).map((a) => (
              <p key={a} className="flex items-start gap-2 rounded-2xl bg-warning-soft px-4 py-3 text-sm font-medium text-warning-ink">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                {a}
              </p>
            ))}
            {(previa.recusados?.length ?? 0) > 0 && (
              <div className="space-y-2 rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning-ink">
                <p className="font-semibold">
                  {previa.recusados!.length} {previa.recusados!.length === 1 ? "atendimento fica" : "atendimentos ficam"} fora:
                </p>
                <ul className="space-y-1.5">
                  {previa.recusados!.map((r) => (
                    <li key={r.agendamentoId}>
                      <span className="font-medium">{r.descricao}</span>
                      <ul className="list-disc pl-5">{r.motivos.map((m) => <li key={m}>{m}</li>)}</ul>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(previa.ignorados ?? 0) > 0 && (
              <p className="text-[0.8rem] text-ink-3">{previa.ignorados} selecionado(s) não encontrados ou não finalizados foram ignorados.</p>
            )}

            {pv && pedidos.length > 0 && (
              <div className="space-y-3">
                <p className={MICRO}>Pagamento{pedidos.length > 1 ? " — vale para todos os pedidos deste envio" : ""}</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="sap-forma-pagamento">Forma de pagamento</Label>
                    <Select value={forma} onValueChange={(v) => setForma(v as FormaPagamentoSap)}>
                      <SelectTrigger id="sap-forma-pagamento" className="w-full">
                        <SelectValue placeholder="Selecione" />
                      </SelectTrigger>
                      <SelectContent>
                        {FORMAS_PAGAMENTO_SAP.map((f) => (
                          <SelectItem key={f} value={f}>{ROTULO_FORMA_PAGAMENTO[f]}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="sap-data-recebimento">Data de recebimento</Label>
                    <Input
                      id="sap-data-recebimento"
                      type="date"
                      value={dataRecebimento}
                      onChange={(e) => setDataRecebimento(e.target.value)}
                    />
                  </div>
                </div>
                {forma === "CAIXA/DINHEIRO" && (
                  <p className="text-[0.78rem] text-ink-3">Caixa/Dinheiro: o pedido vai sem dados bancários.</p>
                )}
                {(forma === "" || dataRecebimento === "") && (
                  <p className="text-[0.78rem] text-ink-3">Escolha a forma de pagamento e a data de recebimento para enviar.</p>
                )}
              </div>
            )}

            {pedidos.length > 0 && (
              <div className="space-y-3">
                <p className={MICRO}>{pedidos.length === 1 ? "Pedido que será enviado" : `${pedidos.length} pedidos que serão enviados`}</p>
                {pedidos.map((p) => (
                  <div key={p.chave} className="space-y-2 rounded-2xl bg-surface-muted p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-ink">{p.parceiro}</p>
                        <p className="text-[0.78rem] text-ink-3">
                          cardCode <span className="tabular font-medium text-ink-2">{p.cardCode}</span> · BPL {p.bpl} ({p.filiais.join(", ")}) · {p.atendimentos.length}{" "}
                          {p.atendimentos.length === 1 ? "linha" : "linhas"}
                          {!real && <> · comments {p.payload.comments}</>}
                        </p>
                      </div>
                      <span className="tabular text-lg font-semibold text-ink">{formatBRL(p.total)}</span>
                    </div>
                    {pv && pedeConta && (
                      p.contas.length === 0 ? (
                        <p className="flex items-start gap-2 text-[0.8rem] text-danger-ink">
                          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                          {p.filiais.length > 1 ? "As filiais" : "A filial"} {p.filiais.join(", ")} não {p.filiais.length > 1 ? "têm" : "tem"} conta
                          bancária cadastrada. Cadastre em Filiais ou use Caixa/Dinheiro.
                        </p>
                      ) : p.contas.length === 1 ? (
                        <p className="text-[0.8rem] text-ink-2">
                          <span className="text-ink-3">Conta:</span> {rotuloConta(p.contas[0], p)}
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          <Label htmlFor={`sap-conta-${p.chave}`} className="text-[0.8rem]">Conta bancária</Label>
                          <Select
                            value={contasEscolhidas[p.chave] ?? ""}
                            onValueChange={(v) => setContasEscolhidas((atual) => ({ ...atual, [p.chave]: v }))}
                          >
                            <SelectTrigger id={`sap-conta-${p.chave}`} className="w-full bg-surface">
                              <SelectValue placeholder="Escolha a conta deste pedido" />
                            </SelectTrigger>
                            <SelectContent>
                              {p.contas.map((c) => (
                                <SelectItem key={c.id} value={c.id}>{rotuloConta(c, p)}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      )
                    )}
                    <details>
                      <summary className="cursor-pointer text-[0.8rem] font-medium text-brand">Ver JSON</summary>
                      <pre className="mt-2 max-h-[20rem] overflow-auto rounded-2xl bg-surface-sunken p-4 text-[0.75rem] leading-relaxed text-ink-2">
                        {JSON.stringify(payloadDe(p), null, 2)}
                      </pre>
                      {real && (
                        <p className="mt-1 text-[0.72rem] text-ink-3">
                          O campo comments recebe o número do envio na hora de enviar (ex.: CALEIDO-000001).
                        </p>
                      )}
                    </details>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {envio && (
          <div className="space-y-4">
            {!envio.erroLogin && (
              <div className="grid gap-3 sm:grid-cols-4">
                {[
                  { rotulo: "Criados no SAP", n: resumo.criados, atend: resumo.atendCriados, cor: "text-success-ink" },
                  { rotulo: "Com erro", n: resumo.erros, atend: resumo.atendErros, cor: "text-danger-ink" },
                  { rotulo: "Verificar no SAP", n: resumo.incertos, atend: resumo.atendIncertos, cor: "text-warning-ink" },
                  { rotulo: "Ficaram fora", n: resumo.fora, atend: null, cor: "text-ink-2" },
                ].map((c) => (
                  <div key={c.rotulo} className="rounded-2xl bg-surface-muted px-4 py-3">
                    <p className="text-[0.72rem] font-medium tracking-wide text-ink-4 uppercase">{c.rotulo}</p>
                    <p className={`tabular text-2xl font-bold ${c.cor}`}>{c.n}</p>
                    <p className="text-[0.72rem] text-ink-3">
                      {c.atend === null ? "atendimentos recusados ou não enviados" : `${c.n === 1 ? "pedido" : "pedidos"} · ${c.atend} atend.`}
                    </p>
                  </div>
                ))}
              </div>
            )}
            {envio.erroLogin && (
              <div className="space-y-3">
                <p className="rounded-2xl bg-danger-soft px-4 py-3 text-sm text-danger-ink">{envio.erroLogin} Nada foi enviado.</p>
                {envio.diagnosticoLogin && <DiagnosticoSapView diagnostico={envio.diagnosticoLogin} />}
              </div>
            )}
            {(envio.resultados ?? []).map((r) => (
              <div key={`${r.cardCode}-${r.bpl ?? ""}-${r.numero ?? ""}`} className="space-y-3 rounded-2xl bg-surface-muted p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold text-ink">{r.parceiro}</p>
                    <p className="text-[0.78rem] text-ink-3">
                      {r.referencia && <>{r.referencia} · </>}cardCode {r.cardCode}{r.bpl !== undefined && <> · BPL {r.bpl}</>} · {r.atendimentos}{" "}
                      {r.atendimentos === 1 ? "linha" : "linhas"} · {formatBRL(r.total)}
                    </p>
                  </div>
                  {r.ok ? (
                    <StatusPill tom="success" ponto>docNum {r.docNum}</StatusPill>
                  ) : r.incerto ? (
                    <StatusPill tom="warning" ponto>Verificar no SAP</StatusPill>
                  ) : (
                    <StatusPill tom="danger" ponto>Não criado</StatusPill>
                  )}
                </div>
                <p
                  className={
                    r.ok
                      ? "flex items-center gap-2 text-sm text-success-ink"
                      : r.incerto
                        ? "flex items-start gap-2 text-sm text-warning-ink"
                        : "flex items-start gap-2 text-sm text-danger-ink"
                  }
                >
                  {r.ok ? <CheckCircle2 className="size-4 shrink-0" /> : r.incerto ? <AlertTriangle className="mt-0.5 size-4 shrink-0" /> : <XCircle className="mt-0.5 size-4 shrink-0" />}
                  {r.mensagem}
                </p>
                {(r.linhas?.length ?? 0) > 0 && (
                  <ul className="divide-y divide-hairline rounded-xl bg-surface px-3 text-[0.78rem]">
                    {r.linhas!.map((l) => (
                      <li key={l.agendamentoId} className="flex items-center justify-between gap-3 py-1.5">
                        <span className="text-ink-2">{l.descricao}</span>
                        <span className="tabular font-medium text-ink">{formatBRL(l.valor)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                {r.diagnostico && (
                  <details open={!r.ok}>
                    <summary className="cursor-pointer text-[0.8rem] font-medium text-brand">Diagnóstico (enviado e recebido)</summary>
                    <div className="mt-2"><DiagnosticoSapView diagnostico={r.diagnostico} /></div>
                  </details>
                )}
              </div>
            ))}
            {(envio.recusados?.length ?? 0) > 0 && (
              <div className="space-y-2 rounded-2xl bg-warning-soft px-4 py-3 text-sm text-warning-ink">
                <p className="font-semibold">Não entraram no envio ({envio.recusados!.length}) — corrija e envie de novo:</p>
                <ul className="space-y-1.5">
                  {envio.recusados!.map((r) => (
                    <li key={r.agendamentoId}>
                      <span className="font-medium">{r.descricao}</span>
                      <ul className="list-disc pl-5">{r.motivos.map((m) => <li key={m}>{m}</li>)}</ul>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(envio.naoEnviados ?? 0) > 0 && !envio.erroLogin && (
              <p className="text-[0.8rem] text-warning-ink">
                {envio.naoEnviados} pedido(s) não foram enviados: o envio parou no primeiro pedido sem resposta, para não arriscar duplicar.
                Resolva-o e envie de novo os restantes.
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          {envio && (
            <ActionButton variant="secondary" onClick={() => baixarRelatorio(envio, tipo, real)}>
              <Download />
              Baixar relatório (CSV)
            </ActionButton>
          )}
          <ActionButton variant="secondary" onClick={() => fechar(false)} disabled={enviando}>
            {envio ? "Fechar" : "Cancelar"}
          </ActionButton>
          {!envio && (
            <ActionButton onClick={enviar} disabled={!podeEnviar || enviando}>
              {enviando ? <Loader2 className="animate-spin" /> : <Send />}
              {real
                ? pedidos.length > 1 ? `Enviar ${pedidos.length} pedidos ao SAP` : "Enviar ao SAP"
                : pedidos.length > 1 ? `Enviar ${pedidos.length} pedidos para homologação` : "Enviar para homologação"}
            </ActionButton>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
