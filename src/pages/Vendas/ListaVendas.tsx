// src/pages/Vendas/ListaVendas.tsx
// Tabela de vendas reaproveitável — recebe quais status mostrar e título da página.
// Usado por: Pedidos.tsx, Historico.tsx, EmProducao.tsx, Entregues.tsx
import { BarraInferior } from '../../components/BarraInferior';
import { usePersistente } from '../../hooks/usePersistente';
import { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { useNavigate } from 'react-router-dom';
import { useVendas, useVendaItens } from '../../hooks/useVendas';
import { useClientes } from '../../hooks/useClientes';
import { formatarEnderecoCliente } from '../../types/cliente';
import { useConfiguracoes } from '../../hooks/useConfiguracoes';
import { useRole } from '../../hooks/useRole';
import { Venda, StatusVenda, STATUS_VENDA } from '../../types/venda';
import { formatarDescricaoImpressaoPlaca } from '../../lib/placaCalc';
import { correspondeABuscaEmCampos } from '../../lib/buscaFlexivel';
import { useConfirm } from '../../components/ui/ConfirmModal';
import { DollarSign, ClipboardList, X, LucideIcon, ChevronLeft, ChevronRight, Printer, CheckSquare, Square } from 'lucide-react';
import { MonthInput } from '../../components/ui/MonthInput';
import { OrdenarMenu, aplicarOrdenacao, Ordenacao } from '../../components/ui/OrdenarMenu';
import { FiltroModal, CampoFiltro, FiltroValor, passaPeriodo, passaMulti, passaFaixa, passaSimNao, periodoAtivo, dataUsada } from '../../components/ui/FiltroModal';
import { CabecalhoFiltro } from '../../components/ui/CabecalhoFiltro';
import { useVendasFiltroDados } from '../../hooks/useVendasFiltroDados';
import { useContasBancarias } from '../../hooks/useContasBancarias';
import { useEffect } from 'react';
import { DocumentoImpressaoData } from '../../components/impressao/DocumentoImpressao';
import { imprimirDocumento } from '../../components/impressao/imprimirDocumento';
import { DEFAULT_LAYOUT_VENDA } from '../../types/layoutImpressao';

const fmtBRL  = (v: number | null | undefined) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtData = (d?: string | null) => d ? new Date(d + 'T00:00:00').toLocaleDateString('pt-BR') : '—';

type KpiConfig = {
  label: string;
  icon: LucideIcon;
  color: string;
  calcular: (vendas: Venda[]) => string | number;
};

type ListaVendasProps = {
  titulo: string;
  icon: LucideIcon;
  /** Quais status aparecem nesta lista. undefined = todos */
  statusPermitidos?: StatusVenda[];
  /** Rota base para abrir o detalhe (ex: '/vendas/nova') */
  rotaDetalhe: string;
  /** Rota desta própria lista, para o botão "Editar" voltar corretamente */
  rotaAtual: string;
  /** KPIs customizados no topo. Se omitido, usa o padrão (total vendido + qtde) */
  kpis?: KpiConfig[];
  /** Mostra filtro de status dentro da lista (útil no Histórico) */
  mostrarFiltroStatus?: boolean;
  /** Mostra botão "+ Nova Venda" */
  mostrarBotaoNovo?: boolean;
  mensagemVazio?: string;
};

export function ListaVendas({
  titulo,
  icon: Icon,
  statusPermitidos,
  rotaDetalhe,
  rotaAtual,
  kpis,
  mostrarFiltroStatus = false,
  mostrarBotaoNovo = false,
  mensagemVazio = 'Nenhuma venda encontrada.',
}: ListaVendasProps) {
  const navigate = useNavigate();
  const { data: vendasTodas = [], isLoading, deletar } = useVendas();
  // Vendas que nasceram de um pedido do site (loja virtual): mostram "Loja virtual" em vez de "Orç. #"
  const { data: vendasLoja } = useQuery({
    queryKey: ['vendas-da-loja'],
    queryFn: async () => {
      const { data, error } = await supabase.from('orcamentos').select('venda_id').eq('origem', 'loja').not('venda_id', 'is', null);
      if (error) throw error;
      return new Set((data ?? []).map((o: any) => o.venda_id as string));
    },
    staleTime: 60 * 1000,
  });
  const ehLoja = (v: { id: string }) => !!vendasLoja?.has(v.id);
  const { data: clientes = [] } = useClientes();
  const { data: cfg } = useConfiguracoes();
  const { confirmar, ConfirmModal } = useConfirm();
  const { isVendedor } = useRole();

  const [filtroExtra, setFiltroExtra] = usePersistente<'todos' | StatusVenda>('aba', 'todos');
  const [busca, setBusca] = usePersistente('busca', '');
  // Ordenação e filtros avançados — padrão do sistema (ver OrdenarMenu.tsx
  // e FiltrosAvancados.tsx), reaproveitado em todas as listas.
  const [ordenacao, setOrdenacao] = useState<Ordenacao | null>({ campo: 'data', direcao: 'desc' });
  const [filtrosAv, setFiltrosAv] = usePersistente<FiltroValor>('filtros', {});
  const { itens: itensFiltro, pagamentos: pagsFiltro } = useVendasFiltroDados();
  const { data: contas = [] } = useContasBancarias();

  // Filtro de mês: por padrão só mostra o mês atual, pra não empilhar vendas
  // antigas na tela sem necessidade — mas é fácil trocar de mês ou ver tudo.
  const mesAtualYM = useMemo(() => {
    const h = new Date();
    return `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}`;
  }, []);
  const [mes, setMes] = useState<string | null>(mesAtualYM);

  function deslocarMes(delta: number) {
    setMes(atual => {
      const base = atual ?? mesAtualYM;
      const [y, m] = base.split('-').map(Number);
      const d = new Date(y, m - 1 + delta, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    });
  }

  // Filtra pelos status permitidos nesta tela
  const vendasBase = useMemo(() => {
    if (!statusPermitidos) return vendasTodas;
    return vendasTodas.filter(v => statusPermitidos.includes(v.status));
  }, [vendasTodas, statusPermitidos]);

  // Só o filtro de mês, sem status/busca — usado no header e nos KPIs, que
  // ficam estáveis conforme você clica nas abas de status (igual sempre foi),
  // só que agora escopados ao mês selecionado.
  const vendasDoMes = useMemo(() =>
    vendasBase.filter(v => !mes || (v.data_venda ?? '').startsWith(mes)),
    [vendasBase, mes]
  );

  const buscando = busca.trim() !== '';

  // Dados por venda para os filtros (forma/conta vêm dos pagamentos; produto vem dos itens).
  const formasPorVenda = useMemo(() => {
    const m = new Map<string, Set<string>>();
    pagsFiltro.forEach(p => { if (p.forma_pagamento) { (m.get(p.venda_id) ?? m.set(p.venda_id, new Set()).get(p.venda_id)!).add(p.forma_pagamento); } });
    return m;
  }, [pagsFiltro]);
  const contasPorVenda = useMemo(() => {
    const m = new Map<string, Set<string>>();
    pagsFiltro.forEach(p => { if (p.conta_id) { (m.get(p.venda_id) ?? m.set(p.venda_id, new Set()).get(p.venda_id)!).add(p.conta_id); } });
    return m;
  }, [pagsFiltro]);
  const produtosPorVenda = useMemo(() => {
    const m = new Map<string, string>();
    itensFiltro.forEach(i => m.set(i.venda_id, `${m.get(i.venda_id) ?? ''} | ${i.descricao ?? ''}`));
    return m;
  }, [itensFiltro]);
  const formasDe = (v: Venda): string[] => {
    const f = Array.from(formasPorVenda.get(v.id) ?? []);
    if (f.length === 0 && v.forma_pagamento) f.push(v.forma_pagamento);
    return f.length ? f : ['__nd__'];
  };
  const clientePorId = useMemo(() => new Map(clientes.map(c => [c.id, c])), [clientes]);
  const hojeISO = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const situacaoFin = (v: Venda) => {
    const tot = Number(v.valor_total ?? v.total ?? 0), pago = Number(v.valor_pago ?? 0);
    return tot > 0 && pago >= tot ? 'quitada' : pago > 0 ? 'parcial' : 'aberta';
  };

  const opcoesFiltro = useMemo(() => {
    const uniq = (arr: (string | null | undefined)[]) =>
      Array.from(new Set(arr.map(x => (x ?? '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const op = (arr: string[]) => arr.map(x => ({ value: x, label: x }));
    const statusLista = (statusPermitidos ?? (Object.keys(STATUS_VENDA) as StatusVenda[]));
    const cidades = uniq(vendasBase.map(v => clientePorId.get(v.cliente_id ?? '')?.cidade));
    const estados = uniq(vendasBase.map(v => clientePorId.get(v.cliente_id ?? '')?.estado));
    return {
      status: statusLista.map(s => ({ value: s, label: STATUS_VENDA[s]?.label ?? s })),
      vendedores: op(uniq(vendasBase.map(v => v.vendedor))),
      tipos: op(uniq(vendasBase.map(v => v.tipo))),
      formas: [{ value: '__nd__', label: '— Não definida —' }, ...op(uniq([...pagsFiltro.map(p => p.forma_pagamento), ...vendasBase.map(v => v.forma_pagamento)]))],
      contas: contas.map(c => ({ value: c.id, label: c.nome })),
      cidades: op(cidades), estados: op(estados),
    };
  }, [vendasBase, pagsFiltro, contas, clientePorId, statusPermitidos]);

  const camposFiltro = useMemo<CampoFiltro[]>(() => [
    { tipo: 'periodo', chave: 'periodo', label: 'Data', datas: [
      { value: 'data_venda', label: 'Data da venda' }, { value: 'data_entrega', label: 'Data de entrega' }, { value: 'created_at', label: 'Data de criação' }] },
    { tipo: 'busca', chave: 'busca', label: 'Busca (cliente, solicitante, nº, tipo, palavra-chave)', placeholder: 'Cód., cliente, solicitante, palavra-chave...' },
    { tipo: 'busca', chave: 'produto', label: 'Vendas com o produto / serviço', placeholder: 'Nome do item vendido' },
    { tipo: 'busca', chave: 'obs', label: 'Buscar nas observações', placeholder: 'Texto das observações' },
    { tipo: 'faixa', chave: 'valor', label: 'Valor da venda' },
    { tipo: 'multi', chave: 'status', label: 'Situação', opcoes: opcoesFiltro.status },
    { tipo: 'multi', chave: 'vendedor', label: 'Vendedor', opcoes: opcoesFiltro.vendedores },
    { tipo: 'multi', chave: 'forma', label: 'Forma de pagamento', opcoes: opcoesFiltro.formas },
    { tipo: 'multi', chave: 'conta', label: 'Conta destino', opcoes: opcoesFiltro.contas },
    { tipo: 'multi', chave: 'tipo', label: 'Tipo', opcoes: opcoesFiltro.tipos },
    { tipo: 'multi', chave: 'financeiro', label: 'Situação financeira', opcoes: [
      { value: 'quitada', label: 'Quitada' }, { value: 'parcial', label: 'Parcialmente paga' }, { value: 'aberta', label: 'Sem pagamento' }] },
    { tipo: 'multi', chave: 'estado', label: 'Estado (do cliente)', opcoes: opcoesFiltro.estados },
    { tipo: 'multi', chave: 'cidade', label: 'Cidade (do cliente)', opcoes: opcoesFiltro.cidades },
    { tipo: 'simnao', chave: 'atrasada', label: 'Entrega atrasada' },
    { tipo: 'simnao', chave: 'semData', label: 'Sem data de entrega' },
    { tipo: 'simnao', chave: 'orcamento', label: 'Veio de orçamento' },
    { tipo: 'simnao', chave: 'loja', label: 'Veio da loja virtual' },
    { tipo: 'simnao', chave: 'cadastrado', label: 'Cliente cadastrado' },
    { tipo: 'simnao', chave: 'desconto', label: 'Com desconto' },
    { tipo: 'simnao', chave: 'frete', label: 'Com frete' },
  ], [opcoesFiltro]);

  const filtradas = useMemo(() => {
    const f = filtrosAv;
    const usaPeriodo = periodoAtivo(f.periodo);
    const campoData = dataUsada(f.periodo, 'data_venda');
    const buscaModal = String(f.busca ?? '').trim();
    const prod = String(f.produto ?? '').trim().toLowerCase();
    const obs = String(f.obs ?? '').trim().toLowerCase();
    const base = vendasBase
      .filter(v => filtroExtra === 'todos' || v.status === filtroExtra)
      // Pesquisando (ou com período escolhido nos filtros): ignora o mês da navegação
      .filter(v => buscando || usaPeriodo || !mes || (v.data_venda ?? '').startsWith(mes))
      .filter(v => correspondeABuscaEmCampos([v.cliente_nome, (v as any).solicitante, v.numero, v.palavra_chave], busca))
      .filter(v => passaPeriodo(f.periodo, (v as any)[campoData]))
      .filter(v => !buscaModal || correspondeABuscaEmCampos([v.cliente_nome, (v as any).solicitante, v.numero, v.palavra_chave, v.tipo, v.vendedor], buscaModal))
      .filter(v => !prod || (produtosPorVenda.get(v.id) ?? '').toLowerCase().includes(prod))
      .filter(v => !obs || (v.observacoes ?? '').toLowerCase().includes(obs))
      .filter(v => passaFaixa(f.valor, v.valor_total ?? v.total))
      .filter(v => passaMulti(f.status, v.status))
      .filter(v => passaMulti(f.vendedor, v.vendedor ?? ''))
      .filter(v => passaMulti(f.forma, formasDe(v)))
      .filter(v => passaMulti(f.conta, Array.from(contasPorVenda.get(v.id) ?? [])))
      .filter(v => passaMulti(f.tipo, v.tipo ?? ''))
      .filter(v => passaMulti(f.financeiro, situacaoFin(v)))
      .filter(v => passaMulti(f.estado, clientePorId.get(v.cliente_id ?? '')?.estado ?? ''))
      .filter(v => passaMulti(f.cidade, clientePorId.get(v.cliente_id ?? '')?.cidade ?? ''))
      .filter(v => passaSimNao(f.atrasada, !!v.data_entrega && v.data_entrega < hojeISO && !['entregue', 'cancelado'].includes(v.status)))
      .filter(v => passaSimNao(f.semData, !v.data_entrega))
      .filter(v => passaSimNao(f.orcamento, !ehLoja(v) && (!!v.orcamento_origem_id || !!v.orcamento_origem_numero)))
      .filter(v => passaSimNao(f.loja, ehLoja(v)))
      .filter(v => passaSimNao(f.cadastrado, !!v.cliente_id))
      .filter(v => passaSimNao(f.desconto, Number(v.desconto ?? 0) > 0 || Number(v.desconto_valor ?? 0) > 0))
      .filter(v => passaSimNao(f.frete, Number(v.frete ?? 0) > 0));
    return aplicarOrdenacao(base, ordenacao, {
      data:    v => v.data_venda,
      cliente: v => v.cliente_nome,
      valor:   v => Number(v.valor_total ?? 0),
      numero:  v => Number(v.numero ?? 0),
    });
  }, [vendasBase, filtroExtra, mes, busca, buscando, filtrosAv, ordenacao, produtosPorVenda, formasPorVenda, contasPorVenda, clientePorId, hojeISO]);

  // Impressão a partir da lista
  const [imprimindoId, setImprimindoId] = useState<string | null>(null);
  const vendaImprimir = vendasTodas.find(v => v.id === imprimindoId) ?? null;
  const { data: itensImprimir } = useVendaItens(imprimindoId);
  const layoutVenda = { ...DEFAULT_LAYOUT_VENDA, ...(cfg?.layout_impressao_venda ?? {}) };

  // Seleção múltipla: marca várias vendas pra imprimir em lote (sequencial),
  // excluir em lote, ou só ver a soma (ex: "quanto esse cliente comprou
  // esse mês" — marca tudo dele e olha o total aqui embaixo).
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());
  const [filaImpressao, setFilaImpressao] = useState<string[]>([]);

  function toggleSelecionada(id: string) {
    setSelecionadas(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }
  function toggleTodasVisiveis() {
    setSelecionadas(prev => {
      const todasMarcadas = filtradas.every(v => prev.has(v.id));
      const next = new Set(prev);
      if (todasMarcadas) {
        filtradas.forEach(v => next.delete(v.id));
      } else {
        filtradas.forEach(v => next.add(v.id));
      }
      return next;
    });
  }
  const totalSelecionadas = vendasTodas
    .filter(v => selecionadas.has(v.id))
    .reduce((s, v) => s + Number(v.valor_total ?? v.total ?? 0), 0);

  function imprimirSelecionadas() {
    if (selecionadas.size === 0) return;
    setFilaImpressao(Array.from(selecionadas));
  }

  // Processa a fila uma de cada vez — só chama a próxima quando a anterior
  // já disparou a janela de impressão (senão os popups de impressão do
  // navegador se atropelam e só a última funciona direito).
  useEffect(() => {
    if (imprimindoId === null && filaImpressao.length > 0) {
      const [proximo, ...resto] = filaImpressao;
      setFilaImpressao(resto);
      setImprimindoId(proximo);
    }
  }, [imprimindoId, filaImpressao]);

  async function excluirSelecionadas() {
    if (selecionadas.size === 0) return;
    const ok = await confirmar(
      `Remover ${selecionadas.size} venda(s) selecionada(s)? Essa ação não pode ser desfeita.`,
      'Excluir vendas selecionadas'
    );
    if (!ok) return;
    selecionadas.forEach(id => deletar(id));
    setSelecionadas(new Set());
  }

  const docImpressaoLista: DocumentoImpressaoData | null =
    vendaImprimir && itensImprimir ? {
      tipo: 'venda',
      numero: vendaImprimir.numero ?? null,
      data: vendaImprimir.data_venda ?? null,
      dataEntrega: vendaImprimir.data_entrega ?? null,
      clienteNome: vendaImprimir.cliente_nome,
      solicitante: (vendaImprimir as any).solicitante ?? null,
      clienteTelefone: clientes.find(c => c.id === vendaImprimir.cliente_id)?.telefone ?? null,
      clienteEmail: clientes.find(c => c.id === vendaImprimir.cliente_id)?.email ?? null,
      clienteEndereco: formatarEnderecoCliente(clientes.find(c => c.id === vendaImprimir.cliente_id)) || null,
      itens: itensImprimir.map(i => ({
        descricao: formatarDescricaoImpressaoPlaca(i.descricao, i.detalhe_placa, i.obs), quantidade: Number(i.quantidade),
        unidade: i.unidade ?? 'un', precoUnitario: Number(i.preco_unitario),
        desconto: Number(i.desconto ?? 0), descontoValor: (i as any).desconto_valor != null ? Number((i as any).desconto_valor) : null, total: Number(i.total),
      })),
      subtotal: itensImprimir.reduce((s, i) => s + Number(i.total), 0),
      descontoGlobalPct: Number(vendaImprimir.desconto ?? 0),
      total: Number(vendaImprimir.valor_total ?? vendaImprimir.total ?? 0),
      valorPago: vendaImprimir.valor_pago,
      formaPagamento: vendaImprimir.forma_pagamento,
      observacoes: vendaImprimir.observacoes,
    } : null;

  useEffect(() => {
    if (!imprimindoId || !docImpressaoLista) return;
    imprimirDocumento(layoutVenda, cfg ?? {}, docImpressaoLista);
    setImprimindoId(null);
  }, [imprimindoId, docImpressaoLista]);

  function abrirDetalhe(v: Venda) {
    navigate(`${rotaDetalhe}/${v.id}`, { state: { from: rotaAtual } });
  }

  // KPIs padrão se não vier customizado
  const kpisBase: KpiConfig[] = kpis ?? [
    {
      label: 'Total',
      icon: DollarSign,
      color: 'text-green-400',
      calcular: (lista) => fmtBRL(lista.reduce((s, v) => s + Number(v.valor_total ?? v.total ?? 0), 0)),
    },
    {
      label: 'Quantidade',
      icon: ClipboardList,
      color: 'text-blue-400',
      calcular: (lista) => lista.length,
    },
  ];

  // Vendedor não vê o valor total consolidado de vendas — só o valor de
  // cada venda individualmente na tabela. Sem opção de revelar aqui.
  const kpisAtivos = kpisBase.filter(k => !(isVendedor && k.label === 'Total'));

  if (isLoading) return <div className="p-8 text-blue-500 animate-pulse font-bold">Carregando...</div>;

  return (
    <>
      <ConfirmModal />
      <div className={`p-3 md:p-6 space-y-3 md:space-y-6 ${selecionadas.size > 0 ? 'pb-28 md:pb-24' : ''}`}>
        <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
          <div>
            <h1 className="text-xl md:text-2xl font-black text-white flex items-center gap-2">
              <Icon className="w-5 h-5 md:w-6 md:h-6 text-blue-400" /> {titulo}
            </h1>
            <p className="text-gray-500 text-sm">{buscando ? `${filtradas.length} venda(s) encontradas em todos os meses` : `${vendasDoMes.length} venda(s)${mes ? ' neste mês' : ''}`}</p>
          </div>
          <div className="flex items-center gap-2 md:gap-3 flex-wrap">
            {/* Compacto — mesmo padrão do Fluxo de Caixa: card pequeno com
                ícone + label + valor, encaixado ao lado do título em vez de
                ocupar uma linha inteira embaixo. */}
            {kpisAtivos.map((k, i) => {
              const KIcon = k.icon;
              const valor = k.calcular(vendasDoMes);
              return (
                <div key={i} className="bg-[#1f2937] border border-gray-700 rounded-xl px-3 md:px-4 py-2 flex items-center gap-2">
                  <div className="p-1.5 rounded-lg bg-gray-800/60">
                    <KIcon className={`w-4 h-4 ${k.color}`} />
                  </div>
                  <div>
                    <p className="text-[8px] font-bold text-gray-500 uppercase whitespace-nowrap leading-tight">{k.label}</p>
                    <p className={`text-sm font-black ${k.color} whitespace-nowrap`}>{valor}</p>
                  </div>
                </div>
              );
            })}
            {mostrarBotaoNovo && (
              <button
                onClick={() => navigate(`${rotaDetalhe}/__novo__`, { state: { from: rotaAtual } })}
                className="bg-blue-600 hover:bg-blue-500 text-white px-5 py-2.5 rounded-xl font-bold text-sm transition-all shadow-lg shadow-blue-900/30 whitespace-nowrap min-h-10 w-full sm:w-auto"
              >
                + Nova Venda
              </button>
            )}
          </div>
        </div>

        <div className="flex gap-2 flex-wrap items-center">
          {/* Navegador de mês — padrão mês atual, ajustável ou removível */}
          <div className="flex items-center gap-1 bg-[#1f2937] border border-gray-700 rounded-xl px-1.5 py-1.5 flex-shrink-0">
            <button onClick={() => deslocarMes(-1)} title="Mês anterior"
              className="p-2 md:p-1 rounded-md text-gray-400 hover:text-white hover:bg-gray-700 transition-colors">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <MonthInput
              value={mes}
              onChange={v => setMes(v || null)}
              className="bg-[#111827] border border-gray-700 rounded-lg px-3 py-1.5 text-white text-xs font-bold capitalize min-w-[132px] max-w-[48vw]"
            />
            <button onClick={() => deslocarMes(1)} title="Próximo mês"
              className="p-2 md:p-1 rounded-md text-gray-400 hover:text-white hover:bg-gray-700 transition-colors">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          {mes ? (
            <button onClick={() => setMes(null)}
              className="text-[11px] font-bold text-blue-400 hover:text-blue-300 underline flex-shrink-0">
              Ver todos os meses
            </button>
          ) : (
            <button onClick={() => setMes(mesAtualYM)}
              className="text-[11px] font-bold text-blue-400 hover:text-blue-300 underline flex-shrink-0">
              Voltar pro mês atual
            </button>
          )}

          {mostrarFiltroStatus && (
            <div className="flex gap-1 bg-[#1f2937] border border-gray-700 rounded-xl p-1 flex-wrap max-w-full">
              {(['todos', ...(statusPermitidos ?? Object.keys(STATUS_VENDA) as StatusVenda[])] as const).map(f => (
                <button key={f} onClick={() => setFiltroExtra(f as any)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all capitalize ${
                    filtroExtra === f ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white'
                  }`}>
                  {f === 'todos' ? 'Todos' : STATUS_VENDA[f as StatusVenda]?.label ?? f}
                </button>
              ))}
            </div>
          )}
          <input
            value={busca}
            onChange={e => setBusca(e.target.value)}
            placeholder="Buscar por cliente, solicitante, nº ou palavra-chave..."
            className="flex-1 min-w-0 basis-full sm:basis-auto sm:min-w-48 bg-[#1f2937] border border-gray-700 rounded-xl px-4 py-2 text-white text-base md:text-sm placeholder-gray-600 focus:outline-none focus:border-blue-500"
          />
          <OrdenarMenu
            valor={ordenacao}
            onChange={setOrdenacao}
            campos={[
              { key: 'data',    label: 'Data',    labelAsc: 'Mais antiga primeiro', labelDesc: 'Mais recente primeiro' },
              { key: 'valor',   label: 'Valor',   labelAsc: 'Menor primeiro',       labelDesc: 'Maior primeiro' },
              { key: 'cliente', label: 'Cliente',  labelAsc: 'A → Z',                labelDesc: 'Z → A' },
              { key: 'numero',  label: 'Nº da venda' },
            ]}
          />
          <FiltroModal campos={camposFiltro} valor={filtrosAv} onChange={setFiltrosAv} titulo="Filtro avançado — Vendas" />
        </div>

        <div className="bg-[#1f2937] border border-gray-700 rounded-xl overflow-hidden">
          <div className="md:hidden flex items-center gap-2 px-3 py-2 border-b border-gray-700 bg-gray-800/40">
            <button onClick={toggleTodasVisiveis} className="flex items-center gap-2 text-xs font-bold text-gray-400 min-h-9">
              {filtradas.length > 0 && filtradas.every(v => selecionadas.has(v.id))
                ? <CheckSquare className="w-4 h-4 text-blue-400" />
                : <Square className="w-4 h-4" />}
              Selecionar todas
            </button>
          </div>
          <div className="md:overflow-x-auto">
          <table data-sem-cartoes className="w-full text-sm block md:table">
            <thead className="hidden md:table-header-group">
              <tr className="text-gray-400 text-[10px] font-bold uppercase border-b border-gray-700 bg-gray-800/40">
                <th className="px-3 py-3 text-center w-8">
                  <button onClick={toggleTodasVisiveis} title="Selecionar/desmarcar todas visíveis" className="text-gray-500 hover:text-blue-400 transition-colors">
                    {filtradas.length > 0 && filtradas.every(v => selecionadas.has(v.id))
                      ? <CheckSquare className="w-4 h-4 text-blue-400" />
                      : <Square className="w-4 h-4" />}
                  </button>
                </th>
                <th className="px-5 py-3 text-left">Nº</th>
                <th className="px-5 py-3 text-left">Cliente</th>
                <th className="px-5 py-3 text-left">Data</th>
                <th className="px-5 py-3 text-left">Entrega</th>
                <th className="px-5 py-3 text-right">Valor</th>
                <th className="px-5 py-3 text-left">
                  <CabecalhoFiltro label="Vendedor" valor={filtrosAv.vendedor?.length === 1 ? filtrosAv.vendedor[0] : ''}
                    opcoes={opcoesFiltro.vendedores} onChange={x => setFiltrosAv(p => ({ ...p, vendedor: x ? [x] : [] }))} />
                </th>
                <th className="px-5 py-3 text-left">
                  <CabecalhoFiltro label="Pagamento" valor={filtrosAv.forma?.length === 1 ? filtrosAv.forma[0] : ''}
                    opcoes={opcoesFiltro.formas} onChange={x => setFiltrosAv(p => ({ ...p, forma: x ? [x] : [] }))} />
                </th>
                <th className="px-5 py-3 text-center">
                  <CabecalhoFiltro label="Status" align="center" valor={filtrosAv.status?.length === 1 ? filtrosAv.status[0] : ''}
                    opcoes={opcoesFiltro.status} onChange={x => setFiltrosAv(p => ({ ...p, status: x ? [x] : [] }))} />
                </th>
                <th className="px-5 py-3 text-center">Ações</th>
              </tr>
            </thead>
            <tbody className="block md:table-row-group">
              {filtradas.length === 0 && (
                <tr className="block md:table-row"><td colSpan={10} className="block md:table-cell px-5 py-12 text-center text-gray-600">{mensagemVazio}</td></tr>
              )}
              {filtradas.map(v => {
                const st = STATUS_VENDA[v.status] ?? STATUS_VENDA.orcamento;
                const totalPago  = Number(v.valor_pago ?? 0);
                const totalVenda = Number(v.valor_total ?? v.total ?? 0);
                const quitado = totalVenda > 0 && totalPago >= totalVenda;
                const marcada = selecionadas.has(v.id);
                return (
                  <tr key={v.id} onClick={() => abrirDetalhe(v)}
                    className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 md:table-row md:p-0 border-b border-gray-800 hover:bg-gray-800/30 transition-colors cursor-pointer ${marcada ? 'bg-blue-500/5' : ''}`}>
                    <td className="order-1 p-0 md:px-3 md:py-3 text-center" onClick={e => e.stopPropagation()}>
                      <button onClick={() => toggleSelecionada(v.id)} className="text-gray-500 hover:text-blue-400 transition-colors">
                        {marcada ? <CheckSquare className="w-4 h-4 text-blue-400" /> : <Square className="w-4 h-4" />}
                      </button>
                    </td>
                    <td className="order-2 p-0 md:px-5 md:py-3 text-gray-500 font-mono text-xs">{v.numero ? `#${v.numero}` : '—'}</td>
                    <td className="order-4 basis-full min-w-0 p-0 md:px-5 md:py-3 font-medium text-white break-words">
                      {v.cliente_nome || '—'}
                      {ehLoja(v) ? (
                        <span className="ml-2 align-middle text-[10px] font-bold px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 whitespace-nowrap" title="Pedido feito no site (loja virtual)">
                          Loja virtual{v.orcamento_origem_numero ? ` #${v.orcamento_origem_numero}` : ''}
                        </span>
                      ) : v.orcamento_origem_numero ? (
                        <span className="ml-2 align-middle text-[10px] font-bold px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-300 border border-purple-500/30 whitespace-nowrap" title="Venda criada a partir de um orçamento">
                          Orç. #{v.orcamento_origem_numero}
                        </span>
                      ) : null}
                    </td>
                    <td className="order-5 p-0 md:px-5 md:py-3 text-gray-400 text-xs">{fmtData(v.data_venda)}</td>
                    <td className="order-6 p-0 md:px-5 md:py-3 text-xs">
                      {v.status === 'entregue' ? (
                        <>
                          <div className="text-gray-300">{fmtData(v.data_entrega)}</div>
                          <div className="text-[9px] text-green-400 font-bold">ENTREGUE</div>
                        </>
                      ) : v.status === 'cancelado' ? (
                        <div className="text-gray-600">{v.data_entrega ? fmtData(v.data_entrega) : '—'}</div>
                      ) : v.data_entrega ? (
                        <>
                          <div className="text-gray-400">{fmtData(v.data_entrega)}</div>
                          {v.data_entrega < hojeISO
                            ? <div className="text-[9px] text-red-400 font-bold">ATRASADA</div>
                            : <div className="text-[9px] text-yellow-400 font-bold">PREVISTA</div>}
                        </>
                      ) : <div className="text-gray-600">—</div>}
                    </td>
                    <td className="order-7 ml-auto p-0 md:px-5 md:py-3 text-right">
                      <div className="font-bold text-white">
                        {fmtBRL(v.valor_total ?? v.total)}
                        {Number((v as any).valor_original ?? 0) > 0 &&
                         Number((v as any).valor_original) > Number(v.valor_total ?? v.total ?? 0) && (
                          <span className="ml-1 text-[9px] text-gray-600 line-through font-normal">
                            {fmtBRL((v as any).valor_original)}
                          </span>
                        )}
                      </div>
                      {quitado
                        ? <div className="text-[9px] text-green-400 font-bold">QUITADO</div>
                        : totalPago > 0
                        ? <div className="text-[9px] text-yellow-400">Pago: {fmtBRL(totalPago)}</div>
                        : null
                      }
                    </td>
                    <td className="order-8 p-0 md:px-5 md:py-3 text-gray-400 text-xs">{v.vendedor || '—'}</td>
                    <td className="order-9 p-0 md:px-5 md:py-3 text-gray-400 text-xs">
                      {formasDe(v).map(x => x === '__nd__' ? '—' : x).join(', ')}
                    </td>
                    <td className="order-3 ml-auto md:ml-0 p-0 md:px-5 md:py-3 text-center">
                      <span className={`px-2 py-1 rounded-full text-[10px] font-bold border ${st.cor}`}>{st.label}</span>
                    </td>
                    <td className="order-10 basis-full p-0 md:px-5 md:py-3 text-center" onClick={e => e.stopPropagation()}>
                      <div className="flex gap-1.5 md:justify-center [&>button]:min-h-9 md:[&>button]:min-h-0 [&>button]:flex-1 md:[&>button]:flex-none">
                        <button onClick={() => abrirDetalhe(v)}
                          className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-blue-500/15 text-blue-400 hover:bg-blue-500/25 border border-blue-500/30 transition-all">
                          Editar
                        </button>
                        <button
                          onClick={() => setImprimindoId(v.id)}
                          disabled={imprimindoId === v.id}
                          className="flex items-center gap-1 text-[10px] font-bold px-2.5 py-1 rounded-lg bg-gray-500/15 text-gray-300 hover:bg-gray-500/25 border border-gray-500/30 disabled:opacity-40 transition-all"
                        >
                          {imprimindoId === v.id ? '...' : 'Imprimir'}
                        </button>
                        <button
                          onClick={async () => {
                            if (await confirmar(`Remover a venda de "${v.cliente_nome}"? Esta ação não pode ser desfeita.`, 'Remover Venda'))
                              deletar(v.id);
                          }}
                          className="flex items-center justify-center px-2.5 py-1 rounded-lg bg-red-500/15 text-red-400 hover:bg-red-500/25 border border-red-500/30 transition-all"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          </div>
        </div>
      </div>

      {/* Barra de seleção — fixa embaixo, só aparece com algo marcado */}
      {selecionadas.size > 0 && (
        <BarraInferior><div className="bg-[#1f2937] border-t border-blue-500/40 shadow-2xl shadow-black/50">
          <div className="max-w-full px-3 md:px-6 py-2 md:py-3 flex items-center gap-2 md:gap-4 flex-wrap">
            <span className="text-sm text-gray-300">
              <span className="font-black text-white">{selecionadas.size}</span> selecionada{selecionadas.size > 1 ? 's' : ''}
            </span>
            <span className="text-sm font-black text-green-400">{fmtBRL(totalSelecionadas)}</span>
            <div className="flex-1" />
            <button onClick={() => setSelecionadas(new Set())}
              className="text-xs font-bold text-gray-400 hover:text-white transition-colors min-h-9">
              Limpar seleção
            </button>
            <button onClick={imprimirSelecionadas} disabled={filaImpressao.length > 0 || imprimindoId !== null}
              className="flex items-center gap-1.5 text-xs font-bold px-3 py-2 min-h-9 rounded-lg bg-gray-600 hover:bg-gray-500 disabled:opacity-40 text-white transition-all">
              <Printer className="w-3.5 h-3.5" />
              {filaImpressao.length > 0 || imprimindoId !== null ? 'Imprimindo...' : 'Imprimir selecionadas'}
            </button>
            <button onClick={excluirSelecionadas}
              className="flex items-center gap-1.5 text-xs font-bold px-3 py-2 min-h-9 rounded-lg bg-red-600 hover:bg-red-500 text-white transition-all">
              <X className="w-3.5 h-3.5" /> Excluir selecionadas
            </button>
          </div>
        </div></BarraInferior>
      )}
    </>
  );
}
