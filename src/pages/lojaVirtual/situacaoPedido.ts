// Situação de um pedido do site (loja virtual). Fica aqui para a tela Loja virtual e o painel (dashboard)
// seguirem exatamente a mesma regra.
export type Situacao = 'novo' | 'aguardando' | 'pago' | 'venda' | 'enviado' | 'concluido' | 'recusado';

export function situacaoPedidoSite(p: {
  status: string; venda_id: string | null; pagamentoStatus?: string | null; vendaStatus?: string | null;
  /** Código de rastreio já digitado no pedido */
  codigoRastreio?: string | null;
  /** Os Correios já registraram a entrega desse código */
  rastreioEntregue?: boolean | null;
}): Situacao {
  if (p.status === 'recusado') return 'recusado';
  if (p.status === 'convertido' || p.venda_id) {
    // Com código de rastreio, quem manda é o rastreio: segue "Enviado" até os Correios confirmarem a entrega.
    // (Marcar a venda como entregue no ERP quando posta nos Correios não conclui o pedido da loja.)
    if (p.codigoRastreio?.trim()) return p.rastreioEntregue ? 'concluido' : 'enviado';
    return p.vendaStatus === 'entregue' ? 'concluido' : 'venda';
  }
  if (p.pagamentoStatus === 'pago') return 'pago';
  if (p.pagamentoStatus === 'aguardando') return 'aguardando';
  return 'novo';
}

/** "Em aberto": o que ainda precisa de atenção (novo, pago aguardando aprovação, venda em produção/pronta). Cancelado e aguardando pagamento ficam de fora. */
export const ehEmAberto = (s: Situacao) => s === 'novo' || s === 'pago' || s === 'venda';

export const foiCanceladoPeloCliente = (observacoes: string | null | undefined) => (observacoes ?? '').includes('CANCELADO PELO CLIENTE');
