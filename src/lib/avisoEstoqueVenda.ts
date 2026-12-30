import toast from 'react-hot-toast';
import { supabase } from './supabase';

/**
 * Depois de salvar uma venda, avisa se alguma matéria-prima não tem saldo para ela.
 * Só avisa: a venda já está salva (o estoque pode chegar antes da produção/entrega).
 */
export async function avisarFaltaDeEstoque(vendaId: string) {
  try {
    const { data, error } = await supabase.rpc('estoque_faltante_venda', { p_venda_id: vendaId });
    if (error || !data || data.length === 0) return;
    const fmt = (n: number) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    const linhas = (data as { nome: string; unidade: string; falta: number; saldo: number }[]).map(
      d => `• ${d.nome}: faltam ${fmt(d.falta)} ${d.unidade ?? ''} (saldo ${fmt(d.saldo)})`,
    );
    toast(
      `⚠️ Estoque insuficiente para esta venda — ela foi salva normalmente:\n${linhas.join('\n')}`,
      { duration: 12000, style: { whiteSpace: 'pre-line', maxWidth: 460, border: '1px solid #eab308' } },
    );
  } catch { /* o aviso nunca pode atrapalhar o salvamento */ }
}
