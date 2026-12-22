// Regras puras da aba Shopee (sem tela): status, vínculo item→produto e números dos gráficos.
export type PedidoShopee = {
  order_sn: string; status: string; comprador: string | null; total: number; criado_em: string;
  pago_em: string | null; enviado_em: string | null; rastreio: string | null; transportadora: string | null;
  motivo_cancelamento: string | null;
};
export type ItemShopee = {
  id: string; order_sn: string; item_id: number; model_id: number; sku: string | null; nome: string | null;
  variacao: string | null; quantidade: number; preco: number;
};

export const STATUS: Record<string, { texto: string; cor: string }> = {
  UNPAID:           { texto: 'Aguardando pagamento',   cor: 'bg-gray-500/15 text-gray-300 border-gray-500/30' },
  READY_TO_SHIP:    { texto: 'Pronto para enviar',     cor: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  PROCESSED:        { texto: 'Aguardando coleta',      cor: 'bg-amber-500/15 text-amber-300 border-amber-500/30' },
  RETRY_SHIP:       { texto: 'Reenviar',               cor: 'bg-orange-500/15 text-orange-300 border-orange-500/30' },
  SHIPPED:          { texto: 'Enviado',                cor: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  TO_CONFIRM_RECEIVE: { texto: 'Entregue (confirmação)', cor: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  IN_CANCEL:        { texto: 'Cancelamento solicitado', cor: 'bg-red-500/15 text-red-300 border-red-500/30' },
  CANCELLED:        { texto: 'Cancelado',              cor: 'bg-red-500/15 text-red-300 border-red-500/30' },
  TO_RETURN:        { texto: 'Devolução',              cor: 'bg-red-500/15 text-red-300 border-red-500/30' },
  COMPLETED:        { texto: 'Concluído',              cor: 'bg-green-500/15 text-green-300 border-green-500/30' },
};
export const statusTexto = (s: string) => STATUS[s]?.texto ?? s;
export const statusCor = (s: string) => STATUS[s]?.cor ?? 'bg-gray-500/15 text-gray-300 border-gray-500/30';

export type AbaShopee = 'abertos' | 'aguardando' | 'enviados' | 'concluidos' | 'cancelados' | 'todos';
export const ABAS_SHOPEE: { id: AbaShopee; rotulo: string; passa: (s: string) => boolean }[] = [
  { id: 'abertos',    rotulo: 'Em aberto',            passa: s => ['READY_TO_SHIP', 'PROCESSED', 'RETRY_SHIP', 'IN_CANCEL'].includes(s) },
  { id: 'aguardando', rotulo: 'Aguardando pagamento', passa: s => s === 'UNPAID' },
  { id: 'enviados',   rotulo: 'Enviados',             passa: s => s === 'SHIPPED' || s === 'TO_CONFIRM_RECEIVE' },
  { id: 'concluidos', rotulo: 'Concluídos',           passa: s => s === 'COMPLETED' },
  { id: 'cancelados', rotulo: 'Cancelados/devolução', passa: s => s === 'CANCELLED' || s === 'TO_RETURN' },
  { id: 'todos',      rotulo: 'Todos',                passa: () => true },
];

/** Pedido que conta como venda nos números (pago e não cancelado). */
export const contaComoVenda = (s: string) => s !== 'UNPAID' && s !== 'CANCELLED' && s !== 'TO_RETURN';

export type ProdutoMini = { id: string; nome: string; sku: string | null };
export type Vinculo = { item_id: number; model_id: number; produto_id: string; fator: number };

/** Mesma regra do banco: vínculo manual primeiro, senão SKU igual (sem diferenciar maiúsculas). */
export function produtoDoItem(
  it: Pick<ItemShopee, 'sku' | 'item_id' | 'model_id'>, vinculos: Vinculo[], produtos: ProdutoMini[],
): { produto: ProdutoMini; fator: number; origem: 'manual' | 'sku' } | null {
  const v = vinculos.find(x => x.item_id === it.item_id && x.model_id === it.model_id);
  if (v) {
    const p = produtos.find(x => x.id === v.produto_id);
    return p ? { produto: p, fator: Number(v.fator), origem: 'manual' } : null;
  }
  const sku = (it.sku ?? '').trim().toLowerCase();
  if (!sku) return null;
  const p = produtos.find(x => (x.sku ?? '').trim().toLowerCase() === sku);
  return p ? { produto: p, fator: 1, origem: 'sku' } : null;
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const diaLocal = (s: string) => iso(new Date(s));

export type Resumo = { vendas: number; pedidos: number; ticket: number; unidades: number; cancelados: number; taxaCancel: number };

export function resumo(pedidos: PedidoShopee[], itens: ItemShopee[]): Resumo {
  const validos = pedidos.filter(p => contaComoVenda(p.status));
  const sns = new Set(validos.map(p => p.order_sn));
  const vendas = validos.reduce((s, p) => s + Number(p.total), 0);
  const cancelados = pedidos.filter(p => p.status === 'CANCELLED' || p.status === 'TO_RETURN').length;
  const pagos = pedidos.filter(p => p.status !== 'UNPAID').length;
  return {
    vendas, pedidos: validos.length, ticket: validos.length ? vendas / validos.length : 0,
    unidades: itens.filter(i => sns.has(i.order_sn)).reduce((s, i) => s + i.quantidade, 0),
    cancelados, taxaCancel: pagos ? cancelados / pagos : 0,
  };
}

/** Série diária contínua (dias sem venda aparecem com zero). */
export function porDia(pedidos: PedidoShopee[], de: Date, ate: Date) {
  const mapa = new Map<string, { vendas: number; pedidos: number }>();
  for (const p of pedidos) if (contaComoVenda(p.status)) {
    const k = diaLocal(p.criado_em); const a = mapa.get(k) ?? { vendas: 0, pedidos: 0 };
    a.vendas += Number(p.total); a.pedidos += 1; mapa.set(k, a);
  }
  const out: { dia: string; rotulo: string; vendas: number; pedidos: number }[] = [];
  for (let d = new Date(de.getFullYear(), de.getMonth(), de.getDate()); d <= ate; d.setDate(d.getDate() + 1)) {
    const k = iso(d); const a = mapa.get(k);
    out.push({ dia: k, rotulo: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`, vendas: a?.vendas ?? 0, pedidos: a?.pedidos ?? 0 });
  }
  return out;
}

export function porStatus(pedidos: PedidoShopee[]) {
  const m = new Map<string, number>();
  for (const p of pedidos) m.set(p.status, (m.get(p.status) ?? 0) + 1);
  return [...m.entries()].map(([status, qtd]) => ({ status, texto: statusTexto(status), qtd })).sort((a, b) => b.qtd - a.qtd);
}

const DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export function porDiaSemana(pedidos: PedidoShopee[]) {
  const a = DIAS.map(d => ({ dia: d, pedidos: 0, vendas: 0 }));
  for (const p of pedidos) if (contaComoVenda(p.status)) { const i = new Date(p.criado_em).getDay(); a[i].pedidos++; a[i].vendas += Number(p.total); }
  return a;
}
export function porHora(pedidos: PedidoShopee[]) {
  const a = Array.from({ length: 24 }, (_, h) => ({ hora: `${String(h).padStart(2, '0')}h`, pedidos: 0 }));
  for (const p of pedidos) if (contaComoVenda(p.status)) a[new Date(p.criado_em).getHours()].pedidos++;
  return a;
}

export function topProdutos(pedidos: PedidoShopee[], itens: ItemShopee[], limite = 8) {
  const ok = new Set(pedidos.filter(p => contaComoVenda(p.status)).map(p => p.order_sn));
  const m = new Map<string, { nome: string; qtd: number; receita: number }>();
  for (const i of itens) if (ok.has(i.order_sn)) {
    const k = `${i.item_id}:${i.model_id}`; const a = m.get(k) ?? { nome: [i.nome, i.variacao].filter(Boolean).join(' — ') || 'Item', qtd: 0, receita: 0 };
    a.qtd += i.quantidade; a.receita += i.quantidade * Number(i.preco); m.set(k, a);
  }
  return [...m.values()].sort((a, b) => b.receita - a.receita).slice(0, limite);
}
