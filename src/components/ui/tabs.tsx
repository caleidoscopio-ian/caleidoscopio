"use client"

// AJUSTADO PARA O DESIGN V2 (Módulo 28) — `npx shadcn add tabs` apaga isto.
// Comparar com o git antes de aceitar uma versão nova.
//
// Mesmo desenho do `Segmented` do kit, conferido no clone do v2:
//
//   lista    inline-flex gap-0.5 rounded-full bg-surface-sunken p-1
//   gatilho  h-8 rounded-full px-3.5 text-[0.8rem] font-medium
//            ativo → bg-surface + sombra fina; inativo → text-ink-3
//
// Por que não trocar tudo por `Segmented`: estas são abas de verdade, com
// painel associado. O `Segmented` é um controle de filtro — tem
// `role="tablist"`, mas não liga aba e conteúdo por `aria-controls`. Mantendo
// o Radix, as 16 telas com abas ganham o visual do v2 sem perder acessibilidade
// e sem edição tela a tela.
//
// A única diferença visível para o `Segmented`: aqui o marcador **não desliza**
// (trocar de aba acende o fundo em vez de animar). O deslize depende de saber
// qual opção está ativa na hora de renderizar, e o Radix não expõe esse estado
// para quem monta a lista.

import * as React from "react"
import * as TabsPrimitive from "@radix-ui/react-tabs"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { cn } from "@/lib/utils"

function Tabs({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return (
    <TabsPrimitive.Root
      data-slot="tabs"
      className={cn("flex flex-col gap-4", className)}
      {...props}
    />
  )
}

/** Trilho das abas. Com muitas abas (o prontuário tem dez) o trilho rola na
 *  horizontal em vez de espremer os rótulos — `scrollbar-none` esconde a barra,
 *  como no v2.
 *
 *  Sem a barra, ninguém sabia que havia mais abas: numa tela de 1366px a
 *  "Tabela de Valores" ficava escondida depois de "Anexos" (29/12/2026). Por
 *  isso, quando sobra conteúdo de um lado, a borda daquele lado esmaece e
 *  aparece uma seta ‹ ›. Quando tudo cabe, nada muda. O esmaecido é máscara
 *  (não gradiente de cor), então funciona sobre qualquer fundo e no modo noite.
 *  As setas não entram no Tab: pelo teclado as setas ← → do Radix já trocam de
 *  aba, e a aba focada rola para a vista sozinha. */
function TabsList({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List>) {
  const trilho = React.useRef<HTMLDivElement>(null)
  const [sobra, setSobra] = React.useState({ esquerda: false, direita: false })

  const medir = React.useCallback(() => {
    const el = trilho.current
    if (!el) return
    const esquerda = el.scrollLeft > 1
    const direita = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
    setSobra((atual) =>
      atual.esquerda === esquerda && atual.direita === direita ? atual : { esquerda, direita }
    )
  }, [])

  React.useEffect(() => {
    const el = trilho.current
    if (!el) return
    // Abre com a aba ativa à vista (ex.: link direto para a última aba)
    const ativa = el.querySelector<HTMLElement>('[data-state="active"]')
    if (ativa) {
      const fim = ativa.offsetLeft + ativa.offsetWidth
      if (fim > el.clientWidth) el.scrollLeft = fim - el.clientWidth + 48
    }
    medir()
    const observador = new ResizeObserver(medir)
    observador.observe(el)
    if (el.firstElementChild) observador.observe(el.firstElementChild)
    return () => observador.disconnect()
  }, [medir])

  const rolar = (sentido: 1 | -1) => {
    const el = trilho.current
    if (!el) return
    const suave = !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    el.scrollBy({ left: sentido * el.clientWidth * 0.7, behavior: suave ? "smooth" : "auto" })
  }

  const borda = "3rem"
  const mascara =
    sobra.esquerda || sobra.direita
      ? `linear-gradient(to right, ${sobra.esquerda ? `transparent, #000 ${borda}` : "#000"}, ${
          sobra.direita ? `#000 calc(100% - ${borda}), transparent` : "#000"
        })`
      : undefined

  return (
    <div className="relative -mx-1 max-w-full">
      <div
        ref={trilho}
        onScroll={medir}
        className="scrollbar-none overflow-x-auto px-1 py-0.5"
        style={mascara ? { maskImage: mascara, WebkitMaskImage: mascara } : undefined}
      >
        <TabsPrimitive.List
          data-slot="tabs-list"
          className={cn(
            "inline-flex w-max items-center gap-0.5 rounded-full bg-surface-sunken p-1",
            className
          )}
          {...props}
        />
      </div>
      {sobra.esquerda && <SetaTrilho lado="esquerda" onClick={() => rolar(-1)} />}
      {sobra.direita && <SetaTrilho lado="direita" onClick={() => rolar(1)} />}
    </div>
  )
}

function SetaTrilho({ lado, onClick }: { lado: "esquerda" | "direita"; onClick: () => void }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      onClick={onClick}
      aria-label={lado === "direita" ? "Ver mais abas à direita" : "Ver abas à esquerda"}
      className={cn(
        "absolute top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full",
        "border border-hairline bg-surface text-ink-2 shadow-[0_1px_3px_rgba(15,27,61,0.12)]",
        "transition-colors hover:text-ink",
        lado === "direita" ? "right-0" : "left-0"
      )}
    >
      {lado === "direita" ? <ChevronRight className="size-4" /> : <ChevronLeft className="size-4" />}
    </button>
  )
}

function TabsTrigger({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      className={cn(
        "inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-3.5",
        "text-[0.8rem] font-medium whitespace-nowrap text-ink-3 transition-colors duration-150",
        "hover:text-ink-2",
        "data-[state=active]:bg-surface data-[state=active]:text-ink",
        "data-[state=active]:shadow-[0_1px_3px_rgba(15,27,61,0.12)]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-ring",
        "disabled:pointer-events-none disabled:opacity-50",
        "[&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({
  className,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("flex-1 outline-none", className)}
      {...props}
    />
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
