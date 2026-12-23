// Loja virtual › Shopee: espelho SOMENTE LEITURA dos pedidos da Shopee (status, itens, rastreio) + gráficos + vínculos com o estoque.
// O status e as notas são feitos na Shopee; o ERP só mostra e dá baixa no estoque.
import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ShoppingBag, AlertTriangle, Search, Link2Off } from 'lucide-react';
import { Modal } from '../components/ui/Modal';
import { MonthInput } from '../components/ui/MonthInput';
import { correspondeABuscaEmCampos } from '../lib/buscaFlexivel';
import { moeda, useOcultarValores, MASCARA } from '../lib/privacidade';
import { usePersistente } from '../hooks/usePersistente';
import { useShopeeEstado, useShopeePedidos, useShopeeProdutosEVinculos, useShopeeSemVinculo } from '../hooks/useShopee';
import { ShopeeGraficos } from './shopee/ShopeeGraficos';
import { ShopeeVinculos } from './shopee/ShopeeVinculos';
import {
  ABAS_SHOPEE, contaComoVenda, diaLocal, produtoDoItem, statusCor, statusTexto, type AbaShopee, type PedidoShopee,
} from './shopee/shopeeBase';

const ymAtual = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const dataHora = (s: string | null) => (s ? new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');

export function LojaShopee() {
  const oculto = useOcultarValores();
  const m = (v: number) => (oculto ? MASCARA : moeda(v));
  const { data, isLoading, error } = useShopeePedidos();
  const { data: base } = useShopeeProdutosEVinculos();
  const { data: sem = [] } = useShopeeSemVinculo();
  const { data: estado } = useShopeeEstado();
  const [visao, setVisao] = usePersistente<'pedidos' | 'graficos' | 'vinculos'>('shopee-visao', 'pedidos');
  const [aba, setAba] = usePersistente<AbaShopee>('shopee-aba', 'abertos');
  const [mes, setMes] = usePersistente<string | null>('shopee-mes', ymAtual());
  const [busca, setBusca] = useState('');
  const [aberto, setAberto] = useState<PedidoShopee | null>(null);

  const pedidos = data?.pedidos ?? [];
  const itens = data?.itens ?? [];
  const itensPor = useMemo(() => {
    const mapa = new Map<string, typeof itens>();
    for (const i of itens) mapa.set(i.order_sn, [...(mapa.get(i.order_sn) ?? []), i]);
    return mapa;
  }, [itens]);
  const produtos = base?.produtos ?? [];
  const vinculos = base?.vinculos ?? [];
  const textoItens = (sn: string) => (itensPor.get(sn) ?? []).map(i => `${i.quantidade}× ${i.nome ?? 'Item'}${i.variacao ? ` (${i.variacao})` : ''}`).join(', ');

  const buscando = busca.trim() !== '';
  const doPeriodo = pedidos.filter(p => buscando || !mes || diaLocal(p.criado_em).startsWith(mes));
  const filtrados = doPeriodo
    .filter(p => !buscando || correspondeABuscaEmCampos([p.order_sn, p.comprador, p.rastreio, textoItens(p.order_sn)], busca))
    .filter(p => buscando || (ABAS_SHOPEE.find(a => a.id === aba)?.passa(p.status) ?? true));
  const contagem = (id: AbaShopee) => doPeriodo.filter(p => ABAS_SHOPEE.find(a => a.id === id)!.passa(p.status)).length;
  const deslocarMes = (n: number) => {
    const [a, mm] = (mes ?? ymAtual()).split('-').map(Number); const d = new Date(a, mm - 1 + n, 1);
    setMes(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  };
  const semVinculoDoPedido = (sn: string) => (itensPor.get(sn) ?? []).some(i => !produtoDoItem(i, vinculos, produtos));

  const vendasMes = doPeriodo.filter(p => contaComoVenda(p.status));
  const totalMes = vendasMes.reduce((s, p) => s + p.total, 0);

  return (
    <div className="p-3 md:p-6 space-y-3 md:space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-black text-white flex items-center gap-2"><ShoppingBag className="w-5 h-5 text-orange-400" /> Shopee</h1>
          <p className="text-xs text-gray-500">Espelho dos pedidos da Shopee. Status, nota e envio são feitos lá; aqui você acompanha e o estoque baixa sozinho.</p>
        </div>
        <div className="bg-[#1f2937] border border-gray-700 rounded-lg px-3 py-2 text-xs">
          <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">{mes ? 'No mês' : 'Total'}</p>
          <p className="font-black text-orange-400 tabular-nums">{vendasMes.length} pedidos · {m(totalMes)}</p>
        </div>
      </div>

      {estado && !estado.conectado && (
        <div className="flex gap-2 items-start bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 text-xs text-amber-200" role="status">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>{estado.configurado
            ? 'Falta autorizar a loja na Shopee. Assim que for autorizada, os pedidos começam a aparecer aqui sozinhos.'
            : 'A Shopee ainda não está conectada. As telas já estão prontas: os pedidos aparecem aqui quando a conexão for feita.'}</span>
        </div>
      )}
      {estado?.conectado && estado.ultimo_erro && (
        <div className="flex gap-2 items-start bg-red-500/10 border border-red-500/30 rounded-xl px-3 py-2 text-xs text-red-200" role="alert">
          <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
          <span>Última atualização com a Shopee falhou: {estado.ultimo_erro}</span>
        </div>
      )}
      {estado?.ultimo_sync && <p className="text-[11px] text-gray-600">Última atualização da Shopee: {dataHora(estado.ultimo_sync)}</p>}

      <div className="flex gap-1 border-b border-gray-700 overflow-x-auto">
        {([['pedidos', 'Pedidos'], ['graficos', 'Gráficos'], ['vinculos', 'Vínculos']] as const).map(([id, rot]) => (
          <button key={id} onClick={() => setVisao(id)}
            className={`px-4 py-2 max-md:min-h-10 text-sm font-bold border-b-2 -mb-px transition-all whitespace-nowrap flex items-center gap-2 ${visao === id ? 'border-orange-500 text-white' : 'border-transparent text-gray-500 hover:text-gray-300'}`}>
            {rot}
            {id === 'vinculos' && sem.length > 0 && <span className="bg-amber-500 text-black text-[10px] font-black min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center">{sem.length}</span>}
          </button>
        ))}
      </div>

      {error && <p className="text-xs text-red-400" role="alert">Não foi possível carregar os pedidos da Shopee. Atualize a página para tentar de novo.</p>}

      {visao === 'graficos' && <ShopeeGraficos pedidos={pedidos} itens={itens} />}
      {visao === 'vinculos' && <ShopeeVinculos itens={itens} />}

      {visao === 'pedidos' && (<>
        <div className="flex gap-2 flex-wrap items-center">
          <div className="flex items-center gap-1 bg-[#1f2937] border border-gray-700 rounded-xl px-1.5 py-1.5 flex-shrink-0">
            <button onClick={() => deslocarMes(-1)} title="Mês anterior" className="p-2 md:p-1 rounded-md text-gray-400 hover:text-white hover:bg-gray-700"><ChevronLeft className="w-4 h-4" /></button>
            <MonthInput value={mes ?? ''} onChange={v => setMes(v || null)} className="bg-[#111827] border border-gray-700 rounded-lg px-3 py-1.5 text-white text-base md:text-xs font-bold capitalize min-w-[132px]" />
            <button onClick={() => deslocarMes(1)} title="Próximo mês" className="p-2 md:p-1 rounded-md text-gray-400 hover:text-white hover:bg-gray-700"><ChevronRight className="w-4 h-4" /></button>
          </div>
          {mes
            ? <button onClick={() => setMes(null)} className="text-[11px] font-bold text-blue-400 hover:text-blue-300 underline">Ver todos os meses</button>
            : <button onClick={() => setMes(ymAtual())} className="text-[11px] font-bold text-blue-400 hover:text-blue-300 underline">Voltar pro mês atual</button>}
          <div className="relative flex-1 min-w-[180px] max-w-sm">
            <Search className="w-4 h-4 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Pedido, comprador, produto ou rastreio" aria-label="Pesquisar pedidos da Shopee"
              className="w-full bg-[#1f2937] border border-gray-700 rounded-xl pl-8 pr-3 py-2 text-base md:text-xs text-white" />
          </div>
        </div>
        <div className="flex gap-1 bg-[#1f2937] border border-gray-700 rounded-xl p-1 flex-wrap w-fit max-w-full">
          {ABAS_SHOPEE.map(a => (
            <button key={a.id} onClick={() => setAba(a.id)} disabled={buscando}
              className={`px-3 py-1.5 max-md:min-h-9 rounded-lg text-xs font-bold transition-all ${aba === a.id && !buscando ? 'bg-orange-600 text-white' : 'text-gray-400 hover:text-white'} disabled:opacity-50`}>
              <span className="inline-flex items-center gap-2">{a.rotulo}
                <span className={`min-w-[1.25rem] px-1.5 rounded-full text-[10px] leading-4 text-center tabular-nums ${aba === a.id && !buscando ? 'bg-white/20' : 'bg-gray-700/70 text-gray-300'}`}>{contagem(a.id)}</span>
              </span>
            </button>
          ))}
        </div>

        {isLoading ? <p className="text-xs text-gray-500">Carregando…</p> : filtrados.length === 0 ? (
          <p className="text-xs text-gray-500 bg-[#1f2937] border border-gray-700 rounded-xl p-6 text-center">
            {pedidos.length === 0 ? 'Nenhum pedido da Shopee ainda.' : 'Nenhum pedido nesta aba/período.'}
          </p>
        ) : (
          <div className="space-y-1.5">
            {filtrados.map(p => (
              <button key={p.order_sn} onClick={() => setAberto(p)}
                className="w-full text-left bg-[#1f2937] hover:bg-[#263244] border border-gray-700 rounded-xl px-3 py-2.5 flex items-center gap-3 transition-colors">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-white truncate">{p.comprador ?? 'Comprador'} <span className="text-gray-500 font-normal text-xs">· {p.order_sn}</span></p>
                  <p className="text-[11px] text-gray-400 truncate">{textoItens(p.order_sn) || 'Sem itens'}</p>
                  <p className="text-[10px] text-gray-600">{dataHora(p.criado_em)}{p.rastreio ? ` · Rastreio ${p.rastreio}` : ''}</p>
                </div>
                {semVinculoDoPedido(p.order_sn) && contaComoVenda(p.status) && (
                  <span title="Há item sem vínculo: o estoque não baixou" className="text-amber-400 flex items-center gap-1 text-[10px] font-bold"><Link2Off className="w-3.5 h-3.5" /> sem vínculo</span>
                )}
                <span className={`text-[10px] font-bold px-2 py-1 rounded-full border whitespace-nowrap ${statusCor(p.status)}`}>{statusTexto(p.status)}</span>
                <span className="text-sm font-black text-white tabular-nums whitespace-nowrap">{m(p.total)}</span>
              </button>
            ))}
          </div>
        )}
      </>)}

      <Modal open={!!aberto} onClose={() => setAberto(null)} title={aberto ? `Pedido ${aberto.order_sn}` : ''} maxWidth="640px">
        {aberto && (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-[11px] font-bold px-2 py-1 rounded-full border ${statusCor(aberto.status)}`}>{statusTexto(aberto.status)}</span>
              <span className="text-gray-400 text-xs">{aberto.comprador ?? 'Comprador'} · {dataHora(aberto.criado_em)}</span>
              <span className="ml-auto font-black text-white">{m(aberto.total)}</span>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-gray-400">
              <span>Pago em: <b className="text-gray-200">{dataHora(aberto.pago_em)}</b></span>
              <span>Enviado em: <b className="text-gray-200">{dataHora(aberto.enviado_em)}</b></span>
              <span>Transportadora: <b className="text-gray-200">{aberto.transportadora ?? '—'}</b></span>
              <span>Rastreio: <b className="text-gray-200">{aberto.rastreio ?? '—'}</b></span>
            </div>
            {aberto.motivo_cancelamento && <p className="text-xs text-red-300">Motivo do cancelamento: {aberto.motivo_cancelamento}</p>}
            <div className="space-y-1.5">
              {(itensPor.get(aberto.order_sn) ?? []).map(i => {
                const v = produtoDoItem(i, vinculos, produtos);
                return (
                  <div key={i.id} className="bg-[#111827] border border-gray-700 rounded-lg px-3 py-2">
                    <div className="flex justify-between gap-3">
                      <span className="text-white text-xs font-bold">{i.quantidade}× {i.nome ?? 'Item'}{i.variacao ? ` — ${i.variacao}` : ''}</span>
                      <span className="text-xs text-gray-300 tabular-nums">{m(i.quantidade * i.preco)}</span>
                    </div>
                    <p className="text-[11px] mt-0.5">
                      {v ? <span className="text-green-400">Estoque: {v.produto.nome}{v.fator !== 1 ? ` (× ${v.fator})` : ''} · {v.origem === 'sku' ? 'pelo SKU' : 'vínculo manual'}</span>
                        : <span className="text-amber-400">Sem vínculo{i.sku ? ` (SKU ${i.sku})` : ''} — vincule na aba Vínculos para baixar o estoque</span>}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
