// Situação de um pedido do site (loja virtual). Fica aqui para a tela Loja virtual e o painel (dashboard)
// seguirem exatamente a mesma regra.
export type Situacao = 'novo' | 'aguardando' | 'pago' | 'venda' | 'concluido' | 'recusado';

export function situacaoPedidoSite(p: { status: string; venda_id: string | null; pagamentoStatus?: string | null; vendaStatus?: string | null }): Situacao {
  if (p.status === 'recusado') return 'recusado';
  if (p.status === 'convertido' || p.venda_id) return p.vendaStatus === 'entregue' ? 'concluido' : 'venda';
  if (p.pagamentoStatus === 'pago') return 'pago';
  if (p.pagamentoStatus === 'aguardando') return 'aguardando';
  return 'novo';
}

/** "Em aberto": o que ainda precisa de atenção (novo, pago aguardando aprovação, venda em produção/pronta). Cancelado e aguardando pagamento ficam de fora. */
export const ehEmAberto = (s: Situacao) => s === 'novo' || s === 'pago' || s === 'venda';

export const foiCanceladoPeloCliente = (observacoes: string | null | undefined) => (observacoes ?? '').includes('CANCELADO PELO CLIENTE');
