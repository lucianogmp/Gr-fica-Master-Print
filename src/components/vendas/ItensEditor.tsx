// src/components/vendas/ItensEditor.tsx
import { useState, useMemo, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { VendaItem } from '../../types/venda';
import { Produto } from '../../types/produto';
import { useProdutos } from '../../hooks/useProdutos';
import { useProdutosMaisVendidos } from '../../hooks/useProdutosMaisVendidos';
import { loadBom, calcCustoBOM } from '../../hooks/useBom';
import { useRole } from '../../hooks/useRole';
import { X, Pencil, Check, Ruler, PackagePlus, PackageSearch } from 'lucide-react';
import { ItemOrcEditor } from '../orcamentos/ItemOrcEditor';
import { OrcamentoItem } from '../../types/orcamento';
import { medidasDoItemOrcamento } from '../../lib/placaCalc';
import { correspondeABuscaEmCampos } from '../../lib/buscaFlexivel';
import { resumoPlacaLinha } from '../../lib/placaCalc';
import { MoneyInput } from '../ui/MoneyInput';
import { DetalheCustoItens } from '../custos/DetalheCustoItens';
import { QtdInput } from '../ui/QtdInput';
import { useRolarItemAtivo } from '../../hooks/useListaTeclado';

const fmtBRL = (v: number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const IN = [
  'bg-[#111827]', 'border border-gray-700', 'rounded-md', 'px-1.5', 'py-1.5',
  'text-white', 'text-base md:text-sm', 'focus:outline-none', 'focus:border-blue-500',
  'transition-colors', 'w-full',
].join(' ');

// Remove as setinhas nativas de incremento do input number — elas comem espaço
// dos dígitos e fazem números maiores (ex: 1000) ficarem escondidos.
const IN_NUM = IN + ' [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Desconto do item em R$ (valor da linha). Itens novos guardam `desconto_valor`; itens antigos só
 * têm o percentual, então o valor em R$ é derivado dele (percentual × quantidade × preço).
 */
export function descontoEmReais(it: Pick<VendaItem, 'quantidade' | 'preco_unitario' | 'desconto'> & { desconto_valor?: number | null }): number {
  const bruto = Number(it.quantidade) * Number(it.preco_unitario);
  const rs = it.desconto_valor != null ? Number(it.desconto_valor) : bruto * (Number(it.desconto ?? 0) / 100);
  return Math.min(Math.max(0, r2(rs)), Math.max(0, r2(bruto)));
}

/** Recalcula desconto (% e R$) e total da linha a partir de quantidade, preço e desconto em R$. */
export function normalizarItem<T extends VendaItem>(it: T, descontoRs: number = descontoEmReais(it as any)): T {
  const bruto = r2(Number(it.quantidade) * Number(it.preco_unitario));
  const desc = Math.min(Math.max(0, r2(descontoRs)), Math.max(0, bruto));
  return {
    ...it,
    desconto_valor: desc,
    // percentual continua gravado (impressão e registros antigos usam ele)
    desconto: bruto > 0 ? Number(((desc / bruto) * 100).toFixed(2)) : 0,
    total: r2(bruto - desc),
  };
}

interface ItensEditorProps {
  itens: VendaItem[];
  onChange: (itens: VendaItem[]) => void;
  /** Lápis do item: abre o cadastro do produto pra editar; ao salvar, volta pra esta venda. */
  onEditarProduto?: (indice: number) => void;
  /** Cria um produto novo no cadastro e volta pra esta venda (só passa se a pessoa tem permissão). */
  onCriarProduto?: () => void;
}

export function ItensEditor({ itens, onChange, onEditarProduto, onCriarProduto }: ItensEditorProps) {
  const [buscaProduto, setBuscaProduto] = useState('');
  const [mostrarSugestoes, setMostrar]  = useState(false);
  const [dropRect, setDropRect]         = useState<DOMRect | null>(null);
  // Navegação por teclado no dropdown de produtos (seta cima/baixo + Enter).
  const [indiceAtivo, setIndiceAtivo]   = useState(0);
  const dropRef = useRef<HTMLDivElement>(null);
  const wrapRef  = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLDivElement>(null);
  const buscaInputRef = useRef<HTMLInputElement>(null);
  // Depois de adicionar um item, o cursor vai pra QUANTIDADE dele (não volta pra busca).
  const focarQtdRef = useRef<number | null>(null);
  const [editandoNome, setEditandoNome] = useState<number | null>(null);
  // Janela "m² Material": mesmo editor do orçamento (largura × altura × quantidade)
  const [abrirM2, setAbrirM2] = useState(false);
  // índice do item aberto no editor (lápis): mesmo editor de "adicionar", só que já preenchido
  const [editandoM2, setEditandoM2] = useState<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { data: produtos = [] } = useProdutos();
  const { data: ranking } = useProdutosMaisVendidos();
  const { isAdmin } = useRole();

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node))
        setMostrar(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  // Lista position:fixed acompanha a barra de busca quando a página rola.
  useEffect(() => {
    if (!mostrarSugestoes) return;
    function reposicionar(e?: Event) {
      if (e && dropRef.current && e.target instanceof Node && dropRef.current.contains(e.target)) return;
      if (inputRef.current) setDropRect(inputRef.current.getBoundingClientRect());
    }
    window.addEventListener('scroll', reposicionar, true);
    window.addEventListener('resize', reposicionar);
    return () => { window.removeEventListener('scroll', reposicionar, true); window.removeEventListener('resize', reposicionar); };
  }, [mostrarSugestoes]);

  useEffect(() => {
    const idx = focarQtdRef.current;
    if (idx == null || idx >= itens.length) return;
    focarQtdRef.current = null;
    const el = document.getElementById(`item-qtd-${idx}`) as HTMLInputElement | null;
    if (el) { el.focus(); setTimeout(() => el.select(), 0); }
  }, [itens.length]);

  function atualizarRect() {
    if (inputRef.current) setDropRect(inputRef.current.getBoundingClientRect());
  }

  const produtosAtivos = useMemo(() => produtos.filter(p => p.status === 'ativo'), [produtos]);

  // Os mais vendidos (últimos dias) vêm primeiro, tanto com o campo vazio quanto durante a pesquisa.
  // A pesquisa em si não muda: o ranking só desempata a ORDEM dos resultados.
  const produtosFiltrados = useMemo(() => {
    const base = buscaProduto.trim()
      ? produtosAtivos.filter(p => correspondeABuscaEmCampos([p.nome, p.sku], buscaProduto))
      : produtosAtivos;
    const pos = (id: string) => ranking?.get(id) ?? Number.MAX_SAFE_INTEGER;
    return [...base]
      .sort((a, b) => pos(a.id) - pos(b.id) || a.nome.localeCompare(b.nome, 'pt-BR'))
      .slice(0, 8);
  }, [produtosAtivos, buscaProduto, ranking]);

  async function adicionarDoCatalogo(produto: Produto) {
    const eM2 = produto.unidade_medida === 'm2';

    // Custo por unidade (ou por m²) — só é usado pra referência de admin/dono,
    // calculado a partir do BOM (receita) do produto + custos fixos dele.
    // Não é preciso esperar isso pra adicionar o item — se demorar, o item
    // entra sem custo e o admin pode recalcular depois se quiser (não é o
    // caso comum, já que o BOM já vem carregado do cache na maioria das vezes).
    let custoUnitario: number | null = null;
    if (isAdmin) {
      try {
        const bom = await loadBom(produto.id);
        custoUnitario = calcCustoBOM(bom)
          + Number((produto as any).custo_mao_obra ?? 0)
          + Number((produto as any).custo_acabamento ?? 0)
          + Number((produto as any).custo_operacional ?? 0);
      } catch {
        // silencioso — item continua sendo adicionado normalmente sem custo
      }
    }

    focarQtdRef.current = itens.length;
    onChange([...itens, normalizarItem({
      descricao: produto.nome, quantidade: 1,
      preco_unitario: Number(produto.preco_venda ?? 0), desconto: 0,
      unidade: eM2 ? 'm²' : 'un', obs: null, produto_id: produto.id,
      total: 0,
      ...(custoUnitario != null ? { custo_unitario: custoUnitario } as any : {}),
    } as VendaItem, 0)]);
    setBuscaProduto('');
    setMostrar(false);
  }

  // Medidas "L × A cm" gravadas em obs → cm (null se não houver).
  function medidasDeObs(obs?: string | null): { l: number; a: number } | null {
    const m = (obs ?? '').match(/([0-9]+[.,]?[0-9]*)\s*[x×]\s*([0-9]+[.,]?[0-9]*)\s*cm/i);
    if (!m) return null;
    const n = (v: string) => parseFloat(v.replace(',', '.'));
    return { l: n(m[1]), a: n(m[2]) };
  }

  // Item da venda → formato do editor (largura/altura/quantidade/preço já preenchidos).
  function itemParaEditor(it: VendaItem): OrcamentoItem | null {
    if (it.detalhe_placa || !it.produto_id) return null;
    const prod = produtos.find(p => p.id === it.produto_id);
    const med = medidasDeObs(it.obs);
    const porM2 = prod?.unidade_medida === 'm2';
    if (!med && !porM2) return null;
    const desc = descontoEmReais(it as any);
    const base: OrcamentoItem = {
      descricao: it.descricao, produto_id: it.produto_id, quantidade: Number(it.quantidade),
      preco_unitario: Number(it.preco_unitario), total: Number(it.total),
      desconto: Number(it.desconto ?? 0), desconto_valor: desc,
      largura_cm: med?.l ?? null, altura_cm: med?.a ?? null,
      area_m2: med ? (med.l / 100) * (med.a / 100) : null,
      acabamento_id: (it as any).acabamento_id ?? null,
      acabamento_qtd_estoque: (it as any).acabamento_qtd_estoque ?? null,
      tipo_calculo: (med && porM2 ? 'metro' : 'livre') as any,
    };
    return base;
  }

  function aplicarEdicaoM2(idx: number, oi: OrcamentoItem) {
    const antigo = itens[idx];
    const novo = normalizarItem({
      ...antigo,
      descricao: oi.descricao, quantidade: oi.quantidade, preco_unitario: oi.preco_unitario,
      obs: medidasDoItemOrcamento(oi) ?? antigo.obs ?? null,
      produto_id: oi.produto_id ?? antigo.produto_id ?? null,
      total: oi.total,
      ...(oi.custo_unitario != null && isAdmin
        ? { custo_unitario: Math.round(Number(oi.custo_unitario) * (oi.area_m2 != null ? Number(oi.area_m2) : 1) * 10000) / 10000 } as any : {}),
      ...(oi.acabamento_id ? { acabamento_id: oi.acabamento_id, acabamento_qtd_estoque: oi.acabamento_qtd_estoque ?? null } as any : {}),
    } as VendaItem, Number(oi.desconto_valor ?? descontoEmReais(antigo as any)));
    novo.total = Number(oi.total);
    onChange(itens.map((it, i) => (i === idx ? novo : it)));
    setEditandoM2(null);
  }

  // Item calculado no editor de m² entra na venda igual a um item vindo de orçamento:
  // nome do material, quantidade e preço unitário (total ÷ qtd), medidas em obs.
  function adicionarDoEditorM2(oi: OrcamentoItem) {
    const novo = normalizarItem({
      descricao: oi.descricao,
      quantidade: oi.quantidade,
      preco_unitario: oi.preco_unitario,
      desconto: 0,
      unidade: 'un',
      obs: medidasDoItemOrcamento(oi),
      produto_id: oi.produto_id ?? null,
      total: oi.total,
      // custo POR PEÇA (no orçamento, o custo de item por m² vem × área da peça)
      ...(oi.custo_unitario != null && isAdmin
        ? { custo_unitario: Math.round(Number(oi.custo_unitario) * (oi.area_m2 != null ? Number(oi.area_m2) : 1) * 10000) / 10000 } as any : {}),
      ...(oi.acabamento_id ? { acabamento_id: oi.acabamento_id, acabamento_qtd_estoque: oi.acabamento_qtd_estoque ?? null } as any : {}),
    } as VendaItem, 0);
    // o total veio calculado (pode ter arredondamento manual): mantém exatamente o valor do editor
    novo.total = Number(oi.total);
    onChange([...itens, novo]);
    setAbrirM2(false);
  }

  function removerItem(idx: number) { setEditandoNome(null); onChange(itens.filter((_, i) => i !== idx)); }

  // Quantidade ou preço mudando mantêm o desconto em R$ digitado (só limita ao valor da linha).
  function atualizarItem(idx: number, field: keyof VendaItem, val: any) {
    onChange(itens.map((it, i) => {
      if (i !== idx) return it;
      const rsAtual = descontoEmReais(it as any);
      return normalizarItem({ ...it, [field]: val } as VendaItem, field === ('desconto_valor' as any) ? Number(val) : rsAtual);
    }));
  }

  function handleBuscaChange(v: string) {
    setBuscaProduto(v);
    setIndiceAtivo(0);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { atualizarRect(); setMostrar(true); }, 150);
  }

  function handleBuscaKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    // Lista fechada: ↓ abre (útil depois de Esc ou com o campo vazio).
    if (!mostrarSugestoes && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault(); atualizarRect(); setIndiceAtivo(0); setMostrar(true); return;
    }
    if (mostrarSugestoes && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setMostrar(false); return; }
    if (!mostrarSugestoes || produtosFiltrados.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndiceAtivo(i => (i + 1) % produtosFiltrados.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndiceAtivo(i => (i - 1 + produtosFiltrados.length) % produtosFiltrados.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const p = produtosFiltrados[indiceAtivo];
      if (p) adicionarDoCatalogo(p);
    }
  }

  useRolarItemAtivo(dropRef, indiceAtivo, mostrarSugestoes);

  const subtotal = itens.reduce((s, i) => s + Number(i.total), 0);
  const [verCustoDet, setVerCustoDet] = useState(false);
  // Custo total dos itens — só admin/dono, nunca aparece em impressão/mensagem.
  const custoTotalItens = itens.reduce((s, i) => {
    const custo = Number((i as any).custo_unitario ?? 0);
    return custo > 0 ? s + custo * Number(i.quantidade ?? 0) : s;
  }, 0);

  // Portal: renderiza no document.body, position:fixed relativo à viewport
  // getBoundingClientRect() retorna coords relativas à viewport — correto para fixed
  // floating-panel (index.css) dá fundo 100% opaco — NUNCA bg-[#1a2332]
  // aqui (glassmorphism translúcido dos cards, deixa o conteúdo por baixo
  // vazando através do dropdown).
  const dropdown = mostrarSugestoes && dropRect ? createPortal(
    <div
      ref={dropRef}
      style={{
        position: 'fixed',
        ...(dropRect.bottom + 330 > window.innerHeight && dropRect.top > 330
          ? { bottom: window.innerHeight - dropRect.top + 4 }
          : { top: dropRect.bottom + 4 }),
        left: dropRect.left,
        width: dropRect.width,
        zIndex: 99999,
        overflow: 'hidden',
        maxHeight: 320,
        overflowY: 'auto',
      }}
      className="floating-panel"
    >
      {produtosFiltrados.length === 0 ? (
        <p className="px-4 py-3 text-xs text-gray-500">Nenhum produto encontrado.</p>
      ) : produtosFiltrados.map((p, idx) => {
        const eM2 = p.unidade_medida === 'm2';
        const ativoPorTeclado = idx === indiceAtivo;
        return (
          <button
            key={p.id}
            type="button"
            data-nav={idx}
            onMouseDown={e => { e.preventDefault(); adicionarDoCatalogo(p); }}
            onMouseEnter={() => setIndiceAtivo(idx)}
            style={{
              width: '100%', display: 'flex', alignItems: 'center',
              justifyContent: 'space-between', padding: '7px 12px',
              cursor: 'pointer', textAlign: 'left',
            }}
            className={`transition-colors duration-150 border-b border-gray-700/50 ${ativoPorTeclado ? 'bg-blue-900/30' : 'bg-transparent hover:bg-blue-900/20'}`}
          >
            <div className="min-w-0">
              <p className="text-white text-xs font-bold truncate flex items-center gap-1.5">
                {p.nome}
                {eM2 && <span className="text-[8px] font-black bg-blue-500/20 text-blue-400 border border-blue-500/30 px-1 py-0.5 rounded flex-shrink-0">m²</span>}
              </p>
              {p.sku && <p className="text-[10px] text-gray-500 font-mono">{p.sku}</p>}
            </div>
            <span className="text-xs font-black text-green-400 ml-2 flex-shrink-0">
              {fmtBRL(Number(p.preco_venda ?? 0))}{eM2 ? '/m²' : ''}
            </span>
          </button>
        );
      })}
    </div>,
    document.body
  ) : null;

  const podeEditarProduto = (it: VendaItem) => !!it.produto_id && !it.detalhe_placa && !!onEditarProduto && produtos.some(p => p.id === it.produto_id);

  return (
    <div className="space-y-2">

      {/* ── Tabela de itens (a busca fica SEMPRE abaixo dos itens já adicionados) ── */}
      {itens.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-gray-700">
          {/* table-fixed + larguras iguais: Qtd., Preço e Desconto ficam do mesmo tamanho e não cortam o número */}
          <table data-sem-cartoes className="w-full block md:table md:table-fixed tabela-itens md:min-w-[780px]">
            <colgroup>
              <col />
              <col style={{ width: 48 }} />
              <col style={{ width: 112 }} />
              <col style={{ width: 112 }} />
              <col style={{ width: 112 }} />
              <col style={{ width: 112 }} />
              <col style={{ width: 84 }} />
            </colgroup>
            <thead className="hidden md:table-header-group">
              <tr className="text-[11px] font-bold text-gray-400 uppercase bg-gray-800/50 border-b border-gray-700">
                <th className="px-2 py-1 text-left">Descrição</th>
                <th className="px-1 py-1 text-center">Un.</th>
                <th className="px-1 py-1 text-center">Qtd.</th>
                <th className="px-1 py-1 text-center">Preço unit.</th>
                <th className="px-1 py-1 text-center">Desc. R$</th>
                <th className="px-2 py-1 text-right">Total</th>
                <th className="px-1 py-1"></th>
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {itens.map((it, i) => (
                <tr key={i} className="grid grid-cols-3 gap-x-1.5 gap-y-1 p-2 md:p-0 md:table-row border-b border-gray-800 last:border-0 hover:bg-gray-800/20"
                  onKeyDownCapture={e => {
                    // Enter em qualquer campo numérico da linha (qtd, preço, desconto) → volta pra busca do próximo item
                    if (e.key === 'Enter' && editandoNome !== i && (e.target as HTMLElement).tagName === 'INPUT') {
                      e.preventDefault(); e.stopPropagation();
                      buscaInputRef.current?.focus();
                      setTimeout(() => buscaInputRef.current?.focus(), 0);
                    }
                  }}>
                  <td className="col-span-3 min-w-0 md:px-2 md:py-2">
                    {editandoNome === i ? (
                      <input autoFocus value={it.descricao} className={IN}
                        onChange={e => atualizarItem(i, 'descricao', e.target.value)}
                        onBlur={() => setEditandoNome(null)}
                        onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); setEditandoNome(null); } }} />
                    ) : (
                      <>
                        <p className="text-sm text-white font-semibold truncate" title={it.descricao}>{it.descricao}{it.produto_id && !it.detalhe_placa && produtos.length > 0 && !produtos.some(p => p.id === it.produto_id) && <span className="inline-block ml-1.5 text-[10px] font-bold text-yellow-400 bg-yellow-500/10 border border-yellow-500/30 rounded px-1.5 py-0 align-middle" title="Esse produto foi excluído do catálogo. O item continua na venda com o nome e o valor de quando foi lançado.">⚠ produto excluído do catálogo</span>}</p>
                        {/* Detalhe vindo do orçamento: configuração da placa ou medidas do item (ex.: 5 × 5 cm) */}
                        {(() => {
                          const detalhe = it.detalhe_placa ? resumoPlacaLinha(it.detalhe_placa) : (it.obs ?? '');
                          const quando = new Date(it.created_at ?? Date.now()).toLocaleDateString('pt-BR');
                          const linha = [detalhe, `adicionado em ${quando}`].filter(Boolean).join(' · ');
                          return <p className="text-[10px] text-gray-500 truncate" title={linha}>{linha}</p>;
                        })()}
                      </>
                    )}
                  </td>
                  <td className="hidden md:table-cell px-1 py-1 text-center text-xs text-gray-400">{it.unidade ?? 'un'}</td>
                  <td className="md:px-1 md:py-1 min-w-0">
                    <span className="md:hidden block text-[10px] text-gray-500 uppercase">Qtd. ({it.unidade ?? 'un'})</span>
                    <QtdInput id={`item-qtd-${i}`} value={String(it.quantidade ?? '')}
                      onChange={v => atualizarItem(i, 'quantidade', parseFloat(v) || 0)}
                      onEnter={() => buscaInputRef.current?.focus()}
                      className={IN_NUM + ' text-right px-2 min-w-0'} />
                  </td>
                  <td className="md:px-1 md:py-1 min-w-0">
                    <span className="md:hidden block text-[10px] text-gray-500 uppercase">Preço unit.</span>
                    <MoneyInput value={it.preco_unitario} onEnter={() => buscaInputRef.current?.focus()}
                      onChange={v => atualizarItem(i, 'preco_unitario', v)} className={IN + ' text-right px-2 min-w-0'} />
                  </td>
                  <td className="md:px-1 md:py-1 min-w-0">
                    <span className="md:hidden block text-[10px] text-gray-500 uppercase">Desc. R$</span>
                    <MoneyInput value={descontoEmReais(it as any)} onEnter={() => buscaInputRef.current?.focus()}
                      onChange={v => atualizarItem(i, 'desconto_valor' as any, v)} className={IN + ' text-right px-2 min-w-0'} placeholder="0,00" />
                  </td>
                  <td className="col-span-2 md:col-span-1 md:px-2 md:py-1 text-left md:text-right font-bold text-white text-sm whitespace-nowrap self-center">
                    <span className="md:hidden text-[10px] text-gray-500 uppercase font-normal mr-1">Total</span>
                    {fmtBRL(it.total)}
                  </td>
                  <td className="md:px-1 md:py-1 self-center">
                    <div className="flex items-center justify-end md:justify-center gap-3 md:gap-1.5 [&_button]:p-1.5 md:[&_button]:p-0">
                      {podeEditarProduto(it) && (
                        <button
                          title="Editar o cadastro deste produto (ao salvar, volta pra esta venda sem perder nada)"
                          onClick={() => onEditarProduto!(i)}
                          className="text-blue-400/80 hover:text-blue-300 transition-colors inline-flex">
                          <PackageSearch className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        title={itemParaEditor(it) ? 'Editar o item (tamanho, quantidade, preço…) — igual a adicionar, já preenchido' : 'Editar a descrição deste item na venda'}
                        onClick={() => { if (itemParaEditor(it)) setEditandoM2(i); else setEditandoNome(editandoNome === i ? null : i); }}
                        className="text-gray-500 hover:text-blue-400 transition-colors inline-flex">
                        {editandoNome === i ? <Check className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                      </button>
                      <button title="Remover item" onClick={() => removerItem(i)} className="text-gray-600 hover:text-red-400 transition-colors inline-flex">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Buscar produto do catálogo ── */}
      <div ref={wrapRef} className="flex flex-wrap md:flex-nowrap items-stretch gap-2">
        <div
          ref={inputRef}
          className="flex-1 basis-full md:basis-auto min-w-0 flex items-center gap-2 bg-[#0d1117] border border-blue-500/30 rounded-lg px-2.5 py-1.5 focus-within:border-blue-500 transition-colors"
        >
          <input
            ref={buscaInputRef}
            value={buscaProduto}
            onChange={e => handleBuscaChange(e.target.value)}
            onFocus={() => { atualizarRect(); setMostrar(true); }}
            onKeyDown={handleBuscaKeyDown}
            placeholder="Adicionar produto: nome ou SKU (setas + Enter)"
            className="flex-1 min-w-0 bg-transparent text-white text-base md:text-xs placeholder-gray-600 focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={() => setAbrirM2(true)}
          title="Calcular item por m² (largura × altura × quantidade)"
          className="flex-1 md:flex-none justify-center min-h-10 md:min-h-0 flex items-center gap-1.5 px-3 rounded-lg border border-blue-500/40 bg-blue-600/15 hover:bg-blue-600/30 text-blue-300 text-xs font-bold whitespace-nowrap transition-colors"
        >
          <Ruler className="w-3.5 h-3.5" /> m² Material
        </button>
        {onCriarProduto && (
          <button
            type="button"
            onClick={onCriarProduto}
            title="Cadastrar um produto novo (ao salvar, volta pra esta venda sem perder nada)"
            className="flex-1 md:flex-none justify-center min-h-10 md:min-h-0 flex items-center gap-1.5 px-3 rounded-lg border border-green-500/40 bg-green-600/15 hover:bg-green-600/30 text-green-300 text-xs font-bold whitespace-nowrap transition-colors"
          >
            <PackagePlus className="w-3.5 h-3.5" /> Novo produto
          </button>
        )}
        {dropdown}
        {produtosAtivos.length === 0 && (
          <p className="text-[10px] text-yellow-400 mt-1">Nenhum produto ativo cadastrado em Produtos.</p>
        )}
      </div>

      {(abrirM2 || editandoM2 !== null) && createPortal(
        <div className="fixed inset-0 z-[9990] bg-black/60 backdrop-blur-sm flex items-start justify-center overflow-y-auto p-2 md:p-4"
             onMouseDown={e => { if (e.target === e.currentTarget) { setAbrirM2(false); setEditandoM2(null); } }}>
          <div className="w-full max-w-2xl my-2 md:my-6">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-black text-white">{editandoM2 !== null ? 'Editar item' : 'Item por m² / material'}</h3>
              <button onClick={() => { setAbrirM2(false); setEditandoM2(null); }} className="text-gray-400 hover:text-white" title="Fechar">
                <X className="w-4 h-4" />
              </button>
            </div>
            <ItemOrcEditor
              key={editandoM2 ?? 'novo'}
              abaInicial="metro"
              mostrarCusto={isAdmin}
              editando={editandoM2 !== null ? itemParaEditor(itens[editandoM2]) : null}
              onAdicionar={oi => (editandoM2 !== null ? aplicarEdicaoM2(editandoM2, oi) : adicionarDoEditorM2(oi))}
              onCancelar={() => { setAbrirM2(false); setEditandoM2(null); }}
            />
          </div>
        </div>,
        document.body,
      )}

      {/* ── Subtotal ── */}
      {itens.length > 0 && (
        <div className="flex items-center justify-end gap-3 flex-wrap pr-1">
          {isAdmin && custoTotalItens > 0 && (
            <span className="flex items-center gap-1.5 bg-red-500/10 border border-red-500/20 rounded-md px-2 py-0.5 text-[10px]">
              <span className="font-bold text-red-400 uppercase">🔒 Custo</span>
              <span className="font-black text-red-300">{fmtBRL(custoTotalItens)}</span>
              {subtotal > 0 && (
                <span className="text-gray-500">· Margem {(((subtotal - custoTotalItens) / subtotal) * 100).toFixed(1)}%</span>
              )}
            </span>
          )}
          {isAdmin && custoTotalItens > 0 && (
            <button type="button" onClick={() => setVerCustoDet(v => !v)}
              className="text-[10px] font-bold text-red-400/70 hover:text-red-300 underline">
              {verCustoDet ? 'Esconder detalhamento' : 'Ver detalhamento do custo'}
            </button>
          )}
          <span className="text-[11px] text-gray-500">{itens.length} item(s)</span>
          <span className="text-sm font-black text-white">{fmtBRL(subtotal)}</span>
        </div>
      )}
      {isAdmin && verCustoDet && custoTotalItens > 0 && (
        <div className="bg-red-500/5 border border-red-500/20 rounded-lg p-2">
          <DetalheCustoItens itens={itens as any} />
        </div>
      )}
    </div>
  );
}
