// Custo por página medido pelo GASTO REAL (sem precisar saber o rendimento do toner).
// Cada compra registrada em Gestão de Custos → Equipamentos → Consumíveis vira um ponto na linha do tempo;
// as páginas vêm do contador da impressora vinculada (impressora_leituras).
//
//  • 2 ou mais compras do mesmo item: tudo que foi comprado ANTES da última compra já foi usado, então
//    custo/página = (soma dessas compras) ÷ (contador na última compra − contador na primeira compra).
//  • só 1 compra: parcial — preço ÷ páginas impressas desde a compra (só mostra depois de 500 páginas;
//    enquanto o toner está em uso o valor fica acima do real e vai caindo até a próxima compra).
//  • A cobertura (1% a 100%) entra sozinha, porque o gasto é o que realmente foi consumido.
export interface Leitura {
  dia: string; contador_inicio: number; contador_fim: number;
  /** contadores detalhados do dia (mapeados em Impressoras → Configurar), ex: { pb, cor } */
  det_inicio?: Record<string, number> | null; det_fim?: Record<string, number> | null;
}
/** Qual contador usar: undefined = total da máquina; 'cor' = só páginas coloridas; 'pb' = só preto e branco. */
export type ChaveContador = 'pb' | 'cor' | undefined;
const ini = (l: Leitura, k: ChaveContador) => (k ? (l.det_inicio?.[k] ?? null) : Number(l.contador_inicio));
const fim = (l: Leitura, k: ChaveContador) => (k ? (l.det_fim?.[k] ?? null) : Number(l.contador_fim));
export type StatusReal = 'ok' | 'parcial' | 'estimada' | 'medindo' | 'sem_data' | 'sem_leitura';
export interface CustoReal { valor: number | null; status: StatusReal; obs: string }

export const PAGINAS_MINIMAS_PARCIAL = 500;

/** Contador (acumulado da máquina) no início do dia informado; null se o dia é anterior à primeira leitura. */
export function contadorEm(leituras: Leitura[], dia: string, k?: ChaveContador): number | null {
  const ord = [...leituras].filter(l => ini(l, k) != null).sort((a, b) => a.dia.localeCompare(b.dia));
  if (!ord.length || dia < ord[0].dia) return null;
  const exato = ord.find(l => l.dia === dia);
  if (exato) return Number(ini(exato, k));
  const antes = [...ord].reverse().find(l => l.dia < dia);
  return antes ? Number(fim(antes, k)) : null;
}

export function contadorHoje(leituras: Leitura[], k?: ChaveContador): number | null {
  const v = leituras.map(l => fim(l, k)).filter((x): x is number => x != null).map(Number);
  return v.length ? Math.max(...v) : null;
}

export interface FichaItem { precoAtual: number; rendimento: number }

/**
 * Com a "ficha" do item (preço de hoje + rendimento da caixa):
 *  • medido (2+ compras): usa o PREÇO ATUAL × unidades consumidas ÷ páginas (reage a aumento de preço);
 *  • ainda sem medição: estimativa = preço atual ÷ rendimento da caixa.
 */
export function calcCustoRealComFicha(compras: { preco: number; data: string | null }[], leituras: Leitura[], ficha?: FichaItem | null, k?: ChaveContador): CustoReal {
  const base = calcCustoReal(compras, leituras, k);
  const preco = ficha?.precoAtual ?? 0;
  if (base.status === 'ok' && preco > 0) {
    const n = compras.filter(c => c.preco > 0).length;
    const ord = [...compras.filter(c => c.preco > 0)].sort((a, b) => (a.data as string).localeCompare(b.data as string));
    const paginas = (contadorEm(leituras, ord[ord.length - 1].data as string, k) ?? 0) - (contadorEm(leituras, ord[0].data as string, k) ?? 0);
    if (paginas > 0) return { valor: (preco * (n - 1)) / paginas, status: 'ok', obs: `medido: ${paginas.toLocaleString('pt-BR')} páginas para ${n - 1} unidade(s) × preço atual ${preco.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}` };
  }
  if ((base.valor == null || base.status === 'parcial') && preco > 0 && (ficha?.rendimento ?? 0) > 0) {
    return { valor: preco / (ficha as FichaItem).rendimento, status: 'estimada', obs: `estimativa: ${preco.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} ÷ ${(ficha as FichaItem).rendimento.toLocaleString('pt-BR')} páginas (rendimento da caixa) — vira medido com 2 compras` };
  }
  return base;
}

export function calcCustoReal(compras: { preco: number; data: string | null }[], leituras: Leitura[], k?: ChaveContador): CustoReal {
  const validas = compras.filter(c => c.preco > 0);
  if (!validas.length) return { valor: null, status: 'medindo', obs: 'registre o preço pago' };
  if (validas.some(c => !c.data)) return { valor: null, status: 'sem_data', obs: 'informe a data da compra' };
  const ord = [...validas].sort((a, b) => (a.data as string).localeCompare(b.data as string));
  const fimC = contadorHoje(leituras, k);
  if (fimC == null) return { valor: null, status: 'sem_leitura', obs: 'sem leitura do contador da impressora' };

  if (ord.length >= 2) {
    const i0 = contadorEm(leituras, ord[0].data as string, k);
    const ult = contadorEm(leituras, ord[ord.length - 1].data as string, k);
    if (i0 == null || ult == null) return { valor: null, status: 'sem_leitura', obs: 'compra anterior às leituras do contador' };
    const paginas = ult - i0;
    if (paginas <= 0) return { valor: null, status: 'medindo', obs: 'ainda sem páginas entre as compras' };
    const gasto = ord.slice(0, -1).reduce((s, c) => s + c.preco, 0);
    return { valor: gasto / paginas, status: 'ok', obs: `${gasto.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })} gastos ÷ ${paginas.toLocaleString('pt-BR')} páginas entre a 1ª e a última compra` };
  }
  const i0 = contadorEm(leituras, ord[0].data as string, k);
  if (i0 == null) return { valor: null, status: 'sem_leitura', obs: 'compra anterior às leituras do contador' };
  const paginas = fimC - i0;
  if (paginas < PAGINAS_MINIMAS_PARCIAL) return { valor: null, status: 'medindo', obs: `medindo: ${Math.max(0, paginas).toLocaleString('pt-BR')} de ${PAGINAS_MINIMAS_PARCIAL} páginas desde a compra` };
  return { valor: ord[0].preco / paginas, status: 'parcial', obs: `parcial: ${paginas.toLocaleString('pt-BR')} páginas desde a compra (toner ainda em uso — cai até a próxima compra)` };
}
