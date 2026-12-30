// src/hooks/useOrcamentos.ts
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { avisarFaltaDeEstoque } from '../lib/avisoEstoqueVenda';
import { Orcamento, OrcamentoItem, StatusOrcamento } from '../types/orcamento';
import toast from 'react-hot-toast';
import { nomeItemPlaca, medidasDoItemOrcamento } from '../lib/placaCalc';
import { prazoEstimadoDias, dataEntregaPrevista } from '../lib/prazoEntrega';

type OrcPayload = Omit<Orcamento, 'id' | 'created_at' | 'updated_at'>;

const tituloVenda = (tipo: unknown) => {
  const valor = typeof tipo === 'string' ? tipo.trim() : '';
  return valor || 'Sem título';
};

function serializarItens(itens: OrcamentoItem[]) {
  return itens.map(i => ({
    descricao:             i.descricao,
    tipo_calculo:          i.tipo_calculo,
    quantidade:            i.quantidade,
    preco_unitario:        i.preco_unitario,
    total:                 i.total,
    desconto:              i.desconto              ?? 0,
    desconto_valor:        i.desconto_valor        ?? 0,
    largura_cm:            i.largura_cm            ?? null,
    altura_cm:             i.altura_cm             ?? null,
    preco_por_m2:          i.preco_por_m2          ?? null,
    material_id:           i.material_id           ?? null,
    folha_tipo:            i.folha_tipo            ?? null,
    itens_por_folha:       i.itens_por_folha       ?? null,
    preco_por_folha:       i.preco_por_folha       ?? null,
    acabamento_id:         i.acabamento_id         ?? null,
    acabamento_nome:       i.acabamento_nome       ?? null,
    acabamento_custo:      i.acabamento_custo      ?? null,
    acabamento_qtd_estoque: i.acabamento_qtd_estoque ?? null,
    acabamentos_por_folha: i.acabamentos_por_folha ?? null,
    arte_inclusa:          i.arte_inclusa          ?? false,
    // Colunas que já existiam no banco mas nunca eram preenchidas — agora
    // o custo do item (matéria-prima/produto por m², visível só pra
    // admin/dono na tela) fica salvo de verdade, não só calculado na hora.
    produto_id:            (i as any).produto_id   ?? null,
    custo_unitario:        (i as any).custo_unitario ?? null,
    area_m2:               (i as any).area_m2      ?? null,
    // Orçamento de Placa: sem esses campos o snapshot (detalhe_placa) era
    // descartado ao salvar, e o PDF de custos/estoque perdiam todo o detalhe.
    possui_armacao:        i.possui_armacao        ?? null,
    metalon_tipo_id:       i.metalon_tipo_id       ?? null,
    metalon_qtd_calculada: i.metalon_qtd_calculada ?? null,
    metalon_qtd_usada:     i.metalon_qtd_usada     ?? null,
    espacamento_travessa_m: i.espacamento_travessa_m ?? null,
    tipo_instalacao:       i.tipo_instalacao       ?? null,
    detalhe_placa:         i.detalhe_placa         ?? null,
    detalhe_instalacao:    i.detalhe_instalacao    ?? null,
  }));
}

export function useOrcamentos() {
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['orcamentos'],
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<Orcamento[]> => {
      const { data, error } = await supabase
        .from('orcamentos')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const criar = useMutation({
    mutationFn: async ({ orc, itens }: { orc: OrcPayload; itens: OrcamentoItem[] }) => {
      const { data, error } = await supabase
        .from('orcamentos')
        .insert(orc)
        .select()
        .single();
      if (error) throw error;

      const id = (data as Orcamento).id;

      const { error: iErr } = await supabase.rpc('salvar_itens_orcamento', {
        p_orcamento_id: id,
        p_itens: serializarItens(itens),
      });
      if (iErr) throw iErr;

      return data as Orcamento;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['orcamentos'] }); toast.success('Orçamento salvo!'); },
    onError:   (e: any) => toast.error(e.message),
  });

  const atualizar = useMutation({
    mutationFn: async ({
      id,
      orc,
      itens,
    }: {
      id: string;
      orc: Partial<OrcPayload>;
      itens?: OrcamentoItem[];
    }) => {
      const { error } = await supabase
        .from('orcamentos')
        .update({ ...orc, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;

      if (itens !== undefined) {
        const { error: iErr } = await supabase.rpc('salvar_itens_orcamento', {
          p_orcamento_id: id,
          p_itens: serializarItens(itens),
        });
        if (iErr) throw iErr;
      }
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['orcamentos'] }); toast.success('Orçamento atualizado!'); },
    onError:   (e: any) => toast.error(e.message),
  });

  const atualizarStatus = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: StatusOrcamento }) => {
      const { error } = await supabase.from('orcamentos').update({ status }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['orcamentos'] }),
    onError:   (e: any) => toast.error(e.message),
  });

  const converterEmVenda = useMutation({
    mutationFn: async ({ orc, itens }: { orc: Orcamento; itens: OrcamentoItem[] }) => {
      // "Sem cliente" no Orçamento é cliente_id nulo + nome placeholder
      // ('Cliente não identificado'), não uma coluna própria — ver
      // SEM_CLIENTE_LABEL em Orcamentos.tsx. Já em Venda é o campo
      // consumidor_final (coluna NOT NULL com DEFAULT true no banco!),
      // com seu próprio placeholder ('Cliente sem cadastro'). Sem mapear
      // isso explicitamente aqui, toda venda criada por conversão caía no
      // default do banco (true) e nascia marcada "Cliente sem cadastro"
      // mesmo quando o orçamento tinha um cliente real vinculado — o nome
      // aparecia certo no topo da tela, mas o checkbox vinha marcado errado.
      // Confere no banco (e não na tela, que pode estar desatualizada): se outro usuário já converteu
      // esse orçamento, não cria uma segunda venda.
      const { data: atual } = await supabase.from('orcamentos').select('status,venda_id').eq('id', orc.id).maybeSingle();
      if (atual?.status === 'convertido') {
        qc.invalidateQueries({ queryKey: ['orcamentos'] });
        qc.invalidateQueries({ queryKey: ['vendas'] });
        throw new Error('Este orçamento já foi convertido em venda por outro usuário. Atualizei a lista.');
      }

      const orcSemCliente = !orc.cliente_id;

      // Previsão de entrega pelos prazos dos produtos (média dos distintos)
      const idsProd = Array.from(new Set(itens.map(i => i.produto_id).filter((x): x is string => !!x)));
      let dataEntregaPrev: string | null = null;
      if (idsProd.length) {
        const { data: prods } = await supabase.from('produtos').select('id,prazo_entrega_dias').in('id', idsProd);
        const dias = prazoEstimadoDias(itens, new Map((prods ?? []).map((p: any) => [p.id, p.prazo_entrega_dias])));
        if (dias) dataEntregaPrev = dataEntregaPrevista(dias);
      }

      // 1. Cria a venda
      const { data: venda, error: vErr } = await supabase
        .from('vendas')
        .insert({
          cliente_nome:     orcSemCliente ? 'Cliente sem cadastro' : orc.cliente_nome,
          cliente_id:       orc.cliente_id ?? null,
          solicitante:      (orc as any).solicitante ?? null,
          consumidor_final: orcSemCliente,
          status:       'aprovado',
          desconto:     orc.desconto ?? 0,
          observacoes:  orc.observacoes,
          tipo:         tituloVenda(orc.tipo),
          vendedor:     orc.vendedor ?? null,
          orcamento_origem_id:     orc.id,
          orcamento_origem_numero: orc.numero ?? null,
          vendedor_id:  orc.vendedor_id ?? null,
          valor_total:  orc.total ?? 0,
          data_venda:   new Date().toISOString().split('T')[0],
          data_entrega: dataEntregaPrev,
        })
        .select()
        .single();
      if (vErr) throw vErr;

      const vendaId = (venda as any).id;

      // 2. Salva itens da venda — propaga produto_id vindo do item do orçamento
      // Placa entra na venda como "Placa L×A m" (não como o material) e a configuração vai no
      // detalhe_placa; item comum mantém o nome do produto e leva as medidas (ex.: 5 × 5 cm) em obs.
      const itensMapeados = itens.map(i => ({
        produto_id:     i.produto_id     ?? null,
        descricao:      i.tipo_calculo === 'placa' ? nomeItemPlaca(i.descricao) : i.descricao,
        quantidade:     i.quantidade,
        preco_unitario: i.preco_unitario,
        desconto:       Number(i.desconto ?? 0),
        desconto_valor: Number(i.desconto_valor ?? 0),
        obs:            i.tipo_calculo === 'placa' ? null : medidasDoItemOrcamento(i),
        unidade:        'un',
        total:          i.total,
        acabamento_id:          i.acabamento_id          ?? null,
        acabamento_qtd_estoque: i.acabamento_qtd_estoque ?? null,
        detalhe_placa:          i.detalhe_placa          ?? null,
        detalhe_instalacao:     i.detalhe_instalacao     ?? null,
        // custo por peça (orçamento guarda por m² quando tem área); sem isso o item chegava sem custo na venda
        custo_unitario: i.custo_unitario != null
          ? Math.round(Number(i.custo_unitario) * (i.area_m2 != null && i.tipo_calculo !== 'placa' ? Number(i.area_m2) : 1) * 10000) / 10000
          : null,
      }));

      const { error: iErr } = await supabase.rpc('salvar_itens_venda', {
        p_venda_id: vendaId,
        p_itens: itensMapeados,
      });
      if (iErr) throw iErr;
      void avisarFaltaDeEstoque(vendaId);

      // 3. Marca orçamento como convertido
      // (a ordem de produção na fila é criada automaticamente por um
      // gatilho no banco assim que a venda é inserida — funciona pra
      // qualquer caminho de criação de venda, não só esse aqui)
      const { data: marcados, error: uErr } = await supabase
        .from('orcamentos')
        .update({ status: 'convertido', venda_id: vendaId })
        .eq('id', orc.id)
        .select('id');
      if (uErr) throw uErr;
      if (!marcados || marcados.length === 0) {
        throw new Error('A venda foi criada, mas não consegui marcar o orçamento como convertido (sem permissão?). Avise o administrador.');
      }

      return vendaId;
    },
    onSuccess: (vendaId) => {
      qc.invalidateQueries({ queryKey: ['orcamentos'] });
      qc.invalidateQueries({ queryKey: ['vendas'] });
      qc.invalidateQueries({ queryKey: ['venda-itens', vendaId] });
      qc.invalidateQueries({ queryKey: ['producao'] });
      toast.success('Orçamento convertido em venda e enviado pra fila de produção!');
    },
    onError: (e: any) => toast.error(e.message),
  });

  const deletar = useMutation({
    mutationFn: async (id: string) => {
      await supabase.from('orcamento_itens').delete().eq('orcamento_id', id);
      const { error } = await supabase.from('orcamentos').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['orcamentos'] }); toast.success('Orçamento removido.'); },
    onError:   (e: any) => toast.error(e.message),
  });

  return {
    ...query,
    criar:            criar.mutateAsync,
    atualizar:        atualizar.mutateAsync,
    atualizarStatus:  atualizarStatus.mutate,
    converterEmVenda: converterEmVenda.mutateAsync,
    deletar:          deletar.mutate,
    isSaving:         criar.isPending || atualizar.isPending,
    isConvertendo:    converterEmVenda.isPending,
  };
}

export function useOrcamentoItens(orcId: string | null) {
  return useQuery({
    queryKey: ['orcamento-itens', orcId],
    enabled: !!orcId,
    queryFn: async (): Promise<OrcamentoItem[]> => {
      const { data, error } = await supabase
        .from('orcamento_itens')
        .select('*')
        .eq('orcamento_id', orcId!);
      if (error) throw error;
      return data ?? [];
    },
  });
}
