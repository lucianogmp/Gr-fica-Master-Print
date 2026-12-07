// src/pages/Financeiro/FechamentoFornecedor.tsx
import { useMemo, useState, useEffect } from 'react';
import { Truck, FileSpreadsheet, Check, Undo2, Wallet } from 'lucide-react';
import { useFornecedores } from '../../hooks/useFornecedores';
import { useContasBancarias } from '../../hooks/useContasBancarias';
import { usePendentesFornecedor, useFechamentos, useFechamentoAcoes, LinhaFechamento, Fechamento } from '../../hooks/useFechamentoFornecedor';
import { DarkSelect } from '../../components/ui/DarkSelect';
import { DateInput } from '../../components/ui/DateInput';
import { MoneyInput } from '../../components/ui/MoneyInput';
import { Modal } from '../../components/ui/Modal';
import { KpiCard } from '../../components/ui/KpiCard';
import { useConfirm } from '../../components/ui/ConfirmModal';
import { FiltroModal, CampoFiltro, FiltroValor, passaPeriodo, passaMulti, passaFaixa, passaSimNao, dataUsada } from '../../components/ui/FiltroModal';
import { OrdenarMenu, aplicarOrdenacao, Ordenacao } from '../../components/ui/OrdenarMenu';
import { CabecalhoFiltro } from '../../components/ui/CabecalhoFiltro';
import { usePersistente } from '../../hooks/usePersistente';
import { correspondeABuscaEmCampos } from '../../lib/buscaFlexivel';
import { gerarPlanilhaFechamento } from '../../lib/planilhaFechamento';

const fmtBRL = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtData = (d: string) => (d ? d.split('-').reverse().join('/') : '');
const fmtNum = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
const hoje = () => new Date().toISOString().slice(0, 10);

/** Tipo do material, deduzido do nome do produto (Adesivo / Lona / Banner / Outros). */
const grupoDe = (nome: string) => {
  const n = nome.toLowerCase();
  if (n.includes('lona')) return 'Lona';
  if (n.includes('banner')) return 'Banner';
  if (n.includes('adesivo')) return 'Adesivo';
  return 'Outros';
};

const IN = 'bg-[#1f2937] border border-gray-700 rounded-lg px-2 py-1 text-white text-base md:text-xs focus:outline-none focus:border-blue-500';


/** Ajustes manuais da planilha de fechamento (nome, qtd, medidas, R$/m²). Ficam só neste navegador e NUNCA alteram a venda. */
interface Ajuste { nome?: string; quantidade?: number; largura?: number | null; altura?: number | null; vm?: number }
const CHAVE_AJUSTES = 'fechamento-fornecedor-ajustes';
function lerAjustes(): Record<string, Ajuste> {
  try { return JSON.parse(localStorage.getItem(CHAVE_AJUSTES) ?? '{}') || {}; } catch { return {}; }
}
function aplicarAjuste(l: LinhaFechamento, a?: Ajuste): LinhaFechamento {
  if (!a) return l;
  const quantidade = a.quantidade ?? l.quantidade;
  const largura = a.largura !== undefined ? a.largura : l.largura;
  const altura = a.altura !== undefined ? a.altura : l.altura;
  const vm = a.vm ?? (l.preco_m2 ?? l.custo_unit);
  const mudouConta = a.quantidade !== undefined || a.largura !== undefined || a.altura !== undefined || a.vm !== undefined;
  const total = mudouConta ? Math.round(quantidade * (largura || 1) * (altura || 1) * vm * 100) / 100 : l.total;
  return {
    ...l, nome_arquivo: a.nome ?? l.nome_arquivo, quantidade, largura, altura, total,
    preco_m2: mudouConta ? vm : l.preco_m2,
    tamanho: largura && altura ? `${fmtNum(largura)} × ${fmtNum(altura)}` : l.tamanho,
  };
}

/** Campo numérico pequeno: aceita vírgula, grava ao sair do campo. */
function NumCell({ valor, onSalvar, largura = 'w-full', casas = 4 }: { valor: number | null | undefined; onSalvar: (n: number | null) => void; largura?: string; casas?: number }) {
  const fmt = (v: number | null | undefined) => (v == null ? '' : String(Number(Number(v).toFixed(casas))).replace('.', ','));
  const [txt, setTxt] = useState(fmt(valor));
  useEffect(() => { setTxt(fmt(valor)); }, [valor]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <input value={txt} inputMode="decimal" onChange={e => setTxt(e.target.value)}
      onBlur={() => {
        const t = txt.trim();
        if (t === '') { onSalvar(null); return; }
        const n = parseFloat(t.replace(/\./g, '').replace(',', '.'));
        if (isNaN(n)) { setTxt(fmt(valor)); return; }
        if (n !== valor) onSalvar(n);
      }}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      className={IN.replace('px-2', 'px-1.5') + ' text-center ' + largura} />
  );
}

const exportar = gerarPlanilhaFechamento;

export function FechamentoFornecedor() {
  const { data: pendentesBrutos = [], isLoading } = usePendentesFornecedor();
  const [ajustes, setAjustes] = useState<Record<string, Ajuste>>(lerAjustes);
  useEffect(() => { try { localStorage.setItem(CHAVE_AJUSTES, JSON.stringify(ajustes)); } catch { /* sem storage */ } }, [ajustes]);
  const pendentes = useMemo(() => pendentesBrutos.map(l => aplicarAjuste(l, ajustes[l.id])), [pendentesBrutos, ajustes]);
  function ajustar(id: string, parte: Ajuste) { setAjustes(p => ({ ...p, [id]: { ...p[id], ...parte } })); }
  function limparAjuste(id: string) { setAjustes(p => { const n = { ...p }; delete n[id]; return n; }); }
  const { data: fechamentos = [] } = useFechamentos();
  const { data: fornecedores = [] } = useFornecedores();
  const { data: contas = [] } = useContasBancarias();
  const { criar, pagar, desfazer } = useFechamentoAcoes();
  const { confirmar, ConfirmModal } = useConfirm();

  const [aba, setAba] = useState<'pendentes' | 'fechamentos'>('pendentes');
  const [busca, setBusca] = usePersistente('busca', '');
  const [filtrosAv, setFiltrosAv] = usePersistente<FiltroValor>('filtros', {});
  const [ordenacao, setOrdenacao] = useState<Ordenacao | null>(null);
  const [filtroTipo, setFiltroTipo] = useState('');
  const [filtroProduto, setFiltroProduto] = useState('');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [modalForn, setModalForn] = useState(false);
  const [fornId, setFornId] = useState('');
  const [pagando, setPagando] = useState<Fechamento | null>(null);
  const [contaId, setContaId] = useState('');
  const [dataPgto, setDataPgto] = useState(hoje());
  const [descPgto, setDescPgto] = useState('');
  const [valorPgto, setValorPgto] = useState(0);

  const produtos = useMemo(() => {
    const m = new Map<string, string>();
    pendentes.forEach(p => m.set(p.produto_id, p.tipo));
    return Array.from(m, ([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
  }, [pendentes]);
  const opcoesTipo = useMemo(
    () => Array.from(new Set(pendentes.map(p => grupoDe(p.tipo)))).sort().map(v => ({ value: v, label: v })),
    [pendentes]);
  const opcoesCliente = useMemo(
    () => Array.from(new Set(pendentes.map(p => p.cliente).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR')).map(v => ({ value: v, label: v })),
    [pendentes]);

  const camposFiltro = useMemo<CampoFiltro[]>(() => [
    { tipo: 'periodo', chave: 'periodo', label: 'Data da venda' },
    { tipo: 'busca', chave: 'busca', label: 'Busca (cliente, arquivo, produto, nº da venda)', placeholder: 'Cliente, arquivo, produto...' },
    { tipo: 'multi', chave: 'tipo', label: 'Tipo (adesivo / lona / banner)', opcoes: opcoesTipo },
    { tipo: 'multi', chave: 'produto', label: 'Produto', opcoes: produtos, largo: true },
    { tipo: 'multi', chave: 'cliente', label: 'Cliente', opcoes: opcoesCliente, largo: true },
    { tipo: 'faixa', chave: 'total', label: 'Total (R$)' },
    { tipo: 'faixa', chave: 'qtd', label: 'Quantidade' },
    { tipo: 'simnao', chave: 'arquivo', label: 'Tem nome de arquivo' },
    { tipo: 'simnao', chave: 'semTamanho', label: 'Sem tamanho identificado' },
    { tipo: 'simnao', chave: 'porM2', label: 'Vendido por m²' },
  ], [opcoesTipo, produtos, opcoesCliente]);

  const linhas = useMemo(() => {
    const f = filtrosAv;
    const campoBusca = (l: LinhaFechamento) => [l.cliente, l.nome_arquivo, l.tipo, l.numero != null ? String(l.numero) : ''];
    const buscaModal = String(f.busca ?? '').trim();
    const filtradas = pendentes
      .filter(l => !filtroTipo || grupoDe(l.tipo) === filtroTipo)
      .filter(l => !filtroProduto || l.produto_id === filtroProduto)
      .filter(l => correspondeABuscaEmCampos(campoBusca(l), busca))
      .filter(l => passaPeriodo(f.periodo, l[dataUsada(f.periodo, 'data') as 'data']))
      .filter(l => !buscaModal || correspondeABuscaEmCampos(campoBusca(l), buscaModal))
      .filter(l => passaMulti(f.tipo, grupoDe(l.tipo)))
      .filter(l => passaMulti(f.produto, l.produto_id))
      .filter(l => passaMulti(f.cliente, l.cliente))
      .filter(l => passaFaixa(f.total, l.total))
      .filter(l => passaFaixa(f.qtd, l.quantidade))
      .filter(l => passaSimNao(f.arquivo, !!l.nome_arquivo))
      .filter(l => passaSimNao(f.semTamanho, l.area_total == null && !l.largura))
      .filter(l => passaSimNao(f.porM2, l.por_m2));
    if (!ordenacao) return [...filtradas].sort((a, b) => b.data.localeCompare(a.data));
    return aplicarOrdenacao(filtradas, ordenacao, {
      data: l => l.data, cliente: l => l.cliente, tipo: l => l.tipo, total: l => l.total,
    });
  }, [pendentes, filtrosAv, busca, ordenacao, filtroTipo, filtroProduto]);

  const marcadas = linhas.filter(l => sel.has(l.id));
  const totalMarcado = marcadas.reduce((s, l) => s + l.total, 0);
  const todasMarcadas = linhas.length > 0 && marcadas.length === linhas.length;

  function alternar(id: string) {
    setSel(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  function alternarTodas() {
    setSel(todasMarcadas ? new Set() : new Set(linhas.map(l => l.id)));
  }

  async function separar() {
    const f = fornecedores.find(x => x.id === fornId);
    if (!f || marcadas.length === 0) return;
    await criar.mutateAsync({ fornecedor_id: f.id, fornecedor_nome: f.nome, linhas: marcadas });
    marcadas.forEach(m => limparAjuste(m.id));
    setSel(new Set()); setModalForn(false); setFornId(''); setAba('fechamentos');
  }

  async function confirmarPagamento() {
    if (!pagando || !contaId) return;
    await pagar.mutateAsync({ f: pagando, conta_id: contaId, data_pagamento: dataPgto, descricao: descPgto, valor: valorPgto });
    setPagando(null);
  }

  const abertos = fechamentos.filter(f => f.status === 'aberto');
  const totalAberto = abertos.reduce((s, f) => s + Number(f.total), 0);
  const porFornecedor = useMemo(() => {
    const m = new Map<string, number>();
    abertos.forEach(f => m.set(f.fornecedor_nome, (m.get(f.fornecedor_nome) ?? 0) + Number(f.total)));
    return Array.from(m);
  }, [abertos]);

  return (
    <div className="p-3 md:p-6 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-white flex items-center gap-2">
            <Truck className="w-6 h-6 text-orange-400" /> Fechamento de fornecedor
          </h1>
          <p className="text-gray-500 text-sm">Itens terceirizados vendidos (adesivo, lona…) — marque, escolha o fornecedor e pague.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <KpiCard compact label="Pendentes" value={String(pendentes.length)} icon={Truck} color="text-orange-400" />
          <KpiCard compact label="A pagar (separado)" value={fmtBRL(totalAberto)} icon={Wallet} color="text-yellow-400" />
        </div>
      </div>

      <div className="flex gap-1 border-b border-gray-800">
        {(['pendentes', 'fechamentos'] as const).map(a => (
          <button key={a} onClick={() => setAba(a)}
            className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${aba === a ? 'border-blue-500 text-white' : 'border-transparent text-gray-500 hover:text-gray-300'}`}>
            {a === 'pendentes' ? `Pendentes (${pendentes.length})` : `Fechamentos (${fechamentos.length})`}
          </button>
        ))}
      </div>

      {aba === 'pendentes' && (
        <>
          <div className="flex items-center gap-2 flex-wrap">
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar por cliente, arquivo ou produto..."
              className="flex-1 min-w-48 bg-[#1f2937] border border-gray-700 rounded-xl px-4 py-2 text-white text-base md:text-sm placeholder-gray-600 focus:outline-none focus:border-blue-500" />
            <div className="w-40">
              <DarkSelect value={filtroTipo} onChange={setFiltroTipo} options={opcoesTipo} placeholder="Todos os tipos" size="sm" />
            </div>
            <OrdenarMenu valor={ordenacao} onChange={setOrdenacao} campos={[
              { key: 'data', label: 'Data', labelAsc: 'Mais antigo primeiro', labelDesc: 'Mais recente primeiro' },
              { key: 'total', label: 'Total', labelAsc: 'Menor primeiro', labelDesc: 'Maior primeiro' },
              { key: 'cliente', label: 'Cliente', labelAsc: 'A → Z', labelDesc: 'Z → A' },
              { key: 'tipo', label: 'Produto', labelAsc: 'A → Z', labelDesc: 'Z → A' },
            ]} />
            <FiltroModal campos={camposFiltro} valor={filtrosAv} onChange={setFiltrosAv} titulo="Filtro avançado — Fechamento de fornecedor" />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {marcadas.length > 0 && (
              <span className="text-xs text-gray-400">{marcadas.length} marcado(s) · <b className="text-white">{fmtBRL(totalMarcado)}</b></span>
            )}
            <span className="text-xs text-gray-500">{linhas.length} item(ns) · {fmtBRL(linhas.reduce((s, l) => s + l.total, 0))}</span>
            <div className="ml-auto flex items-center gap-2">
              <button onClick={() => exportar('pendentes', marcadas.length ? marcadas : linhas)}
                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs font-semibold">
                <FileSpreadsheet className="w-3.5 h-3.5" /> Planilha
              </button>
              <button disabled={marcadas.length === 0} onClick={() => { const fs = Array.from(new Set(marcadas.map(m => m.fornecedor_id).filter(Boolean))); setFornId(fs.length === 1 ? (fs[0] as string) : ''); setModalForn(true); }}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-bold">
                Separar para fornecedor
              </button>
            </div>
          </div>

          <div className="bg-[#1f2937] border border-gray-700 rounded-xl overflow-x-auto">
            <table className="w-full text-xs table-fixed">
              <colgroup>
                <col style={{ width: '2rem' }} /><col style={{ width: '5rem' }} /><col style={{ width: '11rem' }} /><col style={{ width: '11rem' }} />
                <col />
                <col style={{ width: '6rem' }} /><col style={{ width: '6rem' }} /><col style={{ width: '6rem' }} /><col style={{ width: '7rem' }} /><col style={{ width: '7.5rem' }} />
              </colgroup>
              <thead>
                <tr className="text-gray-400 border-b border-gray-700 text-center">
                  <th className="px-2 py-2 w-8"><input type="checkbox" checked={todasMarcadas} onChange={alternarTodas} /></th>
                  <th className="px-1.5 py-2">Data</th><th className="px-1.5 py-2"><CabecalhoFiltro label="Tipo" valor={filtroProduto} onChange={setFiltroProduto} opcoes={produtos} /></th>
                  <th className="px-1.5 py-2">Cliente</th><th className="px-1.5 py-2">Nome do arquivo</th>
                  <th className="px-1 py-2">Qtd</th><th className="px-1 py-2">Larg.</th><th className="px-1 py-2">Alt.</th>
                  <th className="px-1 py-2">R$/m²</th><th className="px-1.5 py-2">Total</th>
                </tr>
              </thead>
              <tbody>
                {isLoading && <tr><td colSpan={10} className="px-3 py-6 text-center text-gray-500">Carregando…</td></tr>}
                {!isLoading && linhas.length === 0 && (
                  <tr><td colSpan={10} className="px-3 py-8 text-center text-gray-500">
                    Nenhum item pendente{busca || filtroTipo || filtroProduto || Object.keys(filtrosAv).length ? ' com esses filtros' : ''}. Só aparecem produtos marcados como terceirizados.
                  </td></tr>
                )}
                {linhas.map(l => (
                  <tr key={l.id} className={`border-b border-gray-800 last:border-0 ${sel.has(l.id) ? 'bg-blue-900/20' : 'hover:bg-gray-800/30'}`}>
                    <td className="px-2 py-1.5"><input type="checkbox" checked={sel.has(l.id)} onChange={() => alternar(l.id)} /></td>
                    <td className="px-1.5 py-1.5 text-center text-gray-300 whitespace-nowrap">{fmtData(l.data)}</td>
                    <td className="px-2 py-1.5 text-center text-white whitespace-nowrap truncate" title={l.tipo}>{l.tipo}</td>
                    <td className="px-2 py-1.5 text-center text-gray-300 whitespace-nowrap truncate" title={l.cliente}>{l.cliente}{l.numero ? <span className="text-gray-600"> #{l.numero}</span> : null}</td>
                    <td className="px-2 py-1.5">
                      <input defaultValue={l.nome_arquivo} key={l.nome_arquivo} placeholder="—" className={IN + ' w-full text-center'}
                        onBlur={e => { if (e.target.value !== l.nome_arquivo) ajustar(l.id, { nome: e.target.value }); }} />
                    </td>
                    <td className="px-1 py-1.5 text-center"><NumCell valor={l.quantidade} largura="w-full" onSalvar={n => ajustar(l.id, { quantidade: n ?? 0 })} /></td>
                    <td className="px-1 py-1.5 text-center"><NumCell valor={l.largura} onSalvar={n => ajustar(l.id, { largura: n })} /></td>
                    <td className="px-1 py-1.5 text-center"><NumCell valor={l.altura} onSalvar={n => ajustar(l.id, { altura: n })} /></td>
                    <td className="px-1 py-1.5 text-center"><NumCell valor={l.preco_m2 ?? l.custo_unit} largura="w-full" casas={2} onSalvar={n => ajustar(l.id, { vm: n ?? 0 })} /></td>
                    <td className="px-2 py-1.5 font-semibold text-center text-white whitespace-nowrap">{fmtBRL(l.total)}{ajustes[l.id] && <button title="Voltar ao valor original da venda" onClick={() => limparAjuste(l.id)} className="ml-1 text-[10px] text-yellow-500 hover:text-yellow-300">↺</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {aba === 'fechamentos' && (
        <div className="space-y-3">
          {porFornecedor.length > 0 && (
            <div className="flex gap-2 flex-wrap text-xs text-gray-400">
              {porFornecedor.map(([n, v]) => <span key={n} className="px-2 py-1 rounded-lg bg-gray-800">{n}: <b className="text-white">{fmtBRL(v)}</b> a pagar</span>)}
            </div>
          )}
          {fechamentos.length === 0 && <p className="text-sm text-gray-500 py-8 text-center">Nenhum fechamento ainda.</p>}
          {fechamentos.map(f => (
            <details key={f.id} className="bg-[#1f2937] border border-gray-700 rounded-xl">
              <summary className="flex items-center gap-3 px-4 py-2.5 cursor-pointer flex-wrap">
                <span className="text-white font-bold text-sm">{f.fornecedor_nome}</span>
                <span className="text-xs text-gray-500">{fmtData(f.data)} · {f.itens.length} item(ns)</span>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${f.status === 'pago' ? 'bg-green-900/40 text-green-400' : 'bg-yellow-900/40 text-yellow-400'}`}>
                  {f.status === 'pago' ? 'PAGO' : 'A PAGAR'}
                </span>
                <span className="ml-auto text-white font-black text-sm">{fmtBRL(Number(f.total))}</span>
              </summary>
              <div className="px-4 pb-3 space-y-2">
                <table className="w-full text-xs">
                  <thead><tr className="text-gray-500 text-left">
                    <th className="py-1">Data</th><th>Tipo</th><th>Nome</th><th className="text-right">Qtd</th><th>Tamanho</th><th className="text-right">R$/m²</th><th className="text-right">Total</th>
                  </tr></thead>
                  <tbody>
                    {f.itens.map(l => (
                      <tr key={l.id} className="border-t border-gray-800 text-gray-300">
                        <td className="py-1">{fmtData(l.data)}</td><td>{l.tipo}</td><td>{l.nome_arquivo || l.cliente}</td>
                        <td className="text-right">{fmtNum(l.quantidade)}</td><td>{l.tamanho}</td>
                        <td className="text-right">{l.preco_m2 != null ? fmtBRL(l.preco_m2) : '—'}</td>
                        <td className="text-right text-white">{fmtBRL(l.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="flex gap-2 justify-end">
                  <button onClick={() => exportar(f.fornecedor_nome, f.itens)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs font-semibold">
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Planilha
                  </button>
                  {f.status === 'aberto' && (
                    <>
                      <button onClick={async () => { if (await confirmar('Desfazer este fechamento? Os itens voltam para pendentes.')) desfazer.mutate(f); }}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 text-gray-300 text-xs font-semibold">
                        <Undo2 className="w-3.5 h-3.5" /> Desfazer
                      </button>
                      <button onClick={() => { setPagando(f); setContaId(''); setDataPgto(hoje()); setDescPgto(`Fornecedor ${f.fornecedor_nome} — fechamento de ${f.itens.length} item(ns)`); setValorPgto(Number(f.total)); }}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-500 text-white text-xs font-bold">
                        <Check className="w-3.5 h-3.5" /> Marcar como pago
                      </button>
                    </>
                  )}
                </div>
              </div>
            </details>
          ))}
        </div>
      )}

      <Modal open={modalForn} onClose={() => setModalForn(false)} title="Separar para qual fornecedor?" maxWidth="420px"
        actions={
          <>
            <button onClick={() => setModalForn(false)} className="px-3 py-1.5 rounded-lg bg-gray-800 text-gray-300 text-sm">Cancelar</button>
            <button disabled={!fornId || criar.isPending} onClick={separar}
              className="px-3 py-1.5 rounded-lg bg-blue-600 disabled:opacity-40 text-white text-sm font-bold">Separar</button>
          </>
        }>
        <p className="text-xs text-gray-400 mb-2">{marcadas.length} item(ns) · {fmtBRL(totalMarcado)} · fornecedor padrão pré-selecionado, você pode trocar</p>
        <DarkSelect value={fornId} onChange={setFornId} searchable placeholder="Escolha o fornecedor"
          options={fornecedores.filter(f => f.ativo !== false).map(f => ({ value: f.id, label: f.nome }))} />
      </Modal>

      <Modal open={!!pagando} onClose={() => setPagando(null)} title="Marcar como pago" maxWidth="420px"
        actions={
          <>
            <button onClick={() => setPagando(null)} className="px-3 py-1.5 rounded-lg bg-gray-800 text-gray-300 text-sm">Cancelar</button>
            <button disabled={!contaId || !(valorPgto > 0) || pagar.isPending} onClick={confirmarPagamento}
              className="px-3 py-1.5 rounded-lg bg-green-600 disabled:opacity-40 text-white text-sm font-bold">Confirmar pagamento</button>
          </>
        }>
        {pagando && <p className="text-xs text-gray-400 mb-2">{pagando.fornecedor_nome} · {pagando.itens.length} item(ns). Gera uma única despesa (categoria Fornecedor) no financeiro.</p>}
        <div className="mb-2">
          <label className="text-[11px] text-gray-500">Descrição do lançamento</label>
          <input value={descPgto} onChange={e => setDescPgto(e.target.value)} className={IN + ' w-full'} />
        </div>
        <div className="flex gap-2 items-end flex-wrap">
          <div className="flex-1 min-w-[180px]">
            <label className="text-[11px] text-gray-500">Conta que pagou</label>
            <DarkSelect value={contaId} onChange={setContaId} placeholder="Selecione"
              options={contas.filter(c => c.ativo).map(c => ({ value: c.id, label: c.nome }))} />
          </div>
          <div>
            <label className="text-[11px] text-gray-500 block">Valor</label>
            <MoneyInput value={valorPgto} onChange={setValorPgto} className={IN + ' w-28 text-right'} />
          </div>
          <div>
            <label className="text-[11px] text-gray-500 block">Data</label>
            <DateInput value={dataPgto} onChange={setDataPgto} className={IN + ' w-28'} />
          </div>
        </div>
      </Modal>
      <ConfirmModal />
    </div>
  );
}
