import { DetalhePlaca, TipoInstalacaoPlaca } from '../lib/placaCalc';

export type TipoCalculo = 'metro' | 'metro_manual' | 'folha' | 'livre' | 'placa' | 'instalacao';
export type StatusOrcamento = 'rascunho' | 'enviado' | 'aprovado' | 'recusado' | 'convertido';

export interface OrcamentoItem {
  id?: string;
  orcamento_id?: string;
  produto_id?: string | null;
  descricao: string;
  tipo_calculo: TipoCalculo;
  largura_cm?: number | null;
  altura_cm?: number | null;
  preco_por_m2?: number | null;
  material_id?: string | null;
  folha_tipo?: string | null;
  itens_por_folha?: number | null;
  preco_por_folha?: number | null;
  quantidade: number;
  custo_unitario?: number | null;
  preco_unitario: number;
  total: number;
  /** Desconto do item (em % e em R$). `total` já é o valor LÍQUIDO; bruto = total + desconto_valor. */
  desconto?: number | null;
  desconto_valor?: number | null;
  acabamento_id?: string | null;
  acabamento_nome?: string | null;
  acabamento_custo?: number | null;
  // Quando o acabamento escolhido é do tipo 'estoque' (linkado a uma
  // matéria-prima), quanto baixar do estoque — digitado manualmente,
  // não multiplica pela quantidade do item.
  acabamento_qtd_estoque?: number | null;
  acabamentos_por_folha?: number | null;
  arte_inclusa?: boolean;
  // Área (m²) usada quando o item vem de um produto com unidade_medida='m2'.
  area_m2?: number | null;

  // ---- Orçamento de Placa (tipo_calculo === 'placa') ----
  possui_armacao?: boolean | null;
  metalon_tipo_id?: string | null;
  metalon_qtd_calculada?: number | null;
  metalon_qtd_usada?: number | null;
  espacamento_travessa_m?: number | null;
  tipo_instalacao?: TipoInstalacaoPlaca | null;
  /** Snapshot congelado com todo o detalhamento — ver src/lib/placaCalc.ts */
  detalhe_placa?: DetalhePlaca | null;
  /** Item "Instalação externa" (tipo_calculo === 'instalacao') — ver src/lib/instalacaoCalc.ts */
  detalhe_instalacao?: import('../lib/instalacaoCalc').DetalheInstalacao | null;
}

export interface Orcamento {
  id: string;
  numero?: number | null;
  cliente_nome: string;
  cliente_id?: string | null;
  /** Pessoa da empresa que fez o pedido */
  solicitante?: string | null;
  status: StatusOrcamento;
  desconto?: number | null;
  observacoes?: string | null;
  // Título curto e manual (ex: "Fachada", "Cardápio", "Plaquinha PIX").
  // Vira o resumo do orçamento na mensagem de WhatsApp e, quando o
  // orçamento é convertido em venda, segue pra Venda e pro card da
  // Produção com esse mesmo nome (em vez do nome do cliente repetido).
  tipo?: string | null;
  total?: number | null;
  venda_id?: string | null;
  vendedor?: string | null;
  vendedor_id?: string | null;
  // 'loja' = pedido feito pelo site (loja virtual); 'erp' = criado aqui no sistema.
  origem?: 'erp' | 'loja' | null;
  // Quando alguém abriu o pedido da loja pela primeira vez (null = ainda não visto → ponto vermelho).
  loja_visto_em?: string | null;
  empresa_id?: string | null;
  created_at?: string;
  updated_at?: string;
}

export const STATUS_ORC: Record<StatusOrcamento, { label: string; cor: string }> = {
  rascunho:   { label: 'Rascunho',   cor: 'bg-gray-500/20 text-gray-400 border-gray-500/30' },
  enviado:    { label: 'Enviado',    cor: 'bg-blue-500/20 text-blue-400 border-blue-500/30' },
  aprovado:   { label: 'Aprovado',   cor: 'bg-green-500/20 text-green-400 border-green-500/30' },
  recusado:   { label: 'Recusado',   cor: 'bg-red-500/20 text-red-400 border-red-500/30' },
  convertido: { label: 'Convertido', cor: 'bg-purple-500/20 text-purple-400 border-purple-500/30' },
};

// Arte progressiva: 20% até R$100, -5% a cada R$100, mínimo 5%
export function calcTaxaArte(total: number): number {
  if (total <= 0) return 0;
  const pct = Math.max(5, 20 - Math.floor(total / 100) * 5);
  return pct;
}

export function calcItemTotal(item: Partial<OrcamentoItem>): {
  unitario: number; total: number; area?: number;
} {
  const qtd = Number(item.quantidade ?? 1);

  if (item.tipo_calculo === 'metro' || item.tipo_calculo === 'metro_manual') {
    const w    = Number(item.largura_cm ?? 0) / 100;
    const h    = Number(item.altura_cm ?? 0) / 100;
    const m2   = Number(item.preco_por_m2 ?? 0);
    const area = w * h;
    const unit = area * m2;
    return { unitario: unit, total: unit * qtd, area };
  }

  if (item.tipo_calculo === 'folha') {
    const ppf  = Number(item.preco_por_folha ?? 0);
    const ipf  = Number(item.itens_por_folha ?? 1);
    const unit = ipf > 0 ? ppf / ipf : ppf;
    return { unitario: unit, total: unit * qtd };
  }

  const unit = Number(item.preco_unitario ?? 0);
  return { unitario: unit, total: unit * qtd };
}

/** Custo do orçamento inteiro, separado por categoria — item 20b da
 *  especificação: não só o total, mas "o que tá sendo cobrado" em cada
 *  frente (material, estrutura/serralheria, acabamentos, instalação).
 *  Itens de Placa já guardam esse detalhamento em `detalhe_placa`
 *  (congelado no momento em que o item foi salvo); itens genéricos (m²
 *  manual, folha, produto avulso) não têm essa divisão, então o custo
 *  deles cai todo em `outros` — mesma regra que `custoTotalOrcamento` já
 *  usava antes desta função existir. */
export interface ResumoCustoOrcamento {
  material: number;
  estrutura: number;
  acabamentos: number;
  instalacao: number;
  outros: number;
  total: number;
}

export function agregarCustoDetalhadoOrcamento(itens: OrcamentoItem[]): ResumoCustoOrcamento {
  let material = 0, estrutura = 0, acabamentos = 0, instalacao = 0, outros = 0;

  for (const i of itens) {
    const d = i.detalhe_placa;
    if (d) {
      material    += Number(d.material?.custo_total ?? 0);
      estrutura   += Number(d.serralheria?.custo_total ?? 0) + Number(d.adaptacao_armacao?.custo ?? 0);
      acabamentos += (d.acabamentos ?? []).reduce((s, a) => s + Number(a.custo_total ?? 0), 0);
      instalacao  += Number(d.instalacao?.custo ?? 0);
      continue;
    }
    const custo = Number(i.custo_unitario ?? 0);
    if (custo <= 0) continue;
    const qtd  = Number(i.quantidade ?? 0);
    const area = i.area_m2;
    outros += custo * (area != null ? Number(area) * qtd : qtd);
  }

  return {
    material, estrutura, acabamentos, instalacao, outros,
    total: material + estrutura + acabamentos + instalacao + outros,
  };
}

// Mantém compatibilidade com código legado
export interface Material {
  id: string;
  label: string;
  preco: number;
}

export const MATERIAIS: Material[] = [];

export interface ItemOrcamento {
  descricao: string;
  preco: number;
  qtd: number;
  produtoId?: string | null;
}
