// Composição do custo de um produto (matérias-primas da receita + custos adicionais),
// usada no relatório interno de custos pra mostrar quanto foi de cada material.
import { supabase } from './supabase';

export interface ComponenteCusto {
  nome: string;
  /** unidade da matéria-prima (ex.: m², un); vazio nos custos adicionais */
  unidade: string;
  /** quantidade por unidade-base do produto (por m² ou por peça) */
  qtd: number;
  custoUnit: number;
  terceirizado?: boolean;
  /** 'mp' = matéria-prima; 'outro' = mão de obra / acabamento / outros / parte terceirizada */
  tipo: 'mp' | 'outro';
}
export interface ComposicaoProduto { por_m2: boolean; itens: ComponenteCusto[] }
export type Composicoes = Record<string, ComposicaoProduto>;

export async function buscarComposicoes(ids: (string | null | undefined)[]): Promise<Composicoes> {
  const lista = Array.from(new Set(ids.filter(Boolean))) as string[];
  const out: Composicoes = {};
  if (lista.length === 0) return out;
  try {
    const [{ data: prods }, { data: bom }] = await Promise.all([
      supabase.from('produtos')
        .select('id, unidade_medida, terceirizado, terc_parcial, terc_nome, terc_custo, custo_mao_obra, custo_acabamento, custo_operacional')
        .in('id', lista),
      supabase.from('produto_materias')
        .select('produto_id, quantidade, materias_primas(nome, unidade, custo_unitario, terceirizado)')
        .in('produto_id', lista),
    ]);
    (prods ?? []).forEach((p: any) => {
      const itens: ComponenteCusto[] = [];
      (bom ?? []).filter((b: any) => b.produto_id === p.id).forEach((b: any) => {
        const m = b.materias_primas;
        if (!m) return;
        itens.push({ nome: m.nome, unidade: m.unidade === 'm2' ? 'm²' : m.unidade, qtd: Number(b.quantidade) || 0,
          custoUnit: Number(m.custo_unitario) || 0, terceirizado: !!m.terceirizado, tipo: 'mp' });
      });
      const add = (nome: string, v: any, terc = false) => {
        const n = Number(v) || 0;
        if (n > 0) itens.push({ nome, unidade: '', qtd: 1, custoUnit: n, terceirizado: terc, tipo: 'outro' });
      };
      if (p.terceirizado) add('Custo de aquisição (terceirizado)', p.custo_operacional, true);
      else {
        add('Mão de obra', p.custo_mao_obra);
        add('Acabamento', p.custo_acabamento);
        add('Outros custos', p.custo_operacional);
        if (p.terc_parcial) add(p.terc_nome?.trim() || 'Parte terceirizada', p.terc_custo, true);
      }
      out[p.id] = { por_m2: p.unidade_medida === 'm2', itens };
    });
  } catch (e) { console.error('composição de custo', e); }
  return out;
}

/** Custo de uma base (m² ou peças) segundo a receita/cadastro ATUAL. */
export function custoAtualDaBase(c: ComposicaoProduto | undefined, base: number): number {
  if (!c) return 0;
  return c.itens.reduce((s, x) => s + x.qtd * base * x.custoUnit, 0);
}

/**
 * Atualiza os custos dos itens pelo cadastro atual (preços/vendas não mudam).
 * Itens sem produto no cadastro, ou cujo produto está sem custo, mantêm o custo gravado.
 */
export function atualizarCustosPeloCadastro<T extends { produto_id?: string | null; quantidade: number; custo_unitario?: number | null; area_m2?: number | null; detalhe_placa?: any }>(
  itens: T[], comps: Composicoes,
): T[] {
  return itens.map(it => {
    const d = it.detalhe_placa;
    if (d) {
      const c = d.material?.id ? comps[d.material.id] : undefined;
      const area = Number(d.area_total_m2) || 0;
      const novoMat = custoAtualDaBase(c, area);
      if (!c || novoMat <= 0 || area <= 0) return it;
      const delta = novoMat - Number(d.material.custo_total ?? 0);
      return { ...it, detalhe_placa: { ...d,
        material: { ...d.material, custo_m2: novoMat / area, custo_total: novoMat },
        custo_total: Number(d.custo_total ?? 0) + delta } };
    }
    const c = it.produto_id ? comps[it.produto_id] : undefined;
    if (!c) return it;
    const qtd = Number(it.quantidade) || 0;
    const areaItem = Number((it as any).area_total_m2) || (it.area_m2 != null ? Number(it.area_m2) * qtd : 0);
    const base = c.por_m2 ? (areaItem > 0 ? areaItem : qtd) : qtd;
    const total = custoAtualDaBase(c, base);
    if (total <= 0 || qtd <= 0) return it;
    // linhasDoItem multiplica custo_unitario por (area × qtd) se area_m2 existir, senão por qtd
    const den = it.area_m2 != null ? Number(it.area_m2) * qtd : qtd;
    return { ...it, custo_unitario: den > 0 ? total / den : it.custo_unitario };
  });
}
