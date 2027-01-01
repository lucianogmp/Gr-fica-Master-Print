// Pergunta "só esta, esta e as próximas, ou todas?" quando o lançamento é uma parcela de um grupo.
import { useState, useCallback, useRef, type ReactNode } from 'react';
import { Modal } from '../ui/Modal';
import type { Lancamento } from '../../types/financeiro';

export type Escopo = 'uma' | 'proximas' | 'todas';
type Acao = 'editar' | 'excluir';

const SEM_SUFIXO = /\s*\(\d+\/\d+\)\s*$/;
export const descricaoBase = (d: string) => d.replace(SEM_SUFIXO, '').trim();

/** Outras parcelas do grupo que seriam afetadas (só as que ainda não foram pagas). */
export function parcelasAfetadas(lista: Lancamento[], atual: Lancamento, escopo: Escopo): Lancamento[] {
  if (escopo === 'uma' || !atual.grupo_recorrencia) return [];
  return lista.filter(l => l.grupo_recorrencia === atual.grupo_recorrencia && l.id !== atual.id
    && (l.status === 'pendente' || l.status === 'atrasado')
    && (escopo === 'todas' || (l.parcela_num ?? 0) >= (atual.parcela_num ?? 0)));
}

export const ehParcela = (l?: Lancamento | null) => !!l?.grupo_recorrencia && (l.total_parcelas ?? 0) > 1;

export function useEscopoParcelas(lista: Lancamento[]) {
  const [estado, setEstado] = useState<{ acao: Acao; atual: Lancamento } | null>(null);
  const resolver = useRef<((e: Escopo | null) => void) | null>(null);

  const perguntar = useCallback((acao: Acao, atual: Lancamento) => new Promise<Escopo | null>(res => {
    resolver.current = res;
    setEstado({ acao, atual });
  }), []);

  function responder(e: Escopo | null) { resolver.current?.(e); resolver.current = null; setEstado(null); }

  let modal: ReactNode = null;
  if (estado) {
    const { acao, atual } = estado;
    const nProx = parcelasAfetadas(lista, atual, 'proximas').length;
    const nTodas = parcelasAfetadas(lista, atual, 'todas').length;
    const verbo = acao === 'editar' ? 'Alterar' : 'Excluir';
    const opcoes: { e: Escopo; titulo: string; desc: string }[] = [
      { e: 'uma', titulo: `${verbo} só esta parcela`, desc: `Parcela ${atual.parcela_num}/${atual.total_parcelas}.` },
      ...(nProx > 0 ? [{ e: 'proximas' as Escopo, titulo: `${verbo} esta e as próximas`, desc: `Esta + ${nProx} parcela(s) seguinte(s) ainda não paga(s).` }] : []),
      ...(nTodas > nProx ? [{ e: 'todas' as Escopo, titulo: `${verbo} todas as parcelas`, desc: `Esta + ${nTodas} outra(s) não paga(s), inclusive as anteriores.` }] : []),
    ];
    modal = (
      <Modal open onClose={() => responder(null)} title={`${atual.descricao}`} maxWidth="420px"
        actions={<button onClick={() => responder(null)} className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg text-sm font-medium transition-all">Cancelar</button>}>
        <p className="text-sm text-gray-400 mb-3">Este lançamento faz parte de um parcelamento/repetição. O que você quer {acao === 'editar' ? 'alterar' : 'excluir'}?</p>
        <div className="space-y-2">
          {opcoes.map(o => (
            <button key={o.e} onClick={() => responder(o.e)}
              className={`w-full text-left bg-[#111827] hover:bg-gray-800 border border-gray-700 rounded-lg px-3 py-2 transition-all ${acao === 'excluir' && o.e !== 'uma' ? 'hover:border-red-500' : 'hover:border-blue-500'}`}>
              <p className="text-sm font-semibold text-white">{o.titulo}</p>
              <p className="text-xs text-gray-400">{o.desc}</p>
            </button>
          ))}
        </div>
        <p className="text-[11px] text-gray-500 mt-3">
          Parcelas <b>já pagas</b> nunca são alteradas nem excluídas em lote (o dinheiro já movimentou o caixa).
          {acao === 'editar' && ' Nas outras parcelas mudam: descrição, valor, categoria, forma de pagamento, cliente/fornecedor e observações — vencimento, status e conta ficam como estão.'}
        </p>
      </Modal>
    );
  }
  return { perguntar, modal };
}
