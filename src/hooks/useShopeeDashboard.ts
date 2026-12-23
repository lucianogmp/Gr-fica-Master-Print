import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { ABAS_SHOPEE, contaComoVenda, type PedidoShopee } from '../pages/shopee/shopeeBase';

/** Números do mês atual para o quadro da dashboard (leve: só pedidos do mês, sem itens). */
export function useShopeeDashboard(ativo: boolean) {
  return useQuery({
    queryKey: ['shopee', 'dashboard'],
    enabled: ativo,
    refetchInterval: 60_000,
    queryFn: async () => {
      const hoje = new Date();
      const inicio = new Date(hoje.getFullYear(), hoje.getMonth(), 1).toISOString();
      const { data, error } = await supabase.from('shopee_pedidos')
        .select('order_sn,status,comprador,total,criado_em').gte('criado_em', inicio).order('criado_em', { ascending: false }).limit(1000);
      if (error) throw new Error(error.message);
      const lista = ((data ?? []) as Pick<PedidoShopee, 'order_sn' | 'status' | 'comprador' | 'total' | 'criado_em'>[]).map(p => ({ ...p, total: Number(p.total) }));
      const soma = (l: typeof lista) => l.reduce((s, p) => s + p.total, 0);
      const doGrupo = (id: string) => lista.filter(p => ABAS_SHOPEE.find(a => a.id === id)!.passa(p.status));
      const vendas = lista.filter(p => contaComoVenda(p.status));
      const abertos = doGrupo('abertos'), enviados = doGrupo('enviados'), concluidos = doGrupo('concluidos');
      return {
        qtd: vendas.length, valorTotal: soma(vendas),
        qtdEmAberto: abertos.length, valorEmAberto: soma(abertos),
        qtdEnviados: enviados.length, valorEnviados: soma(enviados),
        qtdConcluidos: concluidos.length, valorConcluidos: soma(concluidos),
        recentes: vendas.slice(0, 8),
      };
    },
  });
}
