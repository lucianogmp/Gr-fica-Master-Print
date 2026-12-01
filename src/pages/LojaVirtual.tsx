// Loja virtual: onde chegam os pedidos feitos no site. Não é tela de configurar o site (isso fica no /admin da loja).
// Cada pedido do site é guardado como orçamento com origem 'loja' (nada muda no banco para isso); aqui ele é
// mostrado como pedido, com a situação do pagamento online, e vira venda com "Aprovar e virar venda"
// (ou sozinho, quando o pagamento online é confirmado).
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { ChevronLeft, ChevronRight, MessageCircle, Globe, CheckCircle2, XCircle, ExternalLink, Search, CreditCard, ShoppingCart, Clock, Truck } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { Modal } from '../components/ui/Modal';
import { useConfirm } from '../components/ui/ConfirmModal';
import { correspondeABuscaEmCampos } from '../lib/buscaFlexivel';
import { STATUS_VENDA } from '../types/venda';
import { ContatoClienteModal } from './lojaVirtual/ContatoCliente';
import { RelatorioLoja } from './lojaVirtual/RelatorioLoja';
import { situacaoPedidoSite, ehEmAberto, foiCanceladoPeloCliente, type Situacao } from './lojaVirtual/situacaoPedido';
import { MonthInput } from '../components/ui/MonthInput';
import { OrdenarMenu, aplicarOrdenacao, Ordenacao } from '../components/ui/OrdenarMenu';
import { FiltroModal, CampoFiltro, FiltroValor, passaPeriodo, passaMulti, passaFaixa, passaSimNao, periodoAtivo, dataUsada } from '../components/ui/FiltroModal';
import { usePersistente } from '../hooks/usePersistente';
import { useClientes } from '../hooks/useClientes';
import { formaDoMetodoOnline, resumoPagamento, type PagamentoRegistrado } from './lojaVirtual/pagamentoLoja';

type Pedido = {
  id: string;
  /** Descrições dos itens juntas (para o filtro por produto) */
  itensTexto: string;
  numero: number | null;
  cliente_id: string | null;
  cliente_nome: string;
  total: number | null;
  desconto: number | null;
  status: string;
  created_at: string;
  loja_visto_em: string | null;
  venda_id: string | null;
  observacoes: string | null;
  codigo_rastreio: string | null;
  pagamento: { status: 'aguardando' | 'pago' | 'cancelado'; metodo: string | null; parcelas: number | null; comprovante_url: string | null; pago_em: string | null } | null;
  venda: { numero: number | null; status: string } | null;
  /** Andamento dos Correios guardado (atualiza sozinho ao abrir a tela) */
  rastreio: { entregue: boolean; ultimo: string | null } | null;
  /** Pagamentos já recebidos: online (InfinitePay) ou lançados no ERP quando o cliente paga direto com a gráfica. */
  pagamentos: PagamentoRegistrado[];
};

const situacaoDe = (p: Pedido): Situacao =>
  situacaoPedidoSite({ status: p.status, venda_id: p.venda_id, pagamentoStatus: p.pagamento?.status, vendaStatus: p.venda?.status, codigoRastreio: p.codigo_rastreio, rastreioEntregue: p.rastreio?.entregue });

/** Pedido recusado: mostra se foi o próprio cliente que cancelou no site. */
const textoSituacao = (s: Situacao, p: { observacoes: string | null; venda?: { status: string } | null; rastreio?: { ultimo: string | null } | null }) =>
  s === 'recusado' ? (foiCanceladoPeloCliente(p.observacoes) ? 'Cancelado pelo cliente' : 'Recusado pela gráfica')
  : s === 'venda' && p.venda?.status === 'pronto' ? 'Pronto — retirar/enviar'
  : s === 'enviado' && p.rastreio?.ultimo ? `Enviado — ${p.rastreio.ultimo}`
  : ROTULO[s].texto;

const ROTULO: Record<Situacao, { texto: string; cor: string }> = {
  novo:       { texto: 'Novo',                 cor: 'bg-blue-500/15 text-blue-400 border-blue-500/30' },
  aguardando: { texto: 'Aguardando pagamento', cor: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
  pago:       { texto: 'Pago — aprovar',       cor: 'bg-green-500/15 text-green-400 border-green-500/30' },
  enviado:    { texto: 'Enviado — em rota',    cor: 'bg-sky-500/15 text-sky-300 border-sky-500/30' },
  venda:      { texto: 'Em produção',          cor: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' },
  concluido:  { texto: 'Concluído',            cor: 'bg-gray-500/15 text-gray-300 border-gray-500/30' },
  recusado:   { texto: 'Cancelado/recusado',           cor: 'bg-red-500/15 text-red-400 border-red-500/30' },
};

type Aba = 'abertos' | 'enviados' | 'aguardando' | 'concluidos' | 'recusados' | 'todos';
const ABAS: { id: Aba; rotulo: string; passa: (s: Situacao) => boolean }[] = [
  // Em aberto = tudo que ainda precisa de atenção: novos, pagos e vendas em produção/prontas. Só falta pagar? Aba própria.
  { id: 'abertos',    rotulo: 'Em aberto',            passa: ehEmAberto },
  { id: 'enviados',   rotulo: 'Enviados (em rota)',   passa: s => s === 'enviado' },
  { id: 'aguardando', rotulo: 'Aguardando pagamento', passa: s => s === 'aguardando' },
  { id: 'concluidos', rotulo: 'Concluídos',           passa: s => s === 'concluido' },
  { id: 'recusados',  rotulo: 'Cancelados',            passa: s => s === 'recusado' },
  { id: 'todos',      rotulo: 'Todos',                passa: () => true },
];

/** Dia local (America/Sao_Paulo do navegador) de um instante ISO, como AAAA-MM-DD */
const diaLocal = (iso: string) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const METODOS: Record<string, string> = { credit_card: 'Cartão de crédito', debit_card: 'Cartão de débito', pix: 'Pix', boleto: 'Boleto' };
// Valores desta tela sempre aparecem: o "ocultar valores" do Dashboard não vale aqui.
const moeda = (v: number) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });

function usePedidosLoja() {
  return useQuery({
    queryKey: ['loja-virtual'],
    queryFn: async (): Promise<Pedido[]> => {
      const { data, error } = await supabase
        .from('orcamentos')
        .select('id,numero,cliente_id,cliente_nome,total,desconto,status,created_at,loja_visto_em,venda_id,observacoes,codigo_rastreio')
        .eq('origem', 'loja')
        .order('created_at', { ascending: false })
        .limit(500);
      if (error) throw error;
      const lista = (data ?? []) as any[];
      if (lista.length === 0) return [];
      const ids = lista.map(o => o.id);
      const vendaIds = lista.map(o => o.venda_id).filter(Boolean);
      const [pg, vd, pv, it, rs] = await Promise.all([
        supabase.from('loja_pagamentos').select('orcamento_id,status,metodo,parcelas,comprovante_url,pago_em,pago_centavos,valor_centavos').in('orcamento_id', ids),
        vendaIds.length ? supabase.from('vendas').select('id,numero,status').in('id', vendaIds) : Promise.resolve({ data: [] as any[] }),
        vendaIds.length ? supabase.from('pagamentos_venda').select('venda_id,forma_pagamento,valor,parcelas,observacoes').in('venda_id', vendaIds) : Promise.resolve({ data: [] as any[] }),
        supabase.from('orcamento_itens').select('orcamento_id,descricao').in('orcamento_id', ids),
        supabase.from('loja_rastreio_cache').select('orcamento_id,codigo,entregue,eventos').in('orcamento_id', ids),
      ]);
      const rsPor = new Map((rs.data ?? []).map((r: any) => [r.orcamento_id, r]));
      const itensPor = new Map<string, string>();
      for (const x of (it.data ?? []) as any[]) itensPor.set(x.orcamento_id, `${itensPor.get(x.orcamento_id) ?? ''} | ${x.descricao ?? ''}`);
      const pgPor = new Map((pg.data ?? []).map((g: any) => [g.orcamento_id, g]));
      const vdPor = new Map((vd.data ?? []).map((v: any) => [v.id, v]));
      const pvPor = new Map<string, PagamentoRegistrado[]>();
      for (const x of (pv.data ?? []) as any[]) {
        const l = pvPor.get(x.venda_id) ?? [];
        l.push({ forma: x.forma_pagamento, valor: Number(x.valor), parcelas: x.parcelas, origem: String(x.observacoes ?? '').startsWith('loja_pagamento:') ? 'site' : 'loja' });
        pvPor.set(x.venda_id, l);
      }
      return lista.map(o => {
        const g: any = pgPor.get(o.id) ?? null;
        // Venda já tem os pagamentos lançados (inclusive o do site); antes de virar venda, vale o pagamento online confirmado.
        let pagamentos: PagamentoRegistrado[] = o.venda_id ? (pvPor.get(o.venda_id) ?? []) : [];
        if (pagamentos.length === 0 && g?.status === 'pago') {
          pagamentos = [{ forma: formaDoMetodoOnline(g.metodo), valor: Number(g.pago_centavos ?? g.valor_centavos ?? 0) / 100, parcelas: g.parcelas, origem: 'site' }];
        }
        const rc: any = rsPor.get(o.id);
        const rastreio = rc && rc.codigo === String(o.codigo_rastreio ?? '').trim().toUpperCase() ? { entregue: !!rc.entregue, ultimo: (rc.eventos?.[0]?.descricao as string | undefined) ?? null } : null;
        return { ...o, rastreio, itensTexto: itensPor.get(o.id) ?? '', pagamento: g, pagamentos, venda: o.venda_id ? (vdPor.get(o.venda_id) ?? null) : null };
      });
    },
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: 60 * 1000,
  });
}

function usePedidoItens(id: string | null) {
  return useQuery({
    queryKey: ['loja-virtual-itens', id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('orcamento_itens')
        .select('id,descricao,quantidade,preco_unitario,total,observacao_item')
        .eq('orcamento_id', id!)
        .order('created_at');
      if (error) throw error;
      return (data ?? []) as { id: string; descricao: string; quantidade: number; preco_unitario: number; total: number; observacao_item: string | null }[];
    },
  });
}

export function LojaVirtual() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data: pedidos = [], isLoading } = usePedidosLoja();
  const [visao, setVisao] = useState<'pedidos' | 'relatorios'>('pedidos');
  const [aba, setAba] = useState<Aba>('abertos');
  const [busca, setBusca] = useState('');
  // Mês: abre no mês atual para não empilhar pedidos antigos (igual às vendas). Pesquisar ignora o mês.
  const mesAtualYM = useMemo(() => { const h = new Date(); return `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}`; }, []);
  const [mes, setMes] = useState<string | null>(mesAtualYM);
  const [ordenacao, setOrdenacao] = useState<Ordenacao | null>({ campo: 'data', direcao: 'desc' });
  const [filtrosAv, setFiltrosAv] = usePersistente<FiltroValor>('loja-filtros', {});
  const { data: clientes = [] } = useClientes();
  function deslocarMes(delta: number) {
    setMes(atual => {
      const [y, m] = (atual ?? mesAtualYM).split('-').map(Number);
      const d = new Date(y, m - 1 + delta, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    });
  }
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const [contatoAberto, setContatoAberto] = useState(false);
  const [modoContato, setModoContato] = useState<'pedido' | 'envio'>('pedido');
  const [codigoRast, setCodigoRast] = useState('');
  const { confirmar, ConfirmModal } = useConfirm();

  const aberto = pedidos.find(p => p.id === abertoId) ?? null;
  useEffect(() => { setCodigoRast(aberto?.codigo_rastreio ?? ''); }, [aberto?.id, aberto?.codigo_rastreio]);
  const { data: itens = [] } = usePedidoItens(abertoId);

  // Link do painel / do sino: ?abrir=<id>
  useEffect(() => {
    const alvo = searchParams.get('abrir');
    if (!alvo || pedidos.length === 0) return;
    setSearchParams({}, { replace: true });
    const p = pedidos.find(x => x.id === alvo);
    if (p) { setMes(diaLocal(p.created_at).slice(0, 7)); abrir(p); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, pedidos]);

  function abrir(p: Pedido) {
    setAbertoId(p.id);
    // Primeira abertura apaga o ponto vermelho (painel e sino)
    if (!p.loja_visto_em) {
      supabase.from('orcamentos').update({ loja_visto_em: new Date().toISOString() }).eq('id', p.id).then(() => {
        qc.invalidateQueries({ queryKey: ['loja-virtual'] });
        qc.invalidateQueries({ queryKey: ['pedidos-site'] });
        qc.invalidateQueries({ queryKey: ['notificacoes'] });
      });
    }
  }

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['loja-virtual'] });
    qc.invalidateQueries({ queryKey: ['pedidos-site'] });
    qc.invalidateQueries({ queryKey: ['orcamentos'] });
    qc.invalidateQueries({ queryKey: ['vendas'] });
    qc.invalidateQueries({ queryKey: ['notificacoes'] });
  };

  // Consulta os Correios (via função do servidor) e atualiza o status "Enviado → Concluído" sozinho
  const sincronizarRastreio = async () => {
    try {
      const { data } = await supabase.functions.invoke('loja-rastreio-sync');
      if ((data as any)?.atualizados > 0) refresh();
    } catch { /* sem internet/Correios fora: tenta de novo depois */ }
  };
  useEffect(() => {
    sincronizarRastreio();
    const t = setInterval(sincronizarRastreio, 30 * 60 * 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const salvarRastreio = useMutation({
    mutationFn: async ({ id, codigo }: { id: string; codigo: string }) => {
      const { error } = await supabase.from('orcamentos').update({ codigo_rastreio: codigo || null }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => { refresh(); toast.success('Código de rastreio salvo.'); sincronizarRastreio(); },
    onError: (e: any) => toast.error(e.message ?? 'Não foi possível salvar o código.'),
  });
  const codigoLimpo = codigoRast.replace(/\s/g, '').toUpperCase();
  const codigoValido = /^[A-Z]{2}\d{9}[A-Z]{2}$/.test(codigoLimpo);

  const aprovar = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.rpc('loja_aprovar_pedido', { p_orcamento_id: id });
      if (error) throw error;
      return data as string;
    },
    onSuccess: () => { refresh(); toast.success('Pedido aprovado: virou venda e já está na produção.'); },
    onError: (e: any) => toast.error(e.message ?? 'Não foi possível aprovar.'),
  });

  const recusar = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('orcamentos').update({ status: 'recusado' }).eq('id', id).is('venda_id', null);
      if (error) throw error;
    },
    onSuccess: () => { refresh(); toast.success('Pedido recusado.'); },
    onError: (e: any) => toast.error(e.message ?? 'Não foi possível recusar.'),
  });

  const reabrir = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('orcamentos').update({ status: 'enviado' }).eq('id', id).eq('status', 'recusado');
      if (error) throw error;
    },
    onSuccess: () => { refresh(); toast.success('Pedido reaberto.'); },
    onError: (e: any) => toast.error(e.message ?? 'Não foi possível reabrir.'),
  });

  const comSituacao = useMemo(() => pedidos.map(p => ({ p, s: situacaoDe(p) })), [pedidos]);
  const buscando = busca.trim() !== '';
  const clientePorId = useMemo(() => new Map(clientes.map(c => [c.id, c])), [clientes]);

  const linhaRec = (obs: string | null) => (obs ?? '').split('\n').find(l => l.startsWith('Recebimento: '))?.slice(13) ?? '';
  const tipoRecebimento = (obs: string | null) => { const r = linhaRec(obs); return !r ? '__nd__' : /retirad/i.test(r) ? 'Retirada' : 'Entrega'; };
  const formasDe = (p: Pedido) => { const f = [...new Set(p.pagamentos.map(x => x.forma).filter(Boolean))] as string[]; return f.length ? f : ['__nd__']; };

  const camposFiltro = useMemo<CampoFiltro[]>(() => {
    const uniq = (arr: (string | null | undefined)[]) => Array.from(new Set(arr.map(x => (x ?? '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const op = (arr: string[]) => arr.map(x => ({ value: x, label: x }));
    const cli = (p: Pedido) => clientePorId.get(p.cliente_id ?? '');
    return [
      { tipo: 'periodo', chave: 'periodo', label: 'Data', datas: [{ value: 'created_at', label: 'Data do pedido' }, { value: 'pago_em', label: 'Data do pagamento' }] },
      { tipo: 'busca', chave: 'busca', label: 'Busca (cliente, nº do pedido, observações)', placeholder: 'Cliente, nº do pedido, palavra-chave...' },
      { tipo: 'busca', chave: 'produto', label: 'Pedidos com o produto', placeholder: 'Nome do produto pedido' },
      { tipo: 'faixa', chave: 'valor', label: 'Valor do pedido' },
      { tipo: 'multi', chave: 'situacao', label: 'Situação', opcoes: (Object.keys(ROTULO) as Situacao[]).map(s => ({ value: s, label: ROTULO[s].texto })) },
      { tipo: 'multi', chave: 'forma', label: 'Forma de pagamento', opcoes: [{ value: '__nd__', label: '— Sem pagamento registrado —' }, ...op(uniq(pedidos.flatMap(p => p.pagamentos.map(x => x.forma))))] },
      { tipo: 'multi', chave: 'recebimento', label: 'Recebimento', opcoes: [{ value: 'Entrega', label: 'Entrega (Correios/envio)' }, { value: 'Retirada', label: 'Retirada na gráfica' }] },
      { tipo: 'multi', chave: 'estado', label: 'Estado (do cliente)', opcoes: op(uniq(pedidos.map(p => cli(p)?.estado))) },
      { tipo: 'multi', chave: 'cidade', label: 'Cidade (do cliente)', opcoes: op(uniq(pedidos.map(p => cli(p)?.cidade))) },
      { tipo: 'simnao', chave: 'pagoOnline', label: 'Pago online (InfinitePay)' },
      { tipo: 'simnao', chave: 'rastreio', label: 'Com código de rastreio' },
      { tipo: 'simnao', chave: 'cancelCliente', label: 'Cancelado pelo cliente' },
      { tipo: 'simnao', chave: 'naoVisto', label: 'Ainda não aberto (novo)' },
      { tipo: 'simnao', chave: 'cadastrado', label: 'Cliente cadastrado' },
      { tipo: 'simnao', chave: 'desconto', label: 'Com desconto (promoção)' },
    ];
  }, [pedidos, clientePorId]);

  // Tudo que a tela mostra passa por aqui: mês (ou período dos filtros) + busca + filtro avançado. As abas só dividem o resultado.
  const baseFiltrada = useMemo(() => {
    const f = filtrosAv;
    const usaPeriodo = periodoAtivo(f.periodo);
    const campoData = dataUsada(f.periodo, 'created_at');
    const buscaModal = String(f.busca ?? '').trim();
    const prod = String(f.produto ?? '').trim().toLowerCase();
    const lista = comSituacao
      .filter(({ p }) => buscando || usaPeriodo || !mes || diaLocal(p.created_at).startsWith(mes))
      .filter(({ p }) => correspondeABuscaEmCampos([p.cliente_nome, p.numero, p.observacoes], busca))
      .filter(({ p }) => passaPeriodo(f.periodo, campoData === 'pago_em' ? p.pagamento?.pago_em : diaLocal(p.created_at)))
      .filter(({ p }) => !buscaModal || correspondeABuscaEmCampos([p.cliente_nome, p.numero, p.observacoes], buscaModal))
      .filter(({ p }) => !prod || p.itensTexto.toLowerCase().includes(prod))
      .filter(({ p }) => passaFaixa(f.valor, p.total))
      .filter(({ s }) => passaMulti(f.situacao, s))
      .filter(({ p }) => passaMulti(f.forma, formasDe(p)))
      .filter(({ p }) => passaMulti(f.recebimento, tipoRecebimento(p.observacoes)))
      .filter(({ p }) => passaMulti(f.estado, clientePorId.get(p.cliente_id ?? '')?.estado ?? ''))
      .filter(({ p }) => passaMulti(f.cidade, clientePorId.get(p.cliente_id ?? '')?.cidade ?? ''))
      .filter(({ p }) => passaSimNao(f.pagoOnline, p.pagamento?.status === 'pago'))
      .filter(({ p }) => passaSimNao(f.rastreio, !!p.codigo_rastreio))
      .filter(({ p, s }) => passaSimNao(f.cancelCliente, s === 'recusado' && foiCanceladoPeloCliente(p.observacoes)))
      .filter(({ p, s }) => passaSimNao(f.naoVisto, !p.loja_visto_em && s !== 'recusado' && s !== 'concluido' && s !== 'enviado'))
      .filter(({ p }) => passaSimNao(f.cadastrado, !!p.cliente_id))
      .filter(({ p }) => passaSimNao(f.desconto, Number(p.desconto ?? 0) > 0));
    return aplicarOrdenacao(lista, ordenacao, {
      data: x => x.p.created_at,
      valor: x => Number(x.p.total ?? 0),
      cliente: x => x.p.cliente_nome,
      numero: x => Number(x.p.numero ?? 0),
    });
  }, [comSituacao, mes, busca, buscando, filtrosAv, ordenacao, clientePorId]);

  const contagem = (a: Aba) => baseFiltrada.filter(x => ABAS.find(b => b.id === a)!.passa(x.s)).length;
  const filtrados = useMemo(() => {
    const passa = ABAS.find(b => b.id === aba)!.passa;
    return baseFiltrada.filter(x => passa(x.s));
  }, [baseFiltrada, aba]);

  const soma = (l: typeof comSituacao) => l.reduce((t, x) => t + Number(x.p.total ?? 0), 0);
  const emAberto = baseFiltrada.filter(x => ABAS[0].passa(x.s));
  const concluidos = baseFiltrada.filter(x => x.s === 'concluido');
  // Balão: pedidos que ninguém abriu ainda, inclusive os pagos que já viraram venda sozinhos (só não conta recusado/concluído)
  const novos = comSituacao.filter(x => !x.p.loja_visto_em && x.s !== 'recusado' && x.s !== 'concluido' && x.s !== 'enviado').length;
  const valor = (v: number) => moeda(v);

  const linhaRecebimento = (obs: string | null, prefixo: string) =>
    (obs ?? '').split('\n').find(l => l.startsWith(prefixo))?.slice(prefixo.length) ?? '';

  return (
    <div className="p-3 md:p-6 space-y-3 md:space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-white flex items-center gap-2 flex-wrap">
            <Globe className="w-6 h-6 text-blue-400" /> Loja virtual
            {novos > 0 && (
              <span className="bg-red-500 text-white text-[11px] font-black px-2 h-5 rounded-full flex items-center gap-1 animate-pulse">
                {novos}<span aria-hidden> </span>{novos === 1 ? 'novo' : 'novos'}
              </span>
            )}
          </h1>
          <p className="text-xs text-gray-500">Pedidos feitos no site{mes ? ' neste mês' : ''}. Confira a arte e o pagamento e aprove para virar venda.</p>
        </div>
        <div className="flex gap-2 flex-wrap max-md:w-full">
          {([
            ['Em aberto', emAberto.length, soma(emAberto), Clock, 'text-amber-400'],
            ['Concluídos', concluidos.length, soma(concluidos), ShoppingCart, 'text-green-400'],
          ] as const).map(([rot, qtd, tot, Icone, cor]) => (
            <div key={rot} className="bg-[#1f2937] border border-gray-700 rounded-lg px-3 md:px-3.5 py-2 md:min-w-[210px] max-md:flex-1 max-md:min-w-0">
              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider flex items-center gap-1.5 mb-1">
                <Icone className={`w-3.5 h-3.5 ${cor}`} /> {rot}
              </p>
              <div className="grid grid-cols-[auto_1fr] gap-x-3 md:gap-x-4 items-baseline">
                <span className="text-[10px] text-gray-500">Pedidos</span>
                <span className={`text-sm font-black text-right tabular-nums ${cor}`}>{qtd}</span>
                <span className="text-[10px] text-gray-500">Valor</span>
                <span className={`text-sm font-black text-right tabular-nums whitespace-nowrap ${cor}`}>{valor(tot)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex gap-1 border-b border-gray-700 overflow-x-auto">
        {([['pedidos', 'Pedidos'], ['relatorios', 'Relatórios']] as const).map(([id, rot]) => (
          <button key={id} onClick={() => setVisao(id)}
            className={`px-4 py-2 max-md:min-h-10 text-sm font-bold border-b-2 -mb-px transition-all whitespace-nowrap ${visao === id ? 'border-blue-500 text-white' : 'border-transparent text-gray-500 hover:text-gray-300'}`}>
            {rot}
          </button>
        ))}
      </div>

      {visao === 'relatorios' && <RelatorioLoja pedidos={comSituacao.map(({ p, s }) => ({ ...p, situacao: s, situacaoTexto: textoSituacao(s, p), recebimento: linhaRecebimento(p.observacoes, 'Recebimento: ') }))} />}

      {visao === 'pedidos' && (<>
      <div className="flex gap-2 flex-wrap items-center">
        {/* Mês: abre no mês atual; "Ver todos os meses" mostra tudo; pesquisar procura em todos os meses */}
        <div className="flex items-center gap-1 bg-[#1f2937] border border-gray-700 rounded-xl px-1.5 py-1.5 flex-shrink-0">
          <button onClick={() => deslocarMes(-1)} title="Mês anterior" className="p-2 md:p-1 rounded-md text-gray-400 hover:text-white hover:bg-gray-700 transition-colors">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <MonthInput value={mes} onChange={v => setMes(v || null)}
            className="bg-[#111827] border border-gray-700 rounded-lg px-3 py-1.5 text-white text-base md:text-xs font-bold capitalize min-w-[132px]" />
          <button onClick={() => deslocarMes(1)} title="Próximo mês" className="p-2 md:p-1 rounded-md text-gray-400 hover:text-white hover:bg-gray-700 transition-colors">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
        {mes ? (
          <button onClick={() => setMes(null)} className="text-[11px] font-bold text-blue-400 hover:text-blue-300 underline flex-shrink-0">Ver todos os meses</button>
        ) : (
          <button onClick={() => setMes(mesAtualYM)} className="text-[11px] font-bold text-blue-400 hover:text-blue-300 underline flex-shrink-0">Voltar pro mês atual</button>
        )}
        <div className="flex gap-1 bg-[#1f2937] border border-gray-700 rounded-xl p-1 flex-wrap max-md:w-full">
          {ABAS.map(a => (
            <button key={a.id} onClick={() => setAba(a.id)}
              className={`px-3 py-1.5 max-md:min-h-9 max-md:flex-1 rounded-lg text-xs font-bold transition-all ${aba === a.id ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white'}`}>
              <span className="inline-flex items-center gap-2">
                {a.rotulo}
                <span className={`min-w-[1.25rem] px-1.5 rounded-full text-[10px] leading-4 text-center tabular-nums ${aba === a.id ? 'bg-white/20' : 'bg-gray-700/70 text-gray-300'}`}>{contagem(a.id)}</span>
              </span>
            </button>
          ))}
        </div>
        <div className="relative flex-1 min-w-40 md:min-w-48">
          <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar cliente, nº do pedido..."
            className="!pl-10 w-full bg-[#1f2937] border border-gray-700 rounded-xl pr-4 py-2 text-white text-base md:text-sm placeholder-gray-600 focus:outline-none focus:border-blue-500" />
        </div>
        <OrdenarMenu
          valor={ordenacao}
          onChange={setOrdenacao}
          campos={[
            { key: 'data',    label: 'Data',    labelAsc: 'Mais antigo primeiro', labelDesc: 'Mais recente primeiro' },
            { key: 'valor',   label: 'Valor',   labelAsc: 'Menor primeiro',       labelDesc: 'Maior primeiro' },
            { key: 'cliente', label: 'Cliente', labelAsc: 'A → Z',                labelDesc: 'Z → A' },
            { key: 'numero',  label: 'Nº do pedido' },
          ]}
        />
        <FiltroModal campos={camposFiltro} valor={filtrosAv} onChange={setFiltrosAv} titulo="Filtro avançado — Loja virtual" />
      </div>
      {buscando && <p className="text-[11px] text-gray-500">Pesquisando em todos os meses: {filtrados.length} pedido(s) encontrado(s) nesta aba.</p>}

      <div className="bg-[#1f2937] border border-gray-700 rounded-xl overflow-x-auto md:overflow-hidden">
        <table className="w-full text-sm">
          <thead className="text-[10px] uppercase tracking-wider text-gray-500 border-b border-gray-700">
            <tr>
              <th className="text-left px-2 md:px-4 py-2.5">Pedido</th>
              <th className="text-left px-2 md:px-4 py-2.5">Cliente</th>
              <th className="text-left px-2 md:px-4 py-2.5 hidden md:table-cell">Data</th>
              <th className="text-left px-2 md:px-4 py-2.5 hidden lg:table-cell">Recebimento</th>
              <th className="text-left px-2 md:px-4 py-2.5 hidden md:table-cell">Pagamento</th>
              <th className="text-right px-2 md:px-4 py-2.5">Total</th>
              <th className="text-left px-2 md:px-4 py-2.5">Situação</th>
            </tr>
          </thead>
          <tbody>
            {isLoading && <tr><td colSpan={7} className="px-2 md:px-4 py-8 text-center text-gray-500 animate-pulse">Carregando...</td></tr>}
            {!isLoading && filtrados.length === 0 && (
              <tr><td colSpan={7} className="px-2 md:px-4 py-10 text-center text-gray-500">Nenhum pedido aqui.</td></tr>
            )}
            {filtrados.map(({ p, s }) => (
              <tr key={p.id} onClick={() => abrir(p)} className="border-b border-gray-800 last:border-0 hover:bg-gray-700/30 cursor-pointer transition-colors">
                <td className="px-2 md:px-4 py-3 font-bold text-white whitespace-nowrap">
                  <span className="inline-flex items-center gap-2">
                    {!p.loja_visto_em && s !== 'concluido' && s !== 'enviado' && s !== 'recusado' && <span title="Pedido novo" className="w-2.5 h-2.5 rounded-full bg-red-500 shadow-lg shadow-red-500/50 animate-pulse" />}
                    #{p.numero ?? '—'}
                  </span>
                </td>
                <td className="px-2 md:px-4 py-3 text-gray-300 max-w-[120px] sm:max-w-[220px] truncate">{p.cliente_nome}</td>
                <td className="px-2 md:px-4 py-3 text-gray-400 hidden md:table-cell whitespace-nowrap">{dataBR(p.created_at)}</td>
                <td className="px-2 md:px-4 py-3 text-gray-400 hidden lg:table-cell max-w-[260px] truncate">{linhaRecebimento(p.observacoes, 'Recebimento: ') || '—'}</td>
                <td className="px-2 md:px-4 py-3 hidden md:table-cell whitespace-nowrap text-xs">
                  {resumoPagamento(p.pagamentos)
                    ? <span className="text-green-400 font-semibold">{resumoPagamento(p.pagamentos)}</span>
                    : <span className="text-gray-500">{s === 'aguardando' ? 'Aguardando' : 'A combinar'}</span>}
                </td>
                <td className="px-2 md:px-4 py-3 text-right font-bold text-white whitespace-nowrap">{valor(Number(p.total ?? 0))}</td>
                <td className="px-4 py-3">
                  <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border whitespace-nowrap ${ROTULO[s].cor}`}>{textoSituacao(s, p)}</span>
                  {(s === 'venda' || s === 'enviado' || s === 'concluido') && p.venda && (
                    <span className="block md:inline md:ml-2 text-[10px] text-gray-500">Venda #{p.venda.numero ?? '—'} · {STATUS_VENDA[p.venda.status as keyof typeof STATUS_VENDA]?.label ?? p.venda.status}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </>)}

      <Modal
        open={!!aberto}
        onClose={() => setAbertoId(null)}
        maxWidth="720px"
        title={aberto ? <span className="flex items-center gap-2 flex-wrap">Pedido #{aberto.numero ?? '—'} <span className="text-gray-500 font-normal text-sm">{dataBR(aberto.created_at)}</span></span> : ''}
        actions={aberto && (() => {
          const s = situacaoDe(aberto);
          return (
            <>
              <button onClick={() => { setModoContato('pedido'); setContatoAberto(true); }} className="px-3 py-2 rounded-lg text-sm font-bold text-green-300 hover:text-green-200 hover:bg-green-600/10 border border-green-500/30 flex items-center gap-1.5">
                <MessageCircle className="w-4 h-4" /> Falar com o cliente
              </button>
              {(s === 'venda' || s === 'enviado' || s === 'concluido') && aberto.venda_id && (
                <button onClick={() => navigate(`/vendas/nova/${aberto.venda_id}`)} className="px-4 py-2 rounded-lg text-sm font-bold bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-1.5">
                  <ExternalLink className="w-4 h-4" /> Abrir a venda #{aberto.venda?.numero ?? ''}
                </button>
              )}
              {s === 'recusado' && (
                <button onClick={() => reabrir.mutate(aberto.id)} disabled={reabrir.isPending} className="px-4 py-2 rounded-lg text-sm font-bold bg-gray-700 hover:bg-gray-600 text-white">Reabrir pedido</button>
              )}
              {(s === 'novo' || s === 'aguardando' || s === 'pago') && (
                <>
                  <button onClick={() => navigate(`/orcamentos?abrir=${aberto.id}`)} className="px-3 py-2 rounded-lg text-sm font-bold text-gray-300 hover:text-white hover:bg-gray-700">Editar como orçamento</button>
                  <button
                    onClick={async () => {
                      if (await confirmar(`Recusar o pedido #${aberto.numero}? Ele sai da lista de em aberto (dá para reabrir depois).`, 'Recusar pedido')) {
                        recusar.mutate(aberto.id);
                        setAbertoId(null);
                      }
                    }}
                    disabled={recusar.isPending}
                    className="px-4 py-2 rounded-lg text-sm font-bold bg-red-600/20 hover:bg-red-600/30 text-red-300 border border-red-500/30 flex items-center gap-1.5">
                    <XCircle className="w-4 h-4" /> Recusar
                  </button>
                  <button
                    onClick={async () => {
                      const aviso = s === 'aguardando'
                        ? 'O pagamento online ainda NÃO foi confirmado. Aprovar mesmo assim e criar a venda?'
                        : `Aprovar o pedido #${aberto.numero} e criar a venda? A ordem de produção entra na fila.`;
                      if (await confirmar(aviso, 'Aprovar e virar venda')) aprovar.mutate(aberto.id);
                    }}
                    disabled={aprovar.isPending}
                    className="px-4 py-2 rounded-lg text-sm font-bold bg-green-600 hover:bg-green-500 text-white flex items-center gap-1.5 disabled:opacity-60">
                    <CheckCircle2 className="w-4 h-4" /> {aprovar.isPending ? 'Aprovando...' : 'Aprovar e virar venda'}
                  </button>
                </>
              )}
            </>
          );
        })()}
      >
        {aberto && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 flex-wrap">
              <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide border ${ROTULO[situacaoDe(aberto)].cor}`}>{textoSituacao(situacaoDe(aberto), aberto)}</span>
              {aberto.pagamentos.length > 0 && aberto.pagamento?.status !== 'pago' && (
                <span className="text-xs text-green-400 flex items-center gap-1">
                  <CreditCard className="w-3.5 h-3.5" /> Pago: {resumoPagamento(aberto.pagamentos)} (lançado na venda)
                </span>
              )}
              {aberto.pagamento?.status === 'pago' && (
                <span className="text-xs text-green-400 flex items-center gap-1">
                  <CreditCard className="w-3.5 h-3.5" /> Pago online — {METODOS[aberto.pagamento.metodo ?? ''] ?? 'InfinitePay'}
                  {aberto.pagamento.parcelas && aberto.pagamento.parcelas > 1 ? ` em ${aberto.pagamento.parcelas}x` : ''}
                  {aberto.pagamento.comprovante_url && (
                    <a href={aberto.pagamento.comprovante_url} target="_blank" rel="noreferrer" className="ml-1 underline text-blue-400">comprovante</a>
                  )}
                </span>
              )}
            </div>

            <div>
              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Cliente</p>
              <p className="text-white font-bold">{aberto.cliente_nome}</p>
              <pre className="mt-1 whitespace-pre-wrap font-sans text-xs text-gray-400 leading-relaxed">{aberto.observacoes ?? ''}</pre>
            </div>

            {situacaoDe(aberto) !== 'recusado' && (
              <div>
                <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Rastreio (Correios)</p>
                <div className="flex items-center gap-2 flex-wrap">
                  <input value={codigoRast} onChange={e => setCodigoRast(e.target.value.toUpperCase())} maxLength={13} placeholder="AA123456789BR" aria-label="Código de rastreio"
                    className="!w-44 !py-1.5 !text-base md:!text-sm bg-[#111827] border border-gray-700 rounded-lg text-white font-mono" />
                  <button
                    onClick={() => salvarRastreio.mutate({ id: aberto.id, codigo: codigoLimpo })}
                    disabled={salvarRastreio.isPending || codigoLimpo === (aberto.codigo_rastreio ?? '') || (codigoLimpo !== '' && !codigoValido)}
                    className="px-3 py-1.5 max-md:min-h-10 rounded-lg text-sm font-bold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50">Salvar código</button>
                  <button
                    onClick={() => { setModoContato('envio'); setContatoAberto(true); }}
                    disabled={!aberto.codigo_rastreio || codigoLimpo !== aberto.codigo_rastreio}
                    className="px-3 py-1.5 max-md:min-h-10 rounded-lg text-sm font-bold text-green-300 border border-green-500/30 hover:bg-green-600/10 disabled:opacity-40 flex items-center gap-1.5">
                    <Truck className="w-4 h-4" /> Avisar envio no WhatsApp
                  </button>
                </div>
                {aberto.rastreio?.ultimo && (
                  <p className="text-[11px] text-sky-300 mt-1">Correios: {aberto.rastreio.ultimo}{aberto.rastreio.entregue ? ' ✔' : ''}</p>
                )}
                <p className="text-[11px] text-gray-500 mt-1">
                  {codigoLimpo !== '' && !codigoValido ? 'O código tem 13 caracteres: 2 letras, 9 números e 2 letras (ex.: AA123456789BR).' : 'Quando salvar, o cliente já vê a linha do tempo no site. Use o botão do WhatsApp para avisar que foi enviado.'}
                </p>
              </div>
            )}

            <div>
              <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">Itens</p>
              <div className="border border-gray-700 rounded-lg overflow-hidden">
                {itens.map(i => (
                  <div key={i.id} className="px-3 py-2 border-b border-gray-800 last:border-0">
                    <div className="flex justify-between gap-3 text-sm">
                      <span className="text-gray-200 min-w-0 break-words">{Number(i.quantidade)} × {i.descricao}</span>
                      <span className="font-bold text-white whitespace-nowrap">{valor(Number(i.total))}</span>
                    </div>
                    {i.observacao_item && <p className="text-[11px] text-amber-300/80 mt-0.5">{i.observacao_item}</p>}
                  </div>
                ))}
                {itens.length === 0 && <p className="px-3 py-3 text-xs text-gray-500">Carregando itens...</p>}
              </div>
              <div className="flex justify-between mt-2 text-sm">
                <span className="text-gray-400">Total do pedido{Number(aberto.desconto ?? 0) > 0 ? ' (com desconto da promoção)' : ''}</span>
                <span className="font-black text-white">{valor(Number(aberto.total ?? 0))}</span>
              </div>
            </div>
          </div>
        )}
      </Modal>
      <ContatoClienteModal
        aberto={contatoAberto && !!aberto}
        onClose={() => setContatoAberto(false)}
        modo={modoContato}
        itens={itens}
        pedido={aberto ? {
          numero: aberto.numero, cliente_nome: aberto.cliente_nome, total: aberto.total, observacoes: aberto.observacoes,
          cliente_id: (aberto as any).cliente_id ?? null, codigoRastreio: aberto.codigo_rastreio,
          situacaoTexto: textoSituacao(situacaoDe(aberto), aberto), pagamentoTexto: resumoPagamento(aberto.pagamentos),
          vendaNumero: aberto.venda?.numero ?? null, vendaStatus: aberto.venda?.status ?? null,
        } : null}
      />
      <ConfirmModal />
    </div>
  );
}
