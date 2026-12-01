import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { situacaoPedidoSite, ehEmAberto, foiCanceladoPeloCliente, type Situacao } from '../pages/lojaVirtual/situacaoPedido';

export interface PedidoSite {
  id: string;
  numero: number | null;
  cliente_nome: string;
  total: number | null;
  status: string;
  created_at: string;
  loja_visto_em: string | null;
  venda_id: string | null;
  observacoes?: string | null;
  /** Mesma situação da tela Loja virtual */
  situacao: Situacao;
  /** Cancelado pelo cliente no site (e não recusado pela gráfica) */
  canceladoCliente: boolean;
}

/** Pedidos vindos do site (orçamentos com origem 'loja'): resumo do mês + os ainda não vistos. */
export function usePedidosSite(mes: string, ativo = true) {
  return useQuery({
    enabled: ativo,
    queryKey: ['pedidos-site', mes],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('orcamentos')
        .select('id,numero,cliente_nome,total,status,created_at,loja_visto_em,venda_id,observacoes,codigo_rastreio')
        .eq('origem', 'loja')
        .order('created_at', { ascending: false })
        .limit(300);
      if (error) throw error;
      const brutos = (data ?? []) as any[];
      // Situação igual à da tela Loja virtual: precisa do pagamento online e do andamento da venda
      const ids = brutos.map(o => o.id);
      const vIds = brutos.map(o => o.venda_id).filter(Boolean);
      const [pg, vd, rs] = await Promise.all([
        ids.length ? supabase.from('loja_pagamentos').select('orcamento_id,status').in('orcamento_id', ids) : Promise.resolve({ data: [] as any[] }),
        vIds.length ? supabase.from('vendas').select('id,status').in('id', vIds) : Promise.resolve({ data: [] as any[] }),
        ids.length ? supabase.from('loja_rastreio_cache').select('orcamento_id,codigo,entregue').in('orcamento_id', ids) : Promise.resolve({ data: [] as any[] }),
      ]);
      const rsPor = new Map((rs.data ?? []).map((r: any) => [r.orcamento_id, r]));
      const pgPor = new Map((pg.data ?? []).map((g: any) => [g.orcamento_id, g.status as string]));
      const vdPor = new Map((vd.data ?? []).map((v: any) => [v.id, v.status as string]));
      const todos: PedidoSite[] = brutos.map(o => ({
        ...o,
        situacao: situacaoPedidoSite({ status: o.status, venda_id: o.venda_id, pagamentoStatus: pgPor.get(o.id), vendaStatus: vdPor.get(o.venda_id),
          codigoRastreio: o.codigo_rastreio,
          rastreioEntregue: (() => { const r: any = rsPor.get(o.id); return !!r && r.codigo === String(o.codigo_rastreio ?? '').trim().toUpperCase() && !!r.entregue; })() }),
        canceladoCliente: o.status === 'recusado' && foiCanceladoPeloCliente(o.observacoes),
      }));
      const mesLocal = (iso: string) => {
        const d = new Date(iso);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      };
      const doMes = todos.filter(p => mesLocal(p.created_at) === mes);
      // Mesmas regras da aba da Loja virtual: cancelado não entra; "Em aberto" inclui o pago em produção; "Concluídos" = entregues
      const validos = doMes.filter(p => p.situacao !== 'recusado');
      const concluidos = doMes.filter(p => p.situacao === 'concluido');
      const enviados = doMes.filter(p => p.situacao === 'enviado');
      const emAberto = doMes.filter(p => ehEmAberto(p.situacao));
      const soma = (l: PedidoSite[]) => l.reduce((s, p) => s + Number(p.total ?? 0), 0);
      return {
        doMes,
        qtd: validos.length,
        valorTotal: soma(validos),
        qtdConvertidos: concluidos.length,
        valorConvertidos: soma(concluidos),
        qtdEnviados: enviados.length,
        valorEnviados: soma(enviados),
        qtdEmAberto: emAberto.length,
        valorEmAberto: soma(emAberto),
        // Avisos: pedidos que ninguém abriu ainda (independe do mês).
        novos: todos.filter(p => !p.loja_visto_em && p.situacao !== 'recusado' && p.situacao !== 'concluido' && p.situacao !== 'enviado'),
        recentes: validos.slice(0, 4),
      };
    },
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 60 * 1000,
  });
}
