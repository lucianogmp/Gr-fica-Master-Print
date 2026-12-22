import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import type { ItemShopee, PedidoShopee, ProdutoMini, Vinculo } from '../pages/shopee/shopeeBase';

/** Lê uma tabela inteira em páginas de 1000 (o limite padrão da API). */
async function lerTudo<T>(consulta: (de: number, ate: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>, max = 10000): Promise<T[]> {
  const out: T[] = [];
  for (let de = 0; de < max; de += 1000) {
    const { data, error } = await consulta(de, de + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export function useShopeePedidos() {
  return useQuery({
    queryKey: ['shopee', 'pedidos'],
    queryFn: async () => {
      const pedidos = (await lerTudo<PedidoShopee>((a, b) =>
        supabase.from('shopee_pedidos').select('*').order('criado_em', { ascending: false }).range(a, b))
      ).map(p => ({ ...p, total: Number(p.total) }));
      const itens = (await lerTudo<ItemShopee>((a, b) =>
        supabase.from('shopee_pedido_itens').select('*').order('id').range(a, b))
      ).map(i => ({ ...i, preco: Number(i.preco) }));
      return { pedidos, itens };
    },
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

export function useShopeeProdutosEVinculos() {
  return useQuery({
    queryKey: ['shopee', 'produtos-vinculos'],
    queryFn: async () => {
      const [produtos, vinc] = await Promise.all([
        lerTudo<ProdutoMini>((a, b) => supabase.from('produtos').select('id,nome,sku').order('nome').range(a, b)),
        supabase.from('shopee_vinculos').select('item_id,model_id,produto_id,fator'),
      ]);
      if (vinc.error) throw new Error(vinc.error.message);
      return { produtos, vinculos: ((vinc.data ?? []) as Vinculo[]).map(v => ({ ...v, fator: Number(v.fator) })) };
    },
  });
}

export type ItemSemVinculo = {
  item_id: number; model_id: number; sku: string | null; nome: string | null; variacao: string | null;
  qtd_vendida: number; pedidos: number; ultimo_pedido: string;
};
export function useShopeeSemVinculo() {
  return useQuery({
    queryKey: ['shopee', 'sem-vinculo'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('shopee_itens_sem_vinculo');
      if (error) throw new Error(error.message);
      return (data ?? []) as ItemSemVinculo[];
    },
    refetchInterval: 60_000,
  });
}

export type EstadoShopee = { conectado: boolean; configurado: boolean; ultimo_sync: string | null; ultimo_erro: string | null };
export function useShopeeEstado() {
  return useQuery({
    queryKey: ['shopee', 'estado'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('shopee_estado');
      if (error) throw new Error(error.message);
      return data as EstadoShopee;
    },
    refetchInterval: 60_000,
  });
}
