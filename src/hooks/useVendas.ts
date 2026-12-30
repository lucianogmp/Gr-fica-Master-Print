// src/hooks/useVendas.ts
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { avisarFaltaDeEstoque } from '../lib/avisoEstoqueVenda';
import { Venda, VendaItem, StatusVenda } from '../types/venda';
import toast from 'react-hot-toast';

type VendaPayload = Omit<Venda, 'id' | 'created_at' | 'updated_at' | 'numero'>;

const tituloVenda = (tipo: unknown) => {
  const valor = typeof tipo === 'string' ? tipo.trim() : '';
  return valor || 'Sem título';
};

function serializarItens(itens: VendaItem[]) {
  return itens.map(i => ({
    produto_id:     i.produto_id     ?? null,
    descricao:      i.descricao,
    quantidade:     i.quantidade,
    preco_unitario: i.preco_unitario,
    desconto:       i.desconto       ?? 0,
    desconto_valor: i.desconto_valor ?? null,
    obs:            i.obs            ?? null,
    unidade:        i.unidade        ?? 'un',
    area_m2:        i.area_m2        ?? null,
    total:          i.total,
    // Custo por unidade (ou por m²) — só pra referência de admin/dono, nunca
    // aparece em impressão/mensagem. Calculado a partir do BOM do produto.
    custo_unitario: (i as any).custo_unitario ?? null,
    // não perder estes campos ao salvar de novo uma venda que já os tinha
    detalhe_placa:  i.detalhe_placa  ?? null,
    detalhe_instalacao: i.detalhe_instalacao ?? null,
    nome_arquivo:   i.nome_arquivo   ?? null,
    fechamento_id:  i.fechamento_id  ?? null,
    acabamento_id:  (i as any).acabamento_id ?? null,
    acabamento_qtd_estoque: (i as any).acabamento_qtd_estoque ?? null,
    // mantém a data em que o item foi adicionado (item novo vai sem data e nasce com a de agora)
    created_at:     i.created_at     ?? null,
  }));
}

export function useVendas() {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['vendas'],
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<Venda[]> => {
      const { data, error } = await supabase
        .from('vendas')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const criar = useMutation({
    mutationFn: async ({ venda, itens }: { venda: VendaPayload; itens: VendaItem[] }) => {
      const { total: _t, ...vendaSemTotal } = venda as any;
      const { data, error } = await supabase
        .from('vendas')
        .insert({ ...vendaSemTotal, tipo: tituloVenda(vendaSemTotal.tipo) })
        .select()
        .single();
      if (error) throw error;

      const vendaId = (data as Venda).id;

      if (itens.length > 0) {
        const { error: iErr } = await supabase.rpc('salvar_itens_venda', {
          p_venda_id: vendaId,
          p_itens: serializarItens(itens),
        });
        if (iErr) throw iErr;
        void avisarFaltaDeEstoque(vendaId);
      }

      // Gera lançamento financeiro automaticamente
      await gerarLancamentoReceita(data as Venda);

      return data as Venda;
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ['vendas'] });
      qc.invalidateQueries({ queryKey: ['vendas-filtro-pagamentos'] });
      qc.invalidateQueries({ queryKey: ['vendas-filtro-itens'] });
      qc.invalidateQueries({ queryKey: ['dashboard-metrics'] });
      qc.invalidateQueries({ queryKey: ['lancamentos'] });
      qc.invalidateQueries({ queryKey: ['venda-itens', data.id] });
      toast.success('Venda criada!');
    },
    onError: (e: any) => toast.error(e.message),
  });

  const atualizar = useMutation({
    mutationFn: async ({
      id,
      payload,
      itens,
    }: {
      id: string;
      payload: Partial<VendaPayload>;
      itens?: VendaItem[];
    }) => {
      const { total: _t, ...payloadSemTotal } = payload as any;
      const { error } = await supabase
        .from('vendas')
        .update({ ...payloadSemTotal, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;

      if (itens !== undefined) {
        const { error: iErr } = await supabase.rpc('salvar_itens_venda', {
          p_venda_id: id,
          p_itens: serializarItens(itens),
        });
        if (iErr) throw iErr;
        void avisarFaltaDeEstoque(id);
      }

      // Atualiza lançamento financeiro vinculado se o valor mudou e não há pagamentos ainda.
      // Com pagamentos, recalcularFinanceiroVenda (usePagamentosVenda) cuida disso.
      if (payload.valor_total !== undefined) {
        const { data: pagamentos } = await supabase
          .from('pagamentos_venda')
          .select('id')
          .eq('venda_id', id)
          .limit(1);
        if (!pagamentos || pagamentos.length === 0) {
          await supabase
            .from('lancamentos')
            .update({ valor: payload.valor_total })
            .eq('venda_id', id)
            .eq('tipo', 'receita')
            .neq('status', 'pago')
            .neq('status', 'cancelado');
        }
      }
    },
    onSuccess: (_data, variables) => {
      qc.invalidateQueries({ queryKey: ['vendas'] });
      qc.invalidateQueries({ queryKey: ['vendas-filtro-pagamentos'] });
      qc.invalidateQueries({ queryKey: ['vendas-filtro-itens'] });
      qc.invalidateQueries({ queryKey: ['lancamentos'] });
      qc.invalidateQueries({ queryKey: ['dashboard-metrics'] });
      // Faltava isso: sem invalidar 'venda-itens', a tela continuava mostrando
      // os itens antigos (ou demorando) mesmo depois de salvar novos itens,
      // porque o cache dessa query específica nunca era avisado da mudança.
      qc.invalidateQueries({ queryKey: ['venda-itens', variables.id] });
      toast.success('Venda atualizada!');
    },
    onError: (e: any) => toast.error(e.message),
  });

  const atualizarStatus = useMutation({
    mutationFn: async ({ id, status, data_entrega }: { id: string; status: StatusVenda; data_entrega?: string }) => {
      const { error } = await supabase
        .from('vendas')
        .update({ status, ...(data_entrega ? { data_entrega } : {}), updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['vendas'] });
      qc.invalidateQueries({ queryKey: ['vendas-filtro-pagamentos'] });
      qc.invalidateQueries({ queryKey: ['vendas-filtro-itens'] });
      qc.invalidateQueries({ queryKey: ['dashboard-metrics'] });
      qc.invalidateQueries({ queryKey: ['producao'] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const deletar = useMutation({
    mutationFn: async (id: string) => {
      // 1. Remove lançamentos financeiros vinculados a esta venda
      await supabase.from('lancamentos').delete().eq('venda_id', id);

      // 2. Remove pagamentos vinculados
      await supabase.from('pagamentos_venda').delete().eq('venda_id', id);

      // 3. Remove a venda em si
      const { error } = await supabase.from('vendas').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['vendas'] });
      qc.invalidateQueries({ queryKey: ['vendas-filtro-pagamentos'] });
      qc.invalidateQueries({ queryKey: ['vendas-filtro-itens'] });
      qc.invalidateQueries({ queryKey: ['lancamentos'] });
      qc.invalidateQueries({ queryKey: ['dashboard-metrics'] });
      toast.success('Venda removida.');
    },
    onError: (e: any) => toast.error(e.message),
  });

  return {
    ...query,
    criar:           criar.mutateAsync,
    atualizar:       atualizar.mutateAsync,
    atualizarStatus: atualizarStatus.mutate,
    deletar:         deletar.mutate as (id: string, opts?: { onSuccess?: () => void }) => void,
    isSaving:        criar.isPending || atualizar.isPending,
  };
}

// Gera lançamento de conta a receber ao criar venda
async function gerarLancamentoReceita(venda: Venda) {
  try {
    const total = Number(venda.valor_total ?? venda.total ?? 0);
    if (total <= 0) return;

    await supabase.from('lancamentos').insert({
      tipo:           'receita',
      descricao:      `Venda #${venda.numero ?? ''} — ${venda.cliente_nome}`,
      valor:          total,
      status:         'pendente',
      categoria:      'Venda',
      cliente_nome:   venda.cliente_nome,
      venda_id:       venda.id,
      data_vencimento: venda.data_entrega ?? new Date().toISOString().slice(0, 10),
    });
  } catch (e) {
    console.warn('Aviso: não foi possível gerar lançamento automático', e);
  }
}

// Ao finalizar/entregar venda: marca o lançamento pendente como pago (ou cria se não existir)
async function sincronizarLancamentoPago(vendaId: string) {
  try {
    const hoje = new Date().toISOString().slice(0, 10);

    // Busca lançamento pendente desta venda
    const { data: lancPendente } = await supabase
      .from('lancamentos')
      .select('id,valor')
      .eq('venda_id', vendaId)
      .eq('tipo', 'receita')
      .neq('status', 'pago')
      .neq('status', 'cancelado')
      .is('origem', null)
      .maybeSingle();

    if (lancPendente?.id) {
      // Marca o lançamento pendente como pago
      await supabase
        .from('lancamentos')
        .update({ status: 'pago', data_pagamento: hoje })
        .eq('id', lancPendente.id);
    } else {
      // Não existe lançamento ainda — cria um novo já como pago
      const { data: venda } = await supabase
        .from('vendas')
        .select('numero,cliente_nome,valor_total,total,data_entrega,forma_pagamento')
        .eq('id', vendaId)
        .single();

      if (!venda) return;
      const total = Number(venda.valor_total ?? venda.total ?? 0);
      if (total <= 0) return;

      // Verifica se já existe algum lançamento pago para não duplicar
      const { data: lancPago } = await supabase
        .from('lancamentos')
        .select('id')
        .eq('venda_id', vendaId)
        .eq('tipo', 'receita')
        .eq('status', 'pago')
        .is('origem', null)
        .maybeSingle();

      if (!lancPago) {
        await supabase.from('lancamentos').insert({
          tipo: 'receita',
          descricao: `Venda #${venda.numero ?? 'S/N'} — ${venda.cliente_nome}`,
          valor: total,
          status: 'pago',
          categoria: 'Venda',
          cliente_nome: venda.cliente_nome,
          venda_id: vendaId,
          data_vencimento: venda.data_entrega ?? hoje,
          data_pagamento: hoje,
          forma_pagamento: venda.forma_pagamento ?? null,
        });
      }
    }
  } catch (e) {
    console.warn('Aviso: não foi possível sincronizar lançamento ao finalizar venda', e);
  }
}

export function useVendaItens(vendaId: string | null) {
  return useQuery({
    queryKey: ['venda-itens', vendaId],
    enabled: !!vendaId,
    queryFn: async (): Promise<VendaItem[]> => {
      const { data, error } = await supabase
        .from('venda_itens')
        .select('*')
        .eq('venda_id', vendaId!);
      if (error) throw error;
      return data ?? [];
    },
  });
}
