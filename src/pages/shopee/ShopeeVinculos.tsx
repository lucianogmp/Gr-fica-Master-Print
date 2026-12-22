import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Link2, Trash2 } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { correspondeABuscaEmCampos } from '../../lib/buscaFlexivel';
import { useShopeeProdutosEVinculos, useShopeeSemVinculo, type ItemSemVinculo } from '../../hooks/useShopee';
import type { ItemShopee, ProdutoMini } from './shopeeBase';

/** Escolhe um produto do ERP digitando parte do nome ou do SKU. */
function EscolherProduto({ produtos, valor, onChange }: { produtos: ProdutoMini[]; valor: ProdutoMini | null; onChange: (p: ProdutoMini | null) => void }) {
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState(false);
  const achados = useMemo(
    () => (busca.trim() ? produtos.filter(p => correspondeABuscaEmCampos([p.nome, p.sku], busca)).slice(0, 8) : []),
    [produtos, busca],
  );
  if (valor) {
    return (
      <button type="button" onClick={() => { onChange(null); setBusca(''); }} title="Trocar produto"
        className="text-left text-xs bg-[#111827] border border-gray-700 rounded-lg px-2 py-1.5 text-white max-w-full truncate hover:border-blue-500">
        {valor.nome}{valor.sku ? <span className="text-gray-500"> · {valor.sku}</span> : null}
      </button>
    );
  }
  return (
    <div className="relative">
      <input value={busca} onChange={e => { setBusca(e.target.value); setAberto(true); }} onFocus={() => setAberto(true)}
        placeholder="Buscar produto do ERP (nome ou SKU)" aria-label="Buscar produto do ERP"
        className="w-full md:w-72 bg-[#111827] border border-gray-700 rounded-lg px-2 py-1.5 text-base md:text-xs text-white" />
      {aberto && achados.length > 0 && (
        <ul className="absolute z-20 mt-1 w-full md:w-80 bg-[#1f2937] border border-gray-600 rounded-lg shadow-xl max-h-60 overflow-auto">
          {achados.map(p => (
            <li key={p.id}>
              <button type="button" onClick={() => { onChange(p); setAberto(false); }}
                className="w-full text-left px-2.5 py-1.5 text-xs text-gray-200 hover:bg-gray-700">
                {p.nome}{p.sku ? <span className="text-gray-500"> · {p.sku}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function LinhaSemVinculo({ it, produtos, aoVincular }: { it: ItemSemVinculo; produtos: ProdutoMini[]; aoVincular: () => void }) {
  const [produto, setProduto] = useState<ProdutoMini | null>(null);
  const [fator, setFator] = useState('1');
  const [salvando, setSalvando] = useState(false);
  const f = Number(fator.replace(',', '.'));

  async function vincular() {
    if (!produto || !(f > 0)) return;
    setSalvando(true);
    const { error } = await supabase.from('shopee_vinculos').upsert(
      { item_id: it.item_id, model_id: it.model_id, produto_id: produto.id, fator: f }, { onConflict: 'item_id,model_id' });
    if (error) { setSalvando(false); toast.error(error.message); return; }
    const r = await supabase.rpc('shopee_reaplicar_estoque');
    setSalvando(false);
    if (r.error) toast.error(`Vinculado, mas não consegui ajustar o estoque: ${r.error.message}`);
    else toast.success('Vinculado. Estoque dos pedidos já ajustado.');
    aoVincular();
  }

  return (
    <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 flex flex-col md:flex-row md:items-center gap-2 md:gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-white truncate">{it.nome ?? 'Item'}{it.variacao ? ` — ${it.variacao}` : ''}</p>
        <p className="text-[11px] text-gray-500">
          SKU: {it.sku ? <b className="text-gray-300">{it.sku}</b> : <i>sem SKU</i>} · {it.qtd_vendida} un. em {it.pedidos} pedido(s)
        </p>
      </div>
      <EscolherProduto produtos={produtos} valor={produto} onChange={setProduto} />
      <label className="flex items-center gap-1 text-[11px] text-gray-400" title="Quantas unidades do produto do ERP saem por unidade vendida (use mais de 1 para kits)">
        ×
        <input value={fator} onChange={e => setFator(e.target.value)} inputMode="decimal" aria-label="Quantidade por unidade vendida"
          className="w-12 bg-[#111827] border border-gray-700 rounded-lg px-1.5 py-1.5 text-base md:text-xs text-white text-center" />
      </label>
      <button onClick={vincular} disabled={!produto || !(f > 0) || salvando}
        className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 justify-center">
        <Link2 className="w-3.5 h-3.5" /> {salvando ? 'Vinculando…' : 'Vincular'}
      </button>
    </div>
  );
}

export function ShopeeVinculos({ itens }: { itens: ItemShopee[] }) {
  const qc = useQueryClient();
  const { data: base } = useShopeeProdutosEVinculos();
  const { data: sem = [], isLoading } = useShopeeSemVinculo();
  const produtos = base?.produtos ?? [];
  const vinculos = base?.vinculos ?? [];
  const nomeItem = (item_id: number, model_id: number) => {
    const i = itens.find(x => x.item_id === item_id && x.model_id === model_id);
    return i ? `${i.nome ?? 'Item'}${i.variacao ? ` — ${i.variacao}` : ''}` : `Anúncio ${item_id}${model_id ? ` / ${model_id}` : ''}`;
  };
  const atualizar = () => qc.invalidateQueries({ queryKey: ['shopee'] });

  async function remover(item_id: number, model_id: number) {
    const { error } = await supabase.from('shopee_vinculos').delete().eq('item_id', item_id).eq('model_id', model_id);
    if (error) return toast.error(error.message);
    const r = await supabase.rpc('shopee_reaplicar_estoque');
    if (r.error) toast.error(r.error.message); else toast.success('Vínculo removido.');
    atualizar();
  }

  return (
    <div className="space-y-5">
      <p className="text-xs text-gray-500">
        Se o SKU do anúncio na Shopee for igual ao SKU do produto no ERP, o vínculo é automático. Os itens abaixo ainda não casaram:
        escolha o produto uma vez e todos os pedidos (passados e futuros) desse anúncio passam a dar baixa no estoque.
      </p>

      <section className="space-y-2">
        <h2 className="text-sm font-bold text-white">Sem vínculo {sem.length > 0 && <span className="text-amber-400">({sem.length})</span>}</h2>
        {isLoading ? <p className="text-xs text-gray-500">Carregando…</p> : sem.length === 0 ? (
          <p className="text-xs text-gray-500 bg-[#1f2937] border border-gray-700 rounded-xl p-4">Tudo vinculado. Itens novos que não casarem pelo SKU aparecem aqui.</p>
        ) : sem.map(it => (
          <LinhaSemVinculo key={`${it.item_id}:${it.model_id}`} it={it} produtos={produtos} aoVincular={atualizar} />
        ))}
      </section>

      {vinculos.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-bold text-white">Vínculos manuais ({vinculos.length})</h2>
          {vinculos.map(v => {
            const p = produtos.find(x => x.id === v.produto_id);
            return (
              <div key={`${v.item_id}:${v.model_id}`} className="bg-[#1f2937] border border-gray-700 rounded-xl px-3 py-2 flex items-center gap-3 text-xs">
                <span className="min-w-0 flex-1 truncate text-gray-300">{nomeItem(v.item_id, v.model_id)}</span>
                <span className="text-gray-500">→</span>
                <span className="min-w-0 flex-1 truncate text-white font-bold">{p?.nome ?? 'Produto removido'}{v.fator !== 1 ? ` (× ${v.fator})` : ''}</span>
                <button onClick={() => remover(v.item_id, v.model_id)} title="Remover vínculo" aria-label="Remover vínculo"
                  className="p-1.5 rounded-md text-gray-500 hover:text-red-400 hover:bg-gray-700"><Trash2 className="w-4 h-4" /></button>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}
