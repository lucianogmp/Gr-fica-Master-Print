// src/pages/Estoque/EstoqueAtual.tsx
import { usePersistente } from '../../hooks/usePersistente';
import { useState, useMemo, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useMateriasPrimas, useMovimentos } from '../../hooks/useEstoque';
import { MateriaPrima, statusEstoque } from '../../types/estoque';
import { KpiCard } from '../../components/ui/KpiCard';
import { ModalMP } from '../../components/estoque/ModalMP';
import { ModalMov } from '../../components/estoque/ModalMov';
import { Warehouse, Package, AlertTriangle, AlertCircle, DollarSign, Plus, ArrowLeft } from 'lucide-react';
import { correspondeABuscaEmCampos } from '../../lib/buscaFlexivel';
import { BarraLista } from '../../components/ui/BarraLista';
import { CampoFiltro, FiltroValor, passaPeriodo, passaMulti, passaFaixa, passaSimNao } from '../../components/ui/FiltroModal';
import { CabecalhoFiltro } from '../../components/ui/CabecalhoFiltro';
import { aplicarOrdenacao, Ordenacao } from '../../components/ui/OrdenarMenu';

// Rótulo amigável da tela de onde a pessoa veio (pro botão "Voltar").
function rotuloOrigem(caminho: string): string {
  const p = caminho.split('?')[0];
  if (p === '/') return 'Dashboard';
  const mapa: [string, string][] = [['/producao', 'Produção'], ['/orcamentos', 'Orçamentos'], ['/vendas', 'Vendas'],
    ['/financeiro', 'Financeiro'], ['/crm', 'CRM'], ['/produtos', 'Produtos'], ['/relatorios', 'Relatórios'], ['/configuracoes', 'Configurações']];
  return mapa.find(([pre]) => p.startsWith(pre))?.[1] ?? 'tela anterior';
}

const fmtBRL = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function EstoqueAtual() {
  const { data: mps = [], isLoading, criar, atualizar } = useMateriasPrimas();
  const { registrar, isRegistrando } = useMovimentos();

  // Vindo de um aviso ("Ver estoque"): mostra só os itens em alerta e lembra de onde a pessoa veio.
  const location = useLocation();
  const navigate = useNavigate();
  const estadoNav = (location.state ?? {}) as { soAlertas?: boolean; voltarPara?: string };
  const voltarPara = estadoNav.voltarPara && estadoNav.voltarPara !== location.pathname ? estadoNav.voltarPara : null;
  const [soAlertas, setSoAlertas] = useState(!!estadoNav.soAlertas);
  const movimentouRef = useRef(false);

  const [busca, setBusca] = usePersistente('busca', '');
  const [modalMP, setModalMP]   = useState(false);
  const [movTipo, setMovTipo]   = useState<'entrada' | 'saida'>('entrada');
  const [movMP, setMovMP]       = useState<MateriaPrima | null>(null);

  const emAlerta = useMemo(() =>
    mps.filter(m => ['zerado', 'baixo'].includes(statusEstoque(m).key)),
    [mps]);
  const [ordenacao, setOrdenacao] = useState<Ordenacao | null>(null);
  const [filtros, setFiltros] = usePersistente<FiltroValor>('filtros', {});
  const camposFiltro = useMemo<CampoFiltro[]>(() => {
    const uniq = (arr: (string | null | undefined)[]) =>
      Array.from(new Set(arr.map(x => (x ?? '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR')).map(x => ({ value: x, label: x }));
    return [
      { tipo: 'periodo', chave: 'periodo', label: 'Cadastrado em' },
      { tipo: 'busca', chave: 'busca', label: 'Busca (nome, categoria)', placeholder: 'Nome ou categoria...' },
      { tipo: 'faixa', chave: 'saldo', label: 'Saldo em estoque' },
      { tipo: 'faixa', chave: 'custo', label: 'Custo por unidade' },
      { tipo: 'faixa', chave: 'venda', label: 'Preço de venda por unidade' },
      { tipo: 'multi', chave: 'status', label: 'Status do estoque', opcoes: [
        { value: 'ok', label: 'OK' }, { value: 'baixo', label: 'Baixo' }, { value: 'zerado', label: 'Zerado' }, { value: 'sem_controle', label: 'Sem controle' }] },
      { tipo: 'multi', chave: 'categoria', label: 'Categoria', opcoes: uniq(mps.map(m => m.categoria)), largo: true },
      { tipo: 'multi', chave: 'unidade', label: 'Unidade', opcoes: uniq(mps.map(m => m.unidade)) },
      { tipo: 'simnao', chave: 'controla', label: 'Controla estoque' },
      { tipo: 'simnao', chave: 'minimo', label: 'Tem estoque mínimo definido' },
      { tipo: 'simnao', chave: 'precoVenda', label: 'Tem preço de venda' },
    ];
  }, [mps]);
  const filtradas = useMemo(() => {
    const f = filtros;
    const bm = String(f.busca ?? '').trim();
    const lista = (soAlertas ? emAlerta : mps)
      .filter(m => correspondeABuscaEmCampos([m.nome, m.categoria], busca))
      .filter(m => passaPeriodo(f.periodo, m.created_at))
      .filter(m => !bm || correspondeABuscaEmCampos([m.nome, m.categoria], bm))
      .filter(m => passaFaixa(f.saldo, m.saldo))
      .filter(m => passaFaixa(f.custo, m.custo_unitario))
      .filter(m => passaFaixa(f.venda, m.preco_venda))
      .filter(m => passaMulti(f.status, statusEstoque(m).key))
      .filter(m => passaMulti(f.categoria, m.categoria ?? ''))
      .filter(m => passaMulti(f.unidade, m.unidade))
      .filter(m => passaSimNao(f.controla, m.controla_estoque !== false))
      .filter(m => passaSimNao(f.minimo, Number(m.estoque_minimo) > 0))
      .filter(m => passaSimNao(f.precoVenda, Number(m.preco_venda ?? 0) > 0));
    return aplicarOrdenacao(lista, ordenacao, {
      nome: m => m.nome, categoria: m => m.categoria, saldo: m => Number(m.saldo), custo: m => Number(m.custo_unitario),
    });
  }, [mps, emAlerta, soAlertas, busca, filtros, ordenacao]);
  const opcoesCategoria = (camposFiltro.find(c => c.chave === 'categoria') as any)?.opcoes ?? [];
  const opcoesStatus = (camposFiltro.find(c => c.chave === 'status') as any)?.opcoes ?? [];

  // Repôs tudo que estava em alerta → volta sozinho pra tela de onde veio.
  useEffect(() => {
    if (soAlertas && movimentouRef.current && emAlerta.length === 0 && voltarPara) {
      navigate(voltarPara, { replace: true });
    }
  }, [soAlertas, emAlerta.length, voltarPara, navigate]);

  const zerados    = mps.filter(m => m.controla_estoque !== false && Number(m.saldo) <= 0).length;
  const baixos     = mps.filter(m => m.controla_estoque !== false && statusEstoque(m).key === 'baixo').length;
  const valorTotal = mps.reduce((s, m) => s + Number(m.custo_unitario) * Number(m.saldo), 0);

  function abrirMov(mp: MateriaPrima, tipo: 'entrada' | 'saida') {
    setMovMP(mp);
    setMovTipo(tipo);
  }

  if (isLoading) return <div className="p-8 text-blue-500 animate-pulse font-bold">Carregando Estoque...</div>;

  return (
    <div className="p-3 md:p-6 space-y-4 md:space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-white flex items-center gap-2">
            <Warehouse className="w-6 h-6 text-blue-400" /> Estoque Atual
          </h1>
          <p className="text-gray-500 text-sm">Saldo de matérias-primas e insumos</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* KPIs — encaixados na mesma linha do título, compactos */}
          <KpiCard compact label="Total cadastradas" value={mps.length}        icon={Package}       color="text-blue-400" />
          <KpiCard compact label="Estoque baixo"     value={baixos}            icon={AlertTriangle} color="text-yellow-400" />
          <KpiCard compact label="Zeradas"           value={zerados}           icon={AlertCircle}   color="text-red-400" />
          <KpiCard compact label="Valor em estoque"  value={fmtBRL(valorTotal)} icon={DollarSign}   color="text-green-400" />

          <button
            onClick={() => setModalMP(true)}
            className="bg-blue-600 hover:bg-blue-500 text-white px-5 py-2.5 rounded-xl font-bold text-sm transition-all shadow-lg shadow-blue-900/30 flex items-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Nova Matéria-Prima
          </button>
        </div>
      </div>

      {soAlertas && (
        <div className="flex items-center justify-between gap-3 flex-wrap bg-yellow-500/10 border border-yellow-500/30 rounded-xl px-4 py-2.5">
          <p className="text-xs font-bold text-yellow-300 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4" />
            {emAlerta.length === 0
              ? 'Tudo reposto! Nenhum item em alerta.'
              : `Mostrando só os ${emAlerta.length} ${emAlerta.length === 1 ? 'item em alerta' : 'itens em alerta'} (zerados ou abaixo do mínimo).`}
          </p>
          <div className="flex items-center gap-3 flex-wrap">
            <button onClick={() => setSoAlertas(false)} className="text-[11px] font-bold text-blue-400 hover:text-blue-300 underline">
              Ver todo o estoque
            </button>
            {voltarPara && (
              <button onClick={() => navigate(voltarPara)}
                className="flex items-center gap-1.5 text-[11px] font-bold bg-blue-600 hover:bg-blue-500 text-white px-3 py-1.5 rounded-lg transition-colors">
                <ArrowLeft className="w-3.5 h-3.5" /> Voltar para {rotuloOrigem(voltarPara)}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="bg-[#1f2937] border border-gray-700 rounded-xl overflow-hidden">
        <div className="p-3 border-b border-gray-700">
          <BarraLista busca={busca} onBusca={setBusca} placeholder="Buscar por nome ou categoria..."
            camposOrdem={[
              { key: 'nome', label: 'Nome', labelAsc: 'A → Z', labelDesc: 'Z → A' },
              { key: 'categoria', label: 'Categoria', labelAsc: 'A → Z', labelDesc: 'Z → A' },
              { key: 'saldo', label: 'Saldo', labelAsc: 'Menor primeiro', labelDesc: 'Maior primeiro' },
              { key: 'custo', label: 'Custo', labelAsc: 'Menor primeiro', labelDesc: 'Maior primeiro' },
            ]}
            ordenacao={ordenacao} onOrdenar={setOrdenacao}
            camposFiltro={camposFiltro} filtros={filtros} onFiltros={setFiltros} titulo="Filtro avançado — Estoque" />
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-gray-400 text-[10px] font-bold uppercase border-b border-gray-700 bg-gray-800/40">
              <th className="px-3 md:px-5 py-3 text-left">Matéria-Prima</th>
              <th className="px-3 md:px-5 py-3 text-left">
                <CabecalhoFiltro label="Categoria" valor={filtros.categoria?.length === 1 ? filtros.categoria[0] : ''}
                  opcoes={opcoesCategoria} onChange={x => setFiltros(p => ({ ...p, categoria: x ? [x] : [] }))} />
              </th>
              <th className="px-3 md:px-5 py-3 text-right">Saldo</th>
              <th className="px-3 md:px-5 py-3 text-right">Mínimo</th>
              <th className="px-3 md:px-5 py-3 text-right">Custo/un</th>
              <th className="px-3 md:px-5 py-3 text-right">Venda/un</th>
              <th className="px-3 md:px-5 py-3 text-center">
                <CabecalhoFiltro label="Status" align="center" valor={filtros.status?.length === 1 ? filtros.status[0] : ''}
                  opcoes={opcoesStatus} onChange={x => setFiltros(p => ({ ...p, status: x ? [x] : [] }))} />
              </th>
              <th className="px-3 md:px-5 py-3 text-center">Movimentar</th>
            </tr>
          </thead>
          <tbody>
            {filtradas.length === 0 && (
              <tr><td colSpan={8} className="px-5 py-12 text-center text-gray-600">Nenhuma matéria-prima encontrada.</td></tr>
            )}
            {filtradas.map(mp => {
              const st = statusEstoque(mp);
              return (
                <tr key={mp.id} className="border-b border-gray-800 hover:bg-gray-800/30 transition-colors">
                  <td className="px-3 md:px-5 py-3 font-medium text-white">{mp.nome}</td>
                  <td className="px-3 md:px-5 py-3 text-gray-500 text-xs">{mp.categoria || '—'}</td>
                  <td className="px-3 md:px-5 py-3 text-right font-bold text-white">
                    {mp.controla_estoque === false
                      ? <span className="text-gray-600 font-normal text-xs">— sob medida —</span>
                      : <>{Number(mp.saldo).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} {mp.unidade}</>}
                  </td>
                  <td className="px-3 md:px-5 py-3 text-right text-gray-500 text-xs">
                    {mp.controla_estoque === false ? '—' : (mp.estoque_minimo ? `${mp.estoque_minimo} ${mp.unidade}` : '—')}
                  </td>
                  <td className="px-3 md:px-5 py-3 text-right text-gray-400 text-xs">{fmtBRL(mp.custo_unitario)}</td>
                  <td className="px-3 md:px-5 py-3 text-right text-gray-500 text-xs">{mp.preco_venda ? fmtBRL(mp.preco_venda) : '—'}</td>
                  <td className="px-3 md:px-5 py-3 text-center">
                    <span className="px-2 py-1 rounded-full text-[10px] font-bold border"
                      style={{ color: st.corTexto, borderColor: st.cor + '40', backgroundColor: st.cor + '15' }}>
                      {st.label}
                    </span>
                  </td>
                  <td className="px-3 md:px-5 py-3 text-center">
                    {mp.controla_estoque === false ? (
                      <span className="text-[10px] text-gray-600">—</span>
                    ) : (
                      <div className="flex gap-1.5 justify-center">
                        <button onClick={() => abrirMov(mp, 'entrada')}
                          className="text-[10px] font-bold px-2.5 py-2 md:py-1 rounded-lg bg-green-500/15 text-green-400 hover:bg-green-500/25 border border-green-500/30 transition-all">
                          +Entrada
                        </button>
                        <button onClick={() => abrirMov(mp, 'saida')}
                          className="text-[10px] font-bold px-2.5 py-2 md:py-1 rounded-lg bg-red-500/15 text-red-400 hover:bg-red-500/25 border border-red-500/30 transition-all">
                          −Saída
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        </div>
      </div>

      <ModalMP
        open={modalMP}
        editando={null}
        onClose={() => setModalMP(false)}
        onSalvar={dados => criar(dados)}
      />

      <ModalMov
        open={!!movMP}
        tipo={movTipo}
        materia={movMP}
        onClose={() => setMovMP(null)}
        onConfirmar={async (d: any) => { const r = await (registrar as any)(d); movimentouRef.current = true; return r; }}
      />
    </div>
  );
}
