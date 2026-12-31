// Descobre para quais telefones dá para enviar um orçamento/venda:
// o do solicitante (pessoa da empresa — contato do CRM ou cliente vinculado à empresa) e o da empresa.
import { supabase } from './supabase';

export interface TelefoneEnvio { rotulo: string; nome: string; telefone: string; tipo: 'solicitante' | 'cliente' }

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const temFone = (t?: string | null) => (t ?? '').replace(/\D/g, '').length >= 8;

/** Solicitante primeiro (preferência), depois o cliente/empresa. Só entram os que têm telefone. */
export async function telefonesParaEnvio(clienteId: string | null | undefined, solicitante: string | null | undefined, telefoneClienteCache?: string | null): Promise<TelefoneEnvio[]> {
  const lista: TelefoneEnvio[] = [];
  const sol = (solicitante ?? '').trim();
  let clienteNome = '';
  let clienteFone = telefoneClienteCache ?? null;

  if (clienteId) {
    const { data } = await supabase.from('clientes').select('nome, telefone').eq('id', clienteId).maybeSingle();
    if (data) { clienteNome = data.nome ?? ''; clienteFone = data.telefone ?? clienteFone; }
  }

  if (sol && clienteId) {
    const alvo = norm(sol);
    const [{ data: cts }, { data: pes }] = await Promise.all([
      supabase.from('contatos').select('nome, telefone').eq('cliente_id', clienteId),
      supabase.from('clientes').select('nome, telefone').eq('empresa_id', clienteId),
    ]);
    const achou = [...(pes ?? []), ...(cts ?? [])].find((p: any) => norm(p.nome ?? '') === alvo && temFone(p.telefone));
    if (achou) lista.push({ rotulo: `Solicitante: ${achou.nome}`, nome: achou.nome, telefone: achou.telefone, tipo: 'solicitante' });
  }
  if (temFone(clienteFone) && !lista.some(l => l.telefone.replace(/\D/g, '') === (clienteFone ?? '').replace(/\D/g, ''))) {
    lista.push({ rotulo: `Cliente/empresa: ${clienteNome || 'cliente'}`, nome: clienteNome, telefone: clienteFone!, tipo: 'cliente' });
  }
  return lista;
}
