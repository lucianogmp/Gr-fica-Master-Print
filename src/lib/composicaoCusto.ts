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
