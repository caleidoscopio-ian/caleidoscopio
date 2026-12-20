// Agrupa uma lista de itens por filial, para exibição em seções colapsáveis
// quando o filtro global estiver em "Todas as filiais".
//
// `getFilial` pode devolver uma lista: quem atende em duas unidades aparece nas
// duas seções (profissional com vínculo em Bragança e Extrema). Lista vazia ou
// nula cai em "Sem filial".

export interface FilialResumo {
  id: string;
  nome: string;
  cor?: string | null;
}

export interface GrupoPorFilial<T> {
  filial: FilialResumo | null; // null = "Sem filial"
  items: T[];
}

export function agruparPorFilial<T>(
  items: T[],
  getFilial: (item: T) => FilialResumo | FilialResumo[] | null | undefined
): GrupoPorFilial<T>[] {
  const grupos = new Map<string, GrupoPorFilial<T>>();

  for (const item of items) {
    const resolvido = getFilial(item);
    const lista = Array.isArray(resolvido) ? resolvido : resolvido ? [resolvido] : [];
    const filiais: (FilialResumo | null)[] = lista.length > 0 ? lista : [null];
    const vistas = new Set<string>();
    for (const filial of filiais) {
      const chave = filial?.id ?? "_sem_filial";
      if (vistas.has(chave)) continue;
      vistas.add(chave);
      if (!grupos.has(chave)) {
        grupos.set(chave, { filial, items: [] });
      }
      grupos.get(chave)!.items.push(item);
    }
  }

  const resultado = Array.from(grupos.values());
  resultado.sort((a, b) => {
    if (!a.filial) return 1;
    if (!b.filial) return -1;
    return a.filial.nome.localeCompare(b.filial.nome);
  });

  return resultado;
}
