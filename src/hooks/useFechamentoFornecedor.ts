import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { createErrorMessage } from '../utils/errorHandler';
import { tamanhoDoItem } from '../lib/fechamentoFornecedor';

export interface LinhaFechamento {
  id: string;            // id do venda_itens
  venda_id: string;
  data: string;          // yyyy-mm-dd
  produto_id: string;
  tipo: string;          // nome do produto
  cliente: string;
  numero: number | null;
  nome_arquivo: string;
  quantidade: number;
  tamanho: string;
  area_total: number | null;
  largura: number | null;    // m, de uma unidade
  altura: number | null;
  preco_m2: number | null;   // custo por m² (produtos por m²)
  custo_unit: number;        // custo do produto
  por_m2: boolean;
  total: number;
  fornecedor_id?: string | null; // fornecedor padrão da parte terceirizada (pode trocar no fechamento)
}

export interface Fechamento {
  id: string;
  fornecedor_id: string | null;
  fornecedor_nome: string;
  data: string;
  total: number;
  status: 'aberto' | 'pago';
  itens: LinhaFechamento[];
  lancamento_id: string | null;
  observacoes?: string | null;
  created_at: string;
}

export function usePendentesFornecedor() {
  return useQuery({
    queryKey: ['fechamento-pendentes'],
    queryFn: async (): Promise<LinhaFechamento[]> => {
      const SEL = 'id, venda_id, produto_id, descricao, quantidade, unidade, obs, area_m2, custo_unitario, detalhe_placa, nome_arquivo, created_at';
      const PROD = 'id, nome, unidade_medida, terceirizado, terc_parcial, terc_nome, terc_custo, terc_fornecedor_id';
      const VEND = 'numero, cliente_nome, data_venda, status';

      // A) produtos terceirizados (total) ou mistos (só a parte terceirizada)
      const qa = await supabase.from('venda_itens')
        .select(`${SEL}, produtos!inner(${PROD}), vendas!inner(${VEND})`)
        .or('terceirizado.eq.true,terc_parcial.eq.true', { referencedTable: 'produtos' })
        .is('fechamento_id', null).neq('vendas.status', 'cancelada')
        .order('created_at', { ascending: false }).limit(2000);
      if (qa.error) throw qa.error;

      // B) itens de placa com adicionais terceirizados (ex.: vinil)
      const { data: acabs } = await supabase.from('acabamentos').select('id, nome, fornecedor_id').eq('terceirizado', true);
      const acabTerc = new Map<string, { nome: string; fornecedor_id: string | null }>();
      (acabs ?? []).forEach((x: any) => acabTerc.set(x.id, { nome: x.nome, fornecedor_id: x.fornecedor_id ?? null }));
      let rowsB: any[] = [];
      if (acabTerc.size > 0) {
        const qb = await supabase.from('venda_itens')
          .select(`${SEL}, produtos(${PROD}), vendas!inner(${VEND})`)
          .not('detalhe_placa', 'is', null)
          .is('fechamento_id', null).neq('vendas.status', 'cancelada')
          .order('created_at', { ascending: false }).limit(2000);
        if (qb.error) throw qb.error;
        rowsB = ((qb.data ?? []) as any[]).filter(r =>
          ((r.detalhe_placa?.acabamentos ?? []) as any[]).some(a => acabTerc.has(a.acabamento_id)));
      }

      // C) produtos cuja receita (BOM) tem matéria-prima terceirizada
      const { data: mps } = await supabase.from('materias_primas').select('id, nome, custo_unitario, fornecedor_id').eq('terceirizado', true);
      const mpTerc = new Map<string, any>();
      (mps ?? []).forEach((m: any) => mpTerc.set(m.id, m));
      const bomTerc = new Map<string, { nome: string; qtd: number; custo: number; fornecedor_id: string | null }[]>();
      let rowsC: any[] = [];
      if (mpTerc.size > 0) {
        const { data: pms } = await supabase.from('produto_materias').select('produto_id, materia_prima_id, quantidade').in('materia_prima_id', Array.from(mpTerc.keys()));
        (pms ?? []).forEach((x: any) => {
          const m = mpTerc.get(x.materia_prima_id);
          const arr = bomTerc.get(x.produto_id) ?? [];
          arr.push({ nome: m.nome, qtd: Number(x.quantidade) || 0, custo: Number(m.custo_unitario) || 0, fornecedor_id: m.fornecedor_id ?? null });
          bomTerc.set(x.produto_id, arr);
        });
        const pids = Array.from(bomTerc.keys());
        if (pids.length > 0) {
          const qc = await supabase.from('venda_itens')
            .select(`${SEL}, produtos(${PROD}), vendas!inner(${VEND})`)
            .in('produto_id', pids)
            .is('fechamento_id', null).neq('vendas.status', 'cancelada')
            .order('created_at', { ascending: false }).limit(2000);
          if (qc.error) throw qc.error;
          rowsC = (qc.data ?? []) as any[];
        }
      }

      const mapa = new Map<string, any>();
      ((qa.data ?? []) as any[]).forEach(r => mapa.set(r.id, r));
      rowsB.forEach(r => { if (!mapa.has(r.id)) mapa.set(r.id, r); });
      rowsC.forEach(r => { if (!mapa.has(r.id)) mapa.set(r.id, r); });
      const rows = Array.from(mapa.values());

      // Custo atual do produto (o mesmo que o cadastro mostra) — só dos terceirizados totais
      const ids = Array.from(new Set(rows.filter(r => r.produtos?.terceirizado).map(r => r.produto_id)));
      const custos = new Map<string, number>();
      await Promise.all(ids.map(async id => {
        const { data: c } = await supabase.rpc('custo_total_produto', { p_produto_id: id });
        if (c != null) custos.set(id, Number(c));
      }));

      return rows.map(r => {
        const pr = r.produtos;
        const por_m2 = pr?.unidade_medida === 'm2';
        const tam = tamanhoDoItem(r);
        const qtd = Number(r.quantidade) || 0;
        const base = por_m2 ? (tam.areaTotal ?? qtd) : qtd;

        let total = 0;
        let tipo: string = pr?.nome ?? r.descricao;
        let fornecedor_id: string | null = null;
        const partes: string[] = [];

        if (pr?.terceirizado) {
          const custo = custos.get(r.produto_id) ?? Number(r.custo_unitario ?? 0);
          total += custo * base;
          fornecedor_id = pr.terc_fornecedor_id ?? null;
        } else if (pr?.terc_parcial) {
          total += Number(pr.terc_custo ?? 0) * base;
          partes.push(pr.terc_nome?.trim() || '');
          fornecedor_id = pr.terc_fornecedor_id ?? null;
        }
        if (!pr?.terceirizado) {
          (bomTerc.get(r.produto_id) ?? []).forEach(b => {
            total += b.qtd * b.custo * base;
            partes.push(b.nome);
            fornecedor_id = fornecedor_id ?? b.fornecedor_id;
          });
        }
        const acabsItem = ((r.detalhe_placa?.acabamentos ?? []) as any[]).filter(a => acabTerc.has(a.acabamento_id));
        acabsItem.forEach(a => {
          total += Number(a.custo_total) || 0;
          partes.push(a.nome ?? acabTerc.get(a.acabamento_id)!.nome);
          fornecedor_id = fornecedor_id ?? acabTerc.get(a.acabamento_id)!.fornecedor_id;
        });
        if (!pr?.terceirizado) {
          const nomes = partes.filter(Boolean);
          tipo = nomes.length ? nomes.join(' + ') : tipo;
        }
        total = Math.round(total * 100) / 100;
        const parcial = !pr?.terceirizado;
        const custo_unit = parcial ? (qtd > 0 ? total / qtd : total) : (custos.get(r.produto_id) ?? Number(r.custo_unitario ?? 0));
        const preco_m2 = parcial ? (tam.areaTotal ? total / tam.areaTotal : null)
          : (por_m2 ? custo_unit : (tam.areaTotal ? custo_unit * qtd / tam.areaTotal : null));
        return {
          id: r.id, venda_id: r.venda_id, produto_id: r.produto_id,
          data: (r.vendas?.data_venda ?? r.created_at ?? '').slice(0, 10),
          tipo, cliente: r.vendas?.cliente_nome ?? '',
          numero: r.vendas?.numero ?? null, nome_arquivo: r.nome_arquivo ?? '',
          quantidade: qtd, tamanho: tam.texto, area_total: tam.areaTotal, // sem medidas mas com área conhecida: usa a área de 1 unidade (m²) como largura e altura 1, pra conta fechar
          largura: tam.largura ?? (tam.areaTotal != null && qtd > 0 ? Number((tam.areaTotal / qtd).toFixed(4)) : null),
          altura: tam.altura ?? (tam.areaTotal != null && qtd > 0 ? 1 : null),
          preco_m2, custo_unit, por_m2: parcial ? false : por_m2, total,
          fornecedor_id,
        } as LinhaFechamento;
      });
    },
  });
}

export function useFechamentos() {
  return useQuery({
    queryKey: ['fechamentos-fornecedor'],
    queryFn: async (): Promise<Fechamento[]> => {
      const { data, error } = await supabase.from('fechamentos_fornecedor').select('*').order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []) as Fechamento[];
    },
  });
}

export function useFechamentoAcoes() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['fechamento-pendentes'] });
    qc.invalidateQueries({ queryKey: ['fechamentos-fornecedor'] });
    qc.invalidateQueries({ queryKey: ['lancamentos'] });
    qc.invalidateQueries({ queryKey: ['caixa-movimentos'] });
    qc.invalidateQueries({ queryKey: ['saldo-contas'] });
    qc.invalidateQueries({ queryKey: ['venda-itens'] });
  };
  const onError = (e: any) => toast.error(createErrorMessage(e));

  const salvarNomeArquivo = useMutation({
    mutationFn: async ({ id, nome }: { id: string; nome: string }) => {
      const { error } = await supabase.from('venda_itens').update({ nome_arquivo: nome.trim() || null }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['fechamento-pendentes'] }),
    onError,
  });

  const criar = useMutation({
    mutationFn: async ({ fornecedor_id, fornecedor_nome, linhas }: { fornecedor_id: string; fornecedor_nome: string; linhas: LinhaFechamento[] }) => {
      const total = Math.round(linhas.reduce((s, l) => s + l.total, 0) * 100) / 100;
      const { data, error } = await supabase.from('fechamentos_fornecedor')
        .insert({ fornecedor_id, fornecedor_nome, total, itens: linhas, status: 'aberto' }).select().single();
      if (error) throw error;
      const { error: e2 } = await supabase.from('venda_itens').update({ fechamento_id: data.id }).in('id', linhas.map(l => l.id));
      if (e2) {
        await supabase.from('fechamentos_fornecedor').delete().eq('id', data.id);
        throw e2;
      }
      return data;
    },
    onSuccess: () => { refresh(); toast.success('Itens separados para o fornecedor!'); },
    onError,
  });

  const pagar = useMutation({
    mutationFn: async ({ f, conta_id, data_pagamento, descricao, valor }: { f: Fechamento; conta_id: string; data_pagamento: string; descricao?: string; valor?: number }) => {
      const valorFinal = Math.round((valor ?? Number(f.total)) * 100) / 100;
      const desc = (descricao ?? '').trim() || `Fornecedor ${f.fornecedor_nome} — fechamento de ${f.itens.length} item(ns)`;
      const { data: l, error } = await supabase.from('lancamentos').insert({
        tipo: 'despesa', descricao: desc,
        valor: valorFinal, status: 'pago', categoria: 'Fornecedor',
        data_vencimento: data_pagamento, data_pagamento, conta_id, origem: 'fechamento_fornecedor',
      }).select().single();
      if (error) throw error;
      await supabase.from('caixa_movimentos').insert({
        data: data_pagamento, tipo: 'saida', descricao: l.descricao, valor: valorFinal,
        conta_id, lancamento_id: l.id, origem: 'lancamento',
      });
      const { error: e2 } = await supabase.from('fechamentos_fornecedor').update({ status: 'pago', lancamento_id: l.id }).eq('id', f.id);
      if (e2) throw e2;
    },
    onSuccess: () => { refresh(); toast.success('Pago! Despesa lançada no financeiro.'); },
    onError,
  });

  const desfazer = useMutation({
    mutationFn: async (f: Fechamento) => {
      await supabase.from('venda_itens').update({ fechamento_id: null }).eq('fechamento_id', f.id);
      const { error } = await supabase.from('fechamentos_fornecedor').delete().eq('id', f.id);
      if (error) throw error;
    },
    onSuccess: () => { refresh(); toast.success('Fechamento desfeito — itens voltaram para pendentes.'); },
    onError,
  });

  return { salvarNomeArquivo, criar, pagar, desfazer };
}
