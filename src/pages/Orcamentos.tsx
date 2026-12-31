import { usePersistente } from '../hooks/usePersistente';
import { telefonesParaEnvio, type TelefoneEnvio } from '../lib/telefonesEnvio';
import { BarraInferior } from '../components/BarraInferior';
import { useState, useMemo, useEffect, useRef } from 'react';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';
import { FileText, Zap, Banknote, Scissors, Plus, Edit2, Check, ArrowLeft, X, CornerDownRight, Ruler, Printer, Copy, MessageCircle, Eye, EyeOff, CheckSquare, Square, Layers, PackageSearch } from 'lucide-react';
import { AutoTextarea } from '../components/ui/AutoTextarea';
import { Modal } from '../components/ui/Modal';
import { useConfiguracoes } from '../hooks/useConfiguracoes';
import { MENSAGEM_WHATSAPP_ORC_DEFAULT, preencherTemplateMensagem } from '../types/configuracoes';
import { DocumentoImpressaoData } from '../components/impressao/DocumentoImpressao';
import { imprimirDocumento } from '../components/impressao/imprimirDocumento';
import { baixarPdfOrcamento, baixarPdfCustos } from '../components/impressao/baixarPdf';
import { DEFAULT_LAYOUT_ORCAMENTO } from '../types/layoutImpressao';
import { marcarAlteracoesPendentes, limparAlteracoesPendentes, unsavedChangesGuard } from '../lib/unsavedChangesGuard';
import { OrdenarMenu, aplicarOrdenacao, Ordenacao } from '../components/ui/OrdenarMenu';
import { FiltroModal, CampoFiltro, FiltroValor, passaPeriodo, passaMulti, passaFaixa, passaSimNao, dataUsada } from '../components/ui/FiltroModal';
import { useOrcamentosFiltroItens } from '../hooks/useVendasFiltroDados';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { registrarRascunho, lerRascunho, limparRascunho, guardarRascunho } from '../lib/rascunhosInatividade';
import { useQueryClient } from '@tanstack/react-query';
import { useOrcamentos, useOrcamentoItens } from '../hooks/useOrcamentos';
import { useAcabamentos } from '../hooks/useAcabamentos';
import { useMateriasPrimas } from '../hooks/useEstoque';
import { useProdutos } from '../hooks/useProdutos';
import { useCategorias } from '../hooks/useCategorias';
import { Orcamento, OrcamentoItem, StatusOrcamento, STATUS_ORC, agregarCustoDetalhadoOrcamento } from '../types/orcamento';
import { formatarDescricaoImpressaoPlaca } from '../lib/placaCalc';
import { correspondeABuscaEmCampos } from '../lib/buscaFlexivel';
import { formatarEnderecoCliente } from '../types/cliente';
import { useClientes } from '../hooks/useClientes';
import { useRole } from '../hooks/useRole';
import { ItemOrcEditor } from '../components/orcamentos/ItemOrcEditor';
import { PlacaOrcEditor } from '../components/orcamentos/PlacaOrcEditor';
import { VendedorSelector } from '../components/vendas/VendedorSelector';
import { useAuth } from '../hooks/useAuth';
import { ClienteSelectorVenda } from '../components/vendas/ClienteSelectorVenda';
import { SolicitanteInput } from '../components/vendas/SolicitanteInput';
import { CalculadoraFolhas } from '../components/CalculadoraFolhas';
import { KpiCard } from '../components/ui/KpiCard';
import { MoneyInput } from '../components/ui/MoneyInput';
import { DetalheCustoItens } from '../components/custos/DetalheCustoItens';
import { QtdInput } from '../components/ui/QtdInput';
import { PctInput } from '../components/ui/PctInput';
import { DarkSelect } from '../components/ui/DarkSelect';
import { useConfirm } from '../components/ui/ConfirmModal';
import { useRolarAoAbrir } from '../hooks/useRolarAoAbrir';

type View = 'lista' | 'detalhe' | 'acabamentos' | 'folhas';
type Filtro = 'todos' | 'loja' | StatusOrcamento;

// Guarda os dados exatos do orçamento recém-salvo, pro popup de "o que fazer
// agora" (Salvar PDF / Imprimir / Enviar Orçamento / Ver Orçamento) continuar
// funcionando mesmo depois que a tela volta pra lista e o formulário é limpo.
interface SnapshotOrcamento {
  orcamento: Orcamento;
  itens: OrcamentoItem[];
  clienteTelefone: string | null;
  clienteEmail: string | null;
  clienteEndereco: string | null;
}

const fmtBRL  = (v: number | null | undefined) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtData = (d?: string | null) => d ? new Date(d).toLocaleDateString('pt-BR') : '—';
const IN = "w-full bg-[#111827] border border-gray-700 rounded-lg px-3 py-2.5 text-white text-base md:text-sm focus:outline-none focus:border-blue-500 transition-colors";

const TIPO_LABEL: Record<string, string> = {
  metro: 'm²', metro_manual: 'm² Manual', folha: 'Folha', livre: 'Livre',
};

const NOVO_ORC: Omit<Orcamento, 'id' | 'created_at' | 'updated_at'> = {
  cliente_nome: '', cliente_id: null, status: 'rascunho', desconto: 0, observacoes: '', total: 0, tipo: '',
};

// ── Desconto por item ──────────────────────────────────────────────────────
// `total` do item é sempre o valor LÍQUIDO (já com desconto); o bruto é total + desconto_valor.
const r2 = (n: number) => Math.round(n * 100) / 100;
const brutoItem = (it: Partial<OrcamentoItem>) => r2(Number(it.total ?? 0) + Number(it.desconto_valor ?? 0));
function aplicarDescontoItem<T extends OrcamentoItem>(it: T, descontoRs: number): T {
  const bruto = brutoItem(it);
  const desc = Math.min(Math.max(0, r2(descontoRs || 0)), Math.max(0, bruto));
  return { ...it, desconto_valor: desc, desconto: bruto > 0 ? Number(((desc / bruto) * 100).toFixed(2)) : 0, total: r2(bruto - desc) };
}

// Muda só a quantidade do item: o preço unitário (com acréscimo de arte, ajustes etc.) continua o
// mesmo e o total é refeito. O desconto mantém o mesmo percentual sobre o novo valor.
function aplicarQuantidadeItem<T extends OrcamentoItem>(it: T, qtd: number): T {
  const unit = Number(it.preco_unitario) > 0 ? Number(it.preco_unitario) : brutoItem(it) / (Number(it.quantidade) || 1);
  const bruto = r2(unit * qtd);
  const pct = Number(it.desconto ?? 0);
  const desc = Math.min(r2(bruto * (pct / 100)), bruto);
  return { ...it, quantidade: qtd, preco_unitario: unit, desconto_valor: desc, total: r2(bruto - desc) };
}

// Muda o preço unitário do item (edição direta na tabela): refaz o bruto e mantém o mesmo percentual de desconto.
function aplicarPrecoUnitarioItem<T extends OrcamentoItem>(it: T, unit: number): T {
  const bruto = r2(unit * (Number(it.quantidade) || 0));
  const pct = Number(it.desconto ?? 0);
  const desc = Math.min(r2(bruto * (pct / 100)), bruto);
  return { ...it, preco_unitario: unit, desconto_valor: desc, total: r2(bruto - desc) };
}

export function Orcamentos() {
  const { data: orcamentos = [], isLoading, criar, atualizar, atualizarStatus, converterEmVenda, deletar, isSaving, isConvertendo } = useOrcamentos();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: acabamentos = [], criar: criarAcab, atualizar: atualizarAcab, deletar: deletarAcab } = useAcabamentos();
  const { data: materiasPrimas = [] } = useMateriasPrimas();
  const { data: produtos = [] } = useProdutos();
  const { data: categorias = [] } = useCategorias();
  const { data: clientes = [] } = useClientes();
  const { podeVerCustos, pode } = useRole();
  // Custo fica oculto por padrão, mesmo pra admin/dono — só aparece se
  // clicar no botão de mostrar. Não salva em lugar nenhum (nem localStorage);
  // ao atualizar a página ou reabrir a tela, volta a ficar oculto.
  const [mostrarCusto, setMostrarCusto] = useState(false);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const { confirmar, ConfirmModal } = useConfirm();
  const [view, setView]               = useState<View>('lista');
  const [orcId, setOrcId]             = useState<string | null>(null);
  useRolarAoAbrir(`${view}:${orcId}`);

  // Link vindo da venda ("Veio do orçamento #N"): abre esse orçamento direto.
  useEffect(() => {
    const alvo = searchParams.get('abrir');
    if (!alvo || orcamentos.length === 0) return;
    const o = orcamentos.find(x => x.id === alvo);
    setSearchParams({}, { replace: true });
    if (o) abrirDetalhe(o);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, orcamentos]);
  const [form, setForm]               = useState<Partial<Orcamento>>({ ...NOVO_ORC });
  const [itens, setItens]             = useState<OrcamentoItem[]>([]);
  const [showEditor, setShowEditor]   = useState(false);
  const [editandoIdx, setEditandoIdx] = useState<number | null>(null);
  // Item novo ainda não escolheu o tipo (chooser "Item padrão" vs "Placa").
  // Editando um item existente, o tipo é decidido pelo próprio item.
  const [tipoItemNovo, setTipoItemNovo] = useState<'padrao' | 'placa' | null>(null);
  // Enter na quantidade do catálogo adiciona e reabre o editor já na busca (itens em sequência)
  const [editorSeq, setEditorSeq] = useState(0);
  const [editorContinuo, setEditorContinuo] = useState(false);
  const [filtro, setFiltro]           = useState<Filtro>('todos');
  const [busca, setBusca] = usePersistente('busca', '');
  const [posSalvar, setPosSalvar]     = useState<SnapshotOrcamento | null>(null);

  // Fecha sozinho o popup de "Orçamento salvo!" depois de 1 minuto parado na
  // tela, voltando pra lista — antes ficava aberto até alguém fechar na mão.
  useEffect(() => {
    if (!posSalvar) return;
    const timer = setTimeout(() => setPosSalvar(null), 60_000);
    return () => clearTimeout(timer);
  }, [posSalvar]);

  // Forms de acabamentos
  const [acabNome, setAcabNome]   = useState('');
  const [acabCusto, setAcabCusto] = useState(0);
  const [acabTipo, setAcabTipo]   = useState<'servico' | 'estoque'>('servico');
  const [acabMateriaId, setAcabMateriaId] = useState<string>('');
  const [acabEditId, setAcabEditId] = useState<string | null>(null);
  const [acabEditNome, setAcabEditNome]   = useState('');
  const [acabEditCusto, setAcabEditCusto] = useState(0);
  const [acabEditTipo, setAcabEditTipo]   = useState<'servico' | 'estoque'>('servico');
  const [acabEditMateriaId, setAcabEditMateriaId] = useState<string>('');
  const [salvandoAcab, setSalvandoAcab]   = useState(false);

  const isNovo = orcId === '__novo__';
  const { data: itensCarregados } = useOrcamentoItens(isNovo ? null : orcId);

  // Mesma lógica da tela de Venda: ignora mudanças de estado enquanto os
  // dados ainda estão carregando, pra não marcar "alterações pendentes"
  // por causa do próprio carregamento.
  const carregandoRef = useRef(true);
  useEffect(() => { carregandoRef.current = true; }, [orcId]);
  useEffect(() => {
    if (view !== 'detalhe') return;
    if (isNovo) { carregandoRef.current = false; return; }
    if (itensCarregados !== undefined) carregandoRef.current = false;
  }, [view, isNovo, itensCarregados, orcId]);
  useEffect(() => {
    return () => limparAlteracoesPendentes();
  }, []);
  function marcarSujoOrc() {
    if (!carregandoRef.current) {
      marcarAlteracoesPendentes('Você tem alterações não salvas nesse orçamento. Sair mesmo assim?');
    }
  }

  // Itens que vieram de um rascunho recuperado valem mais que os do banco (só na 1ª carga).
  const itensRecuperadosRef = useRef(false);
  useEffect(() => {
    if (itensCarregados && !isNovo) {
      if (itensRecuperadosRef.current) { itensRecuperadosRef.current = false; return; }
      setItens(itensCarregados);
    }
  }, [itensCarregados, isNovo]);

  // Sessão expirou por inatividade com o orçamento aberto e sem salvar → guarda pra recuperar.
  const instantaneoOrcRef = useRef<any>(null);
  instantaneoOrcRef.current = { view, orcId, form, itens };
  useEffect(() => registrarRascunho('orcamento', () => {
    const d = instantaneoOrcRef.current;
    if (d.view !== 'detalhe' || !unsavedChangesGuard.mensagem) return null;
    return { chave: d.orcId ?? '__novo__', rotulo: `${d.orcId === '__novo__' ? 'Novo orçamento' : 'Orçamento'}${d.form?.cliente_nome ? ' — ' + d.form.cliente_nome : ''}`, dados: { orcId: d.orcId, form: d.form, itens: d.itens } };
  }), []);

  // "Recuperar orçamento": reabre exatamente como estava quando o sistema fechou.
  const locationOrc = useLocation();
  useEffect(() => {
    const voltandoDoProduto = new URLSearchParams(locationOrc.search).get('voltando') === '1';
    if (!((locationOrc.state as any)?.recuperar || voltandoDoProduto) || !user?.id) return;
    const r = lerRascunho(user.id, 'orcamento');
    navigate(locationOrc.pathname, { replace: true, state: null });
    if (!r) return;
    limparRascunho(user.id, 'orcamento');
    const d = r.dados;
    itensRecuperadosRef.current = d.orcId !== '__novo__';
    setEditandoIdx(null); setEditorContinuo(false); setShowEditor(false); setTipoItemNovo(null);
    setOrcId(d.orcId);
    setForm(d.form);
    setItens(d.itens ?? []);
    setView('detalhe');
    carregandoRef.current = false;
    marcarAlteracoesPendentes('Você tem alterações não salvas nesse orçamento. Sair mesmo assim?');
    if (!voltandoDoProduto) toast.success('Orçamento recuperado.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationOrc.state, locationOrc.search, user?.id]);

  // Abre o cadastro do produto (como o lápis do item na venda); ao salvar/fechar volta pra este orçamento como estava.
  function abrirProdutoDoItem(it: OrcamentoItem) {
    if (!it.produto_id || !user?.id) return;
    guardarRascunho(user.id, 'orcamento', { chave: orcId ?? '__novo__', rotulo: `Orçamento${form.cliente_nome ? ' — ' + form.cliente_nome : ''}`, dados: { orcId, form, itens } });
    limparAlteracoesPendentes();
    navigate(`/produtos/catalogo?editar=${encodeURIComponent(it.produto_id)}&retorno=${encodeURIComponent('/orcamentos?voltando=1')}`);
  }

  const subtotal   = itens.reduce((s, i) => s + Number(i.total), 0);
  const descGlobal = Number(form.desconto ?? 0);
  // Desconto geral em R$ (campo local, igual ao da venda): acompanha % e subtotal quando mudam por fora.
  const [descGlobalRs, setDescGlobalRs] = useState(0);
  useEffect(() => { setDescGlobalRs(subtotal > 0 ? subtotal * (descGlobal / 100) : 0); }, [descGlobal, subtotal]);
  const totalFinal = subtotal * (1 - descGlobal / 100);

  // Custo total do orçamento, separado por categoria (material, estrutura,
  // acabamentos, instalação) — soma o custo de cada item (gravado em cada
  // linha pelo editor de item). Itens sem custo cadastrado (m² manual, ou
  // material/produto sem receita/BOM montada) simplesmente não somam nada.
  const resumoCusto = useMemo(() => agregarCustoDetalhadoOrcamento(itens), [itens]);
  const custoTotalOrcamento = resumoCusto.total;
  const [verCustoDetalhado, setVerCustoDetalhado] = useState(false);

  const { data: cfg } = useConfiguracoes();
  const layoutOrcamento = { ...DEFAULT_LAYOUT_ORCAMENTO, ...(cfg?.layout_impressao_orcamento ?? {}) };

  const clienteSelecionado = clientes.find(c => c.id === form.cliente_id);

  // Monta os dados de impressão e abre o popup de impressão/PDF. Sem `dados`,
  // usa o estado atual da tela (form/itens); com `dados`, usa o snapshot do
  // que acabou de ser salvo — assim funciona também a partir do popup pós-salvar.
  function imprimir(dados?: SnapshotOrcamento) {
    const orc = dados ? dados.orcamento : (form as Orcamento);
    const itensRef = dados ? dados.itens : itens;
    const clienteTelefone = dados ? dados.clienteTelefone : (clienteSelecionado?.telefone ?? null);
    const clienteEmail = dados ? dados.clienteEmail : (clienteSelecionado?.email ?? null);
    const clienteEndereco = dados ? dados.clienteEndereco : (formatarEnderecoCliente(clienteSelecionado) || null);
    const subtotalRef = itensRef.reduce((s, i) => s + Number(i.total), 0);

    const doc: DocumentoImpressaoData = {
      tipo: 'orcamento',
      numero: orc.numero ?? null,
      data: orc.created_at ?? null,
      dataEntrega: null,
      clienteNome: orc.cliente_nome ?? '',
      solicitante: (orc as any).solicitante ?? null,
      clienteTelefone,
      clienteEmail,
      clienteEndereco,
      itens: itensRef.map(i => ({
        descricao: formatarDescricaoImpressaoPlaca(i.descricao, i.detalhe_placa),
        quantidade: Number(i.quantidade),
        unidade: undefined,
        precoUnitario: brutoItem(i) / (Number(i.quantidade) || 1),
        desconto: Number(i.desconto ?? 0), descontoValor: (i as any).desconto_valor != null ? Number((i as any).desconto_valor) : null,
        total: Number(i.total),
      })),
      subtotal: subtotalRef,
      descontoGlobalPct: Number(orc.desconto ?? 0),
      total: Number(orc.total ?? totalFinal),
      observacoes: orc.observacoes,
    };
    comAvisoPdf(baixarPdfOrcamento(layoutOrcamento, cfg ?? {}, doc));
  }

  // Mostra "Gerando PDF..." enquanto o download é preparado.
  function comAvisoPdf(tarefa: Promise<void>) {
    const id = toast.loading('Gerando PDF...');
    tarefa
      .then(() => toast.success('PDF baixado!', { id }))
      .catch((e) => { console.error(e); toast.error('Não foi possível gerar o PDF.', { id }); });
  }

  // PDF interno com custos detalhados (material, estrutura, acabamentos,
  // instalação, total de custos e lucro). Só admin — nunca vai pro cliente.
  function imprimirComCustos(dados?: SnapshotOrcamento) {
    if (!podeVerCustos) return;
    const orc = dados ? dados.orcamento : (form as Orcamento);
    const itensRef = dados ? dados.itens : itens;
    comAvisoPdf(baixarPdfCustos(cfg ?? {}, {
      numero: orc.numero ?? null,
      data: orc.created_at ?? null,
      clienteNome: orc.cliente_nome ?? '',
      titulo: orc.tipo ?? null,
      itens: itensRef,
      descontoPct: Number(orc.desconto ?? 0),
      observacoes: orc.observacoes,
    }));
  }

  // Seleção múltipla na lista — pra imprimir vários de uma vez, excluir em
  // lote, ou só somar quanto um cliente pediu de orçamento no período.
  const [selecionados, setSelecionados] = useState<Set<string>>(new Set());
  const [imprimindoLote, setImprimindoLote] = useState(false);

  function toggleSelecionado(id: string) {
    setSelecionados(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }
  function toggleTodosVisiveis() {
    setSelecionados(prev => {
      const todosMarcados = filtrados.length > 0 && filtrados.every(o => prev.has(o.id));
      const next = new Set(prev);
      if (todosMarcados) filtrados.forEach(o => next.delete(o.id));
      else filtrados.forEach(o => next.add(o.id));
      return next;
    });
  }
  const totalSelecionado = orcamentos
    .filter(o => selecionados.has(o.id))
    .reduce((s, o) => s + Number(o.total ?? 0), 0);

  // Busca itens/cliente de cada orçamento selecionado e imprime um de cada
  // vez — um pequeno intervalo entre cada chamada evita que o navegador
  // bloqueie as janelas de impressão por abrirem todas juntas de uma vez.
  async function imprimirSelecionados() {
    if (selecionados.size === 0 || imprimindoLote) return;
    setImprimindoLote(true);
    const { supabase } = await import('../lib/supabase');
    try {
      for (const id of selecionados) {
        const orc = orcamentos.find(o => o.id === id);
        if (!orc) continue;
        const { data: its } = await supabase.from('orcamento_itens').select('*').eq('orcamento_id', id);
        const cliente = orc.cliente_id ? clientes.find(c => c.id === orc.cliente_id) : undefined;
        imprimir({
          orcamento: orc,
          itens: its ?? [],
          clienteTelefone: cliente?.telefone ?? null,
          clienteEmail: cliente?.email ?? null,
          clienteEndereco: formatarEnderecoCliente(cliente) || null,
        });
        await new Promise(r => setTimeout(r, 500));
      }
    } finally {
      setImprimindoLote(false);
    }
  }

  async function excluirSelecionados() {
    if (selecionados.size === 0) return;
    const ok = await confirmar(
      `Remover ${selecionados.size} orçamento(s) selecionado(s)? Essa ação não pode ser desfeita.`,
      'Excluir orçamentos selecionados'
    );
    if (!ok) return;
    selecionados.forEach(id => deletar(id));
    setSelecionados(new Set());
  }

  function setF(k: keyof typeof NOVO_ORC, v: any) { setForm(p => ({ ...p, [k]: v })); marcarSujoOrc(); }

  // Monta o texto resumido do orçamento pra mandar por WhatsApp — sem PDF,
  // sem página de impressão. Mostra material/produto, medidas, quantidade
  // e preço unitário de cada item. O desconto NÃO aparece: o total final já
  // vem com ele embutido, só não é rotulado como "desconto" na mensagem.
  function montarMensagemWhatsApp(dados?: SnapshotOrcamento): string {
    const orc = dados ? dados.orcamento : (form as Orcamento);
    const itensRef = dados ? dados.itens : itens;
    const totalRef = dados ? Number(orc.total) : totalFinal;
    // Área: mantém sem casas fixas (arredonda só ruído de ponto flutuante) —
    // com 2 casas fixas, uma peça pequena (ex: adesivo 5,5×5,5cm = 0,003025 m²)
    // virava "0,00 m²". Medidas lineares (largura/altura), por outro lado,
    // sempre em metros com 2 casas fixas (padrão "X,XX" já usado no resto do
    // sistema) — 1m = "1,00", 10m = "10,00", 5cm = "0,05".
    const fmtNum = (v: number) => String(Math.round(v * 1e6) / 1e6).replace('.', ',');
    const fmtMedida = (v: number) => v.toFixed(2).replace('.', ',');
    const linhasItens: string[] = [];

    itensRef.forEach((it, i) => {
      const qtd = Number(it.quantidade) || 1;
      const unit = Number(it.total) / qtd;

      linhasItens.push(`• ${it.descricao}`);
      if (it.largura_cm && it.altura_cm) {
        linhasItens.push(`  Medidas: ${fmtMedida(Number(it.largura_cm) / 100)} × ${fmtMedida(Number(it.altura_cm) / 100)} m`);
      } else if (it.area_m2) {
        linhasItens.push(`  Área: ${fmtNum(Number(it.area_m2))} m²`);
      }
      linhasItens.push(`  Quantidade: ${qtd} ${qtd === 1 ? 'unidade' : 'unidades'}`);
      linhasItens.push(`  Valor unitário: ${fmtBRL(unit)}`);
      linhasItens.push(`  Total: ${fmtBRL(it.total)}`);
      if (i < itensRef.length - 1) linhasItens.push('');
    });

    const template = cfg?.mensagem_whatsapp_orcamento?.trim() || MENSAGEM_WHATSAPP_ORC_DEFAULT;
    return preencherTemplateMensagem(template, {
      numero: orc.numero ? ` Nº ${orc.numero}` : '',
      tipo: orc.tipo?.trim() ? `*${orc.tipo.trim()}*` : '',
      cliente: orc.cliente_nome || '-',
      itens: linhasItens.join('\n'),
      total: fmtBRL(totalRef),
      observacoes: orc.observacoes?.trim() ? `Obs: ${orc.observacoes.trim()}` : '',
    });
  }

  // Rascunho que foi enviado (WhatsApp ou texto copiado) passa sozinho pra "Enviado".
  // Nunca rebaixa: aprovado/recusado/enviado ficam como estão.
  function marcarEnviadoSeRascunho(dados?: SnapshotOrcamento) {
    if (dados) {
      if (dados.orcamento.status !== 'rascunho' || !dados.orcamento.id) return;
      atualizarStatus({ id: dados.orcamento.id, status: 'enviado' });
      setPosSalvar(p => p ? { ...p, orcamento: { ...p.orcamento, status: 'enviado' } } : p);
      return;
    }
    if (form.status !== 'rascunho') return;
    setF('status', 'enviado' as any);
    if (orcId && !isNovo) atualizarStatus({ id: orcId, status: 'enviado' });
  }

  async function enviarWhatsAppTexto(dados?: SnapshotOrcamento) {
    try {
      await enviarWhatsAppTextoInterno(dados);
    } catch (e: any) {
      toast.error(`Não foi possível enviar o orçamento: ${e?.message ?? 'erro desconhecido'}`);
    }
  }

  // Quando há mais de um telefone (solicitante e empresa), pergunta para quem enviar.
  const [escolhaEnvio, setEscolhaEnvio] = useState<{ opcoes: TelefoneEnvio[]; dados?: SnapshotOrcamento } | null>(null);

  async function enviarWhatsAppTextoInterno(dados?: SnapshotOrcamento) {
    const orcRef: any = dados ? dados.orcamento : form;
    const opcoes = await telefonesParaEnvio(
      orcRef?.cliente_id ?? null,
      orcRef?.solicitante ?? null,
      dados ? dados.clienteTelefone : (clienteSelecionado?.telefone ?? null),
    );
    if (!opcoes.length) {
      toast.error('Nem o solicitante nem o cliente têm telefone cadastrado — adicione um telefone pra poder enviar direto pelo WhatsApp.');
      return;
    }
    if (opcoes.length > 1) { setEscolhaEnvio({ opcoes, dados }); return; }
    abrirWhatsApp(opcoes[0].telefone, dados);
  }

  function abrirWhatsApp(telefone: string, dados?: SnapshotOrcamento) {
    const foneDigits = (telefone ?? '').replace(/\D/g, '');
    // Garante o código do país (55). Números já digitados com 55 na frente
    // (12-13 dígitos) são respeitados; DDD + número (10-11 dígitos) ganham o 55.
    const comCodigoPais = foneDigits.length <= 11 ? `55${foneDigits}` : foneDigits;
    const texto = montarMensagemWhatsApp(dados);
    // Link DIRETO da API (api.whatsapp.com/send) em vez do curto wa.me: no computador, o wa.me
    // redireciona por uma etapa do WhatsApp que troca os emojis por "�". O texto continua
    // percent-encoded em UTF-8 (encodeURIComponent), então acentos, quebras de linha e emojis seguem intactos.
    const link = `https://api.whatsapp.com/send?phone=${comCodigoPais}&text=${encodeURIComponent(texto)}`;
    // Clique "de verdade" num link (em vez de window.open): o navegador não trata como pop-up bloqueável.
    const a = document.createElement('a');
    a.href = link; a.target = '_blank'; a.rel = 'noopener noreferrer';
    document.body.appendChild(a); a.click(); a.remove();
    // Plano B: se o WhatsApp não abrir sozinho, este link é um clique direto do usuário e sempre funciona.
    toast((t) => (
      <span>
        O WhatsApp não abriu?{' '}
        <a href={link} target="_blank" rel="noopener noreferrer" className="underline font-bold" onClick={() => toast.dismiss(t.id)}>Clique aqui</a>
      </span>
    ), { duration: 10000 });
    marcarEnviadoSeRascunho(dados);
  }

  // Copia o mesmo texto do WhatsApp pro clipboard, sem abrir conversa nenhuma —
  // pra quando o envio da mensagem vai ser feito manualmente (outro app, e-mail, etc).
  async function copiarTextoOrcamento(dados?: SnapshotOrcamento) {
    const texto = montarMensagemWhatsApp(dados);
    try {
      await navigator.clipboard.writeText(texto);
      toast.success('Texto do orçamento copiado!');
      marcarEnviadoSeRascunho(dados);
    } catch {
      toast.error('Não foi possível copiar o texto — copia manualmente pelo navegador.');
    }
  }

  const SEM_CLIENTE_LABEL = 'Cliente não identificado';
  const semCliente = !form.cliente_id && form.cliente_nome === SEM_CLIENTE_LABEL;
  function toggleSemCliente(marcado: boolean) {
    if (marcado) { setF('cliente_nome', SEM_CLIENTE_LABEL); setF('cliente_id', null); }
    else { setF('cliente_nome', ''); setF('cliente_id', null); }
  }

  async function abrirDetalhe(o: Orcamento | null, tipoInicial?: 'placa') {
    // Sempre começa sem item "em edição" — um índice sobrando de antes fazia o
    // próximo item adicionado SUBSTITUIR um já existente em vez de entrar na lista.
    setEditandoIdx(null);
    setEditorContinuo(false);
    if (o) {
      // Pedido da loja virtual: ao abrir pela primeira vez, apaga o ponto vermelho.
      if (o.origem === 'loja' && !o.loja_visto_em) {
        supabase.from('orcamentos').update({ loja_visto_em: new Date().toISOString() }).eq('id', o.id)
          .then(() => qc.invalidateQueries({ queryKey: ['orcamentos'] }));
      }
      setOrcId(o.id);
      setForm({ ...NOVO_ORC, ...o });
      setShowEditor(false);
    } else {
      // Novo orçamento: cai direto no editor de item, já pronto pra usar.
      // Com tipoInicial='placa' (atalho "Orçamento de Placa"), pula até o
      // chooser "Item padrão vs Placa" e abre a Placa direto.
      setOrcId('__novo__');
      setForm({ ...NOVO_ORC, vendedor: user?.name ?? '', vendedor_id: user?.id ?? null } as any);
      setItens([]);
      setTipoItemNovo(tipoInicial ?? null);
      setShowEditor(true);
    }
    setView('detalhe');
  }

  function fechar() { limparAlteracoesPendentes(); setEditandoIdx(null); setEditorContinuo(false); setView('lista'); setOrcId(null); setForm({ ...NOVO_ORC }); setItens([]); setShowEditor(false); setTipoItemNovo(null); }

  function handleAdicionarItem(item: OrcamentoItem, opcoes?: { continuar?: boolean }) {
    marcarSujoOrc();
    const editando = editandoIdx !== null && itens[editandoIdx] !== undefined;
    if (editando) {
      setItens(p => p.map((it, i) => i === editandoIdx ? aplicarDescontoItem({ ...item, desconto_valor: 0 }, Number(it.desconto_valor ?? 0)) : it));
      setEditandoIdx(null);
    } else {
      setEditandoIdx(null);
      setItens(p => [...p, item]);
    }
    if (opcoes?.continuar && !editando) {
      // próximo item: editor novo (catálogo, cursor na busca), abaixo dos itens já adicionados
      setEditorSeq(n => n + 1);
      setEditorContinuo(true);
      setTipoItemNovo('padrao');
      setShowEditor(true);
      return;
    }
    setEditorContinuo(false);
    setTipoItemNovo(null);
    setShowEditor(false);
  }

  // Leva um valor pro múltiplo de 5 mais próximo NA DIREÇÃO pedida — sempre se
  // move de fato (mesmo se já for múltiplo de 5, avança mais um degrau), então
  // o botão nunca fica "sem fazer nada" quando clicado de novo.
  function proximoMultiploCinco(valor: number, direcao: 'cima' | 'baixo'): number {
    if (direcao === 'cima') return Math.floor(valor / 5) * 5 + 5;
    return Math.max(0, Math.ceil(valor / 5) * 5 - 5);
  }

  function arredondarTotal(direcao: 'cima' | 'baixo') {
    if (itens.length === 0 || subtotal <= 0) return;

    const alvo = proximoMultiploCinco(totalFinal, direcao);
    if (alvo <= 0) return;

    const fator = alvo / subtotal;

    // Em vez de só ajustar um "desconto global" invisível, distribui o ajuste
    // no preço unitário (e total) de cada item — assim o recibo impresso bate
    // certinho: Qtd. × Preço Unit. = Total de cada linha, e a soma das linhas
    // é exatamente igual ao Total impresso, sem cálculo estranho. Funciona
    // tanto pra baixo (fator < 1) quanto pra cima (fator > 1).
    const novosItens = itens.map(it => {
      const novoUnit = Number((it.preco_unitario * fator).toFixed(2));
      return { ...it, preco_unitario: novoUnit, total: Number((novoUnit * it.quantidade).toFixed(2)) };
    });

    // Corrige a diferença de poucos centavos que pode sobrar do arredondamento
    // por item, jogando a sobra/falta no último item pra bater exatamente com o alvo.
    const somaAtual = novosItens.reduce((s, it) => s + it.total, 0);
    const diferenca = Number((alvo - somaAtual).toFixed(2));
    if (Math.abs(diferenca) >= 0.01) {
      const ultimo = novosItens[novosItens.length - 1];
      ultimo.total = Number((ultimo.total + diferenca).toFixed(2));
      ultimo.preco_unitario = Number((ultimo.total / (ultimo.quantidade || 1)).toFixed(4));
    }

    setItens(novosItens);
    marcarSujoOrc();
    setF('desconto', 0); // o ajuste já foi embutido no preço unitário — não precisa mais do desconto global
  }

  // Orçamento só salva com cliente cadastrado (vinculado) ou marcado como "Cliente sem cadastro".
  const clienteOk = !!form.cliente_id || semCliente;
  async function handleSalvar() {
    if (!clienteOk) {
      toast.error('Escolha um cliente cadastrado, cadastre um novo ou marque "Cliente sem cadastro".');
      return;
    }
    const payload = { ...form, total: totalFinal, desconto: descGlobal };
    const { id: _id, created_at: _c, updated_at: _u, ...clean } = { id: '', created_at: '', updated_at: '', ...payload };
    let salvo: any = null;
    if (isNovo) { salvo = await criar({ orc: clean as any, itens }); }
    else if (orcId) { salvo = await atualizar({ id: orcId, orc: clean as any, itens }); }

    const orcamentoSalvo: Orcamento = {
      ...(clean as any),
      id: salvo?.id ?? orcId ?? '',
      numero: salvo?.numero ?? (form as any).numero ?? null,
      created_at: salvo?.created_at ?? (form as any).created_at ?? null,
      updated_at: salvo?.updated_at ?? null,
    };

    setPosSalvar({
      orcamento: orcamentoSalvo,
      itens: [...itens],
      clienteTelefone: clienteSelecionado?.telefone ?? null,
      clienteEmail: clienteSelecionado?.email ?? null,
      clienteEndereco: formatarEnderecoCliente(clienteSelecionado) || null,
    });
    fechar();
  }

  // Converte em venda a partir da própria tela do orçamento (inclusive um orçamento novo, ainda não
  // salvo — cliente fechou na hora): grava o orçamento do jeito que está e converte em seguida.
  const convertendoRef = useRef(false);
  async function handleConverter() {
    if (convertendoRef.current || itens.length === 0) return;
    convertendoRef.current = true;
    try {
      const payload = { ...form, total: totalFinal, desconto: descGlobal };
      const { id: _id, created_at: _c, updated_at: _u, ...clean } = { id: '', created_at: '', updated_at: '', ...payload };
      let id = orcId;
      let numero = (form as any).numero ?? null;
      if (isNovo) {
        const salvo: any = await criar({ orc: clean as any, itens });
        id = salvo?.id; numero = salvo?.numero ?? numero;
      } else if (orcId) {
        await atualizar({ id: orcId, orc: clean as any, itens });
      }
      if (!id) return;
      await converterEmVenda({ orc: { ...(clean as any), id, numero, total: totalFinal } as Orcamento, itens });
      fechar();
      navigate('/vendas');
    } finally {
      convertendoRef.current = false;
    }
  }

  async function salvarAcabamento() {
    if (!acabNome.trim()) return;
    if (acabTipo === 'estoque' && !acabMateriaId) { toast.error('Escolha a matéria-prima no estoque.'); return; }
    setSalvandoAcab(true);
    try {
      await criarAcab({
        nome: acabNome.trim(),
        custo: acabCusto || 0,
        ativo: true,
        tipo: acabTipo,
        materia_prima_id: acabTipo === 'estoque' ? acabMateriaId : null,
      });
      setAcabNome(''); setAcabCusto(0); setAcabTipo('servico'); setAcabMateriaId('');
    } finally { setSalvandoAcab(false); }
  }

  async function salvarEditAcab(id: string) {
    if (acabEditTipo === 'estoque' && !acabEditMateriaId) { toast.error('Escolha a matéria-prima no estoque.'); return; }
    await atualizarAcab({
      id,
      dados: {
        nome: acabEditNome.trim(),
        custo: acabEditCusto || 0,
        tipo: acabEditTipo,
        materia_prima_id: acabEditTipo === 'estoque' ? acabEditMateriaId : null,
      },
    });
    setAcabEditId(null);
  }

  // Pedidos do site (origem 'loja') têm aba própria — "Loja virtual" — e não entram na lista nem nos totais daqui.
  // Continuam existindo como orçamento por baixo (o link "Veio do orçamento #N" da venda abre normalmente).
  const orcamentosLista = useMemo(() => orcamentos.filter(o => o.origem !== 'loja'), [orcamentos]);
  const totalOrc    = orcamentosLista.filter(o => o.status !== 'convertido').length;
  const valorTotal  = orcamentosLista.filter(o => o.status !== 'recusado' && o.status !== 'convertido').reduce((s, o) => s + Number(o.total ?? 0), 0);

  const [ordenacao, setOrdenacao] = useState<Ordenacao | null>({ campo: 'data', direcao: 'desc' });
  const [filtrosAv, setFiltrosAv] = usePersistente<FiltroValor>('filtros', {});
  const itensFiltro = useOrcamentosFiltroItens();
  const produtosPorOrc = useMemo(() => {
    const m = new Map<string, string>();
    itensFiltro.forEach(i => m.set(i.orcamento_id, `${m.get(i.orcamento_id) ?? ''} | ${i.descricao ?? ''}`));
    return m;
  }, [itensFiltro]);
  const camposFiltro = useMemo<CampoFiltro[]>(() => {
    const uniq = (arr: (string | null | undefined)[]) =>
      Array.from(new Set(arr.map(x => (x ?? '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR')).map(x => ({ value: x, label: x }));
    const cli = (o: any) => clientes.find(c => c.id === o.cliente_id);
    return [
      { tipo: 'periodo', chave: 'periodo', label: 'Data', datas: [{ value: 'created_at', label: 'Data de criação' }, { value: 'updated_at', label: 'Última alteração' }] },
      { tipo: 'busca', chave: 'busca', label: 'Busca (cliente, nº, tipo)', placeholder: 'Cód., cliente, tipo...' },
      { tipo: 'busca', chave: 'produto', label: 'Orçamentos com o produto / serviço', placeholder: 'Nome do item' },
      { tipo: 'busca', chave: 'obs', label: 'Buscar nas observações', placeholder: 'Texto das observações' },
      { tipo: 'faixa', chave: 'valor', label: 'Valor do orçamento' },
      { tipo: 'multi', chave: 'status', label: 'Situação', opcoes: Object.entries(STATUS_ORC).filter(([k]) => k !== 'convertido').map(([k, v]) => ({ value: k, label: v.label })) },
      { tipo: 'multi', chave: 'vendedor', label: 'Vendedor', opcoes: uniq(orcamentos.map(o => o.vendedor)) },
      { tipo: 'multi', chave: 'tipo', label: 'Tipo', opcoes: uniq(orcamentos.map(o => o.tipo)) },
      { tipo: 'multi', chave: 'estado', label: 'Estado (do cliente)', opcoes: uniq(orcamentos.map(o => cli(o)?.estado)) },
      { tipo: 'multi', chave: 'cidade', label: 'Cidade (do cliente)', opcoes: uniq(orcamentos.map(o => cli(o)?.cidade)) },
      { tipo: 'simnao', chave: 'desconto', label: 'Com desconto' },
      { tipo: 'simnao', chave: 'convertido', label: 'Já virou venda' },
      { tipo: 'simnao', chave: 'cadastrado', label: 'Cliente cadastrado' },
    ];
  }, [orcamentos, clientes]);
  const filtrados = useMemo(() => {
    const base = orcamentosLista
      .filter(o => {
        // Convertidos só aparecem se o filtro for explicitamente 'convertido'
        if (o.status === 'convertido' && filtro !== 'convertido') return false;
        return filtro === 'todos' || o.status === filtro;
      })
      .filter(o => correspondeABuscaEmCampos([o.cliente_nome, (o as any).solicitante, o.tipo, o.numero], busca));
    const f = filtrosAv;
    const campoData = dataUsada(f.periodo, 'created_at');
    const buscaModal = String(f.busca ?? '').trim();
    const prod = String(f.produto ?? '').trim().toLowerCase();
    const obs = String(f.obs ?? '').trim().toLowerCase();
    const cli = (o: any) => clientes.find(c => c.id === o.cliente_id);
    const comFiltrosAv = base
      .filter(o => passaPeriodo(f.periodo, (o as any)[campoData]))
      .filter(o => !buscaModal || correspondeABuscaEmCampos([o.cliente_nome, (o as any).solicitante, o.tipo, o.numero, o.vendedor], buscaModal))
      .filter(o => !prod || (produtosPorOrc.get(o.id) ?? '').toLowerCase().includes(prod))
      .filter(o => !obs || (o.observacoes ?? '').toLowerCase().includes(obs))
      .filter(o => passaFaixa(f.valor, o.total))
      .filter(o => passaMulti(f.status, o.status))
      .filter(o => passaMulti(f.vendedor, o.vendedor ?? ''))
      .filter(o => passaMulti(f.tipo, o.tipo ?? ''))
      .filter(o => passaMulti(f.estado, cli(o)?.estado ?? ''))
      .filter(o => passaMulti(f.cidade, cli(o)?.cidade ?? ''))
      .filter(o => passaSimNao(f.desconto, Number(o.desconto ?? 0) > 0))
      .filter(o => passaSimNao(f.convertido, !!o.venda_id || o.status === 'convertido'))
      .filter(o => passaSimNao(f.cadastrado, !!o.cliente_id));
    return aplicarOrdenacao(comFiltrosAv, ordenacao, {
      data:    o => o.created_at,
      cliente: o => o.cliente_nome,
      valor:   o => Number(o.total ?? 0),
      numero:  o => Number(o.numero ?? 0),
    });
  }, [orcamentosLista, filtro, busca, filtrosAv, ordenacao, produtosPorOrc, clientes]);

  if (isLoading) return <div className="p-4 md:p-8 text-blue-500 animate-pulse font-bold">Carregando Orçamentos...</div>;

  /* ── CALCULADORA DE FOLHAS ── */
  if (view === 'folhas') return (
    <>
    <ConfirmModal />
    <div className="p-3 md:p-6 space-y-3 md:space-y-5">
      <div className="flex items-center gap-3 md:gap-4">
        <button onClick={() => setView('lista')}
          className="text-gray-400 hover:text-white bg-gray-800 hover:bg-gray-700 w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0">
          <h1 className="text-xl font-black text-white">Calculadora de Folhas</h1>
          <p className="text-gray-500 text-sm">
            Ferramenta auxiliar — calcula quantas folhas são necessárias para um serviço.
            Não entra no cálculo do orçamento.
          </p>
        </div>
      </div>

      <CalculadoraFolhas />
    </div>
    </>
  );

  /* ── ACABAMENTOS ── */
  if (view === 'acabamentos') return (
    <>
    <ConfirmModal />
    <div className="p-3 md:p-6 space-y-3 md:space-y-5">
      <div className="flex items-center gap-3 md:gap-4">
        <button onClick={() => setView('lista')}
          className="text-gray-400 hover:text-white bg-gray-800 hover:bg-gray-700 w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="min-w-0">
          <h1 className="text-xl font-black text-white">Acabamentos</h1>
          <p className="text-gray-500 text-sm">Opções de acabamento disponíveis nos orçamentos</p>
        </div>
      </div>

      <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 md:p-5">
        <h3 className="text-xs font-bold text-gray-400 uppercase mb-4 flex items-center gap-2"><Plus className="w-3.5 h-3.5" />Novo Acabamento</h3>
        <div className="space-y-3">
          <div className="flex gap-2">
            <button type="button" onClick={() => setAcabTipo('servico')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                acabTipo === 'servico' ? 'bg-blue-600 border-blue-500 text-white' : 'bg-gray-800 border-gray-700 text-gray-400'
              }`}>
              Serviço (preço manual)
            </button>
            <button type="button" onClick={() => setAcabTipo('estoque')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                acabTipo === 'estoque' ? 'bg-blue-600 border-blue-500 text-white' : 'bg-gray-800 border-gray-700 text-gray-400'
              }`}>
              Vinculado ao Estoque
            </button>
          </div>
          <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
            <div className="flex-1">
              <label className="text-[10px] text-gray-500 uppercase block mb-1.5">Nome *</label>
              <input value={acabNome} onChange={e => setAcabNome(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') salvarAcabamento(); }}
                className={IN} placeholder="Ex: Ilhós, Laminação Fosca, Vinco..." />
            </div>
            {acabTipo === 'estoque' && (
              <div className="flex-1">
                <label className="text-[10px] text-gray-500 uppercase block mb-1.5">Matéria-prima no estoque *</label>
                <DarkSelect value={acabMateriaId} onChange={setAcabMateriaId} allowEmpty searchable placeholder="Selecione..."
                  options={materiasPrimas.map(mp => ({ value: mp.id, label: `${mp.nome} (${mp.unidade})` }))} />
              </div>
            )}
            <div className="w-full sm:w-40">
              <label className="text-[10px] text-gray-500 uppercase block mb-1.5">Preço no orçamento (R$)</label>
              <MoneyInput value={acabCusto}
                onChange={setAcabCusto} className={IN} placeholder="0,00" />
            </div>
            <button onClick={salvarAcabamento} disabled={salvandoAcab || !acabNome.trim()}
              className="bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white px-5 py-2.5 rounded-xl font-bold text-sm transition-all w-full sm:w-auto">
              {salvandoAcab ? '...' : 'Adicionar'}
            </button>
          </div>
          {acabTipo === 'estoque' && (
            <p className="text-[10px] text-gray-600">
              O custo desse item fica no cadastro do estoque — aqui você só define o preço cobrado no orçamento.
              A quantidade a baixar é digitada item a item, na hora de montar o orçamento.
            </p>
          )}
        </div>
      </div>

      <div className="bg-[#1f2937] border border-gray-700 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-gray-400 text-[10px] font-bold uppercase border-b border-gray-700 bg-gray-800/40">
              <th className="px-5 py-3 text-left">Acabamento</th>
              <th className="px-5 py-3 text-left">Tipo</th>
              <th className="px-5 py-3 text-right">Preço no orçamento</th>
              <th className="px-5 py-3 text-center">Ativo</th>
              <th className="px-5 py-3 text-center">Ações</th>
            </tr>
          </thead>
          <tbody>
            {acabamentos.length === 0 && (
              <tr><td colSpan={5} className="px-5 py-12 text-center text-gray-600">Nenhum acabamento.</td></tr>
            )}
            {acabamentos.map(a => (
              <tr key={a.id} className="border-b border-gray-800 hover:bg-gray-800/20">
                <td className="px-5 py-3">
                  {acabEditId === a.id ? (
                    <input value={acabEditNome} onChange={e => setAcabEditNome(e.target.value)}
                      className="bg-[#111827] border border-blue-500 rounded-lg px-3 py-1.5 text-white text-sm focus:outline-none w-full" />
                  ) : (
                    <span className="font-medium text-white">{a.nome}</span>
                  )}
                </td>
                <td className="px-5 py-3">
                  {acabEditId === a.id ? (
                    <div className="space-y-1.5">
                      <div className="flex gap-1.5">
                        <button type="button" onClick={() => setAcabEditTipo('servico')}
                          className={`px-2 py-1 rounded text-[10px] font-bold border ${
                            acabEditTipo === 'servico' ? 'bg-blue-600 border-blue-500 text-white' : 'bg-gray-800 border-gray-700 text-gray-400'
                          }`}>Serviço</button>
                        <button type="button" onClick={() => setAcabEditTipo('estoque')}
                          className={`px-2 py-1 rounded text-[10px] font-bold border ${
                            acabEditTipo === 'estoque' ? 'bg-blue-600 border-blue-500 text-white' : 'bg-gray-800 border-gray-700 text-gray-400'
                          }`}>Estoque</button>
                      </div>
                      {acabEditTipo === 'estoque' && (
                        <DarkSelect value={acabEditMateriaId} onChange={setAcabEditMateriaId} allowEmpty searchable size="sm" placeholder="Selecione..."
                          options={materiasPrimas.map(mp => ({ value: mp.id, label: `${mp.nome} (${mp.unidade})` }))} />
                      )}
                    </div>
                  ) : a.tipo === 'estoque' ? (
                    <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-purple-500/15 text-purple-400 border border-purple-500/30">
                      Estoque: {a.materias_primas?.nome ?? '—'}
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-gray-500/15 text-gray-400 border border-gray-500/30">
                      Serviço
                    </span>
                  )}
                </td>
                <td className="px-5 py-3 text-right">
                  {acabEditId === a.id ? (
                    <MoneyInput value={acabEditCusto} onChange={setAcabEditCusto}
                      className="bg-[#111827] border border-blue-500 rounded-lg px-3 py-1.5 text-white text-sm focus:outline-none w-28 text-right" />
                  ) : (
                    <span className="font-bold text-white">{fmtBRL(a.custo)}</span>
                  )}
                </td>
                <td className="px-5 py-3 text-center">
                  <button onClick={() => atualizarAcab({ id: a.id, dados: { ativo: !a.ativo } })}
                    className={`px-2 py-1 rounded-full text-[10px] font-bold border transition-all ${
                      a.ativo ? 'bg-green-500/15 text-green-400 border-green-500/30' : 'bg-gray-500/15 text-gray-400 border-gray-500/30'
                    }`}>
                    {a.ativo ? 'Ativo' : 'Inativo'}
                  </button>
                </td>
                <td className="px-5 py-3 text-center">
                  <div className="flex gap-2 justify-center">
                    {acabEditId === a.id ? (
                      <>
                        <button onClick={() => salvarEditAcab(a.id)}
                          className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-green-500/15 text-green-400 hover:bg-green-500/25 border border-green-500/30">Salvar</button>
                        <button onClick={() => setAcabEditId(null)}
                          className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-gray-500/15 text-gray-400 border border-gray-500/30">Cancelar</button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => {
                          setAcabEditId(a.id); setAcabEditNome(a.nome); setAcabEditCusto(Number(a.custo) || 0);
                          setAcabEditTipo(a.tipo ?? 'servico'); setAcabEditMateriaId(a.materia_prima_id ?? '');
                        }}
                          className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-blue-500/15 text-blue-400 hover:bg-blue-500/25 border border-blue-500/30">Editar</button>
                        <button onClick={async () => { if (await confirmar(`Remover o acabamento "${a.nome}"?`, "Remover Acabamento")) deletarAcab(a.id); }}
                          className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-red-500/15 text-red-400 hover:bg-red-500/25 border border-red-500/30 flex items-center justify-center">
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
    </>
  );

  /* ── LISTA ── */
  if (view === 'lista') return (
    <>
    <ConfirmModal />
    <div className="p-3 md:p-6 space-y-3 md:space-y-6">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-white">Orçamentos</h1>
          <p className="text-gray-500 text-sm">{orcamentos.length} orçamento(s)</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* KPIs — encaixados na mesma linha do título, compactos */}
          <KpiCard compact label="Total"       value={totalOrc}           icon={FileText} color="text-blue-400" />
          <KpiCard compact label="Valor total" value={fmtBRL(valorTotal)} icon={Banknote} color="text-yellow-400" />

          <button onClick={() => setView('folhas')}
            className="bg-gray-700 hover:bg-gray-600 text-gray-300 px-4 py-2.5 rounded-xl font-bold text-sm transition-all flex items-center gap-2 whitespace-nowrap justify-center min-h-10">
            <Ruler className="w-4 h-4 flex-shrink-0" /> Calc. Folhas
          </button>
          <button onClick={() => setView('acabamentos')}
            className="bg-gray-700 hover:bg-gray-600 text-gray-300 px-4 py-2.5 rounded-xl font-bold text-sm transition-all flex items-center gap-2 whitespace-nowrap justify-center min-h-10">
            <Scissors className="w-4 h-4 flex-shrink-0" /> Acabamentos
          </button>
          <button onClick={() => abrirDetalhe(null)}
            className="bg-blue-600 hover:bg-blue-500 text-white px-5 py-2.5 rounded-xl font-bold text-sm transition-all flex items-center gap-2 whitespace-nowrap justify-center min-h-10">
            <Plus className="w-4 h-4 flex-shrink-0" /> Novo Orçamento
          </button>
          <button onClick={() => abrirDetalhe(null, 'placa')}
            className="bg-indigo-600 hover:bg-indigo-500 text-white px-5 py-2.5 rounded-xl font-bold text-sm transition-all flex items-center gap-2 whitespace-nowrap justify-center min-h-10">
            <Layers className="w-4 h-4 flex-shrink-0" /> Orçamento de Placa
          </button>
        </div>
      </div>

      <div className="flex gap-2 flex-wrap items-center">
        <div className="flex gap-1 bg-[#1f2937] border border-gray-700 rounded-xl p-1 flex-wrap">
          {(['todos','rascunho','enviado','aprovado','recusado','convertido'] as Filtro[]).map(f => (
            <button key={f} onClick={() => setFiltro(f)}
              className={`relative px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${filtro === f ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white'}`}>
              {f === 'todos' ? 'Todos' : STATUS_ORC[f as StatusOrcamento]?.label ?? f}
            </button>
          ))}
        </div>
        <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar..."
          className="flex-1 min-w-0 basis-full sm:basis-auto sm:min-w-48 bg-[#1f2937] border border-gray-700 rounded-xl px-4 py-2 text-white text-base md:text-sm placeholder-gray-600 focus:outline-none focus:border-blue-500" />
        <OrdenarMenu
          valor={ordenacao}
          onChange={setOrdenacao}
          campos={[
            { key: 'data',    label: 'Data',    labelAsc: 'Mais antigo primeiro', labelDesc: 'Mais recente primeiro' },
            { key: 'valor',   label: 'Valor',   labelAsc: 'Menor primeiro',       labelDesc: 'Maior primeiro' },
            { key: 'cliente', label: 'Cliente', labelAsc: 'A → Z',                 labelDesc: 'Z → A' },
            { key: 'numero',  label: 'Nº do orçamento' },
          ]}
        />
        <FiltroModal campos={camposFiltro} valor={filtrosAv} onChange={setFiltrosAv} titulo="Filtro avançado — Orçamentos" />
      </div>

      <div className="bg-[#1f2937] border border-gray-700 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-gray-400 text-[10px] font-bold uppercase border-b border-gray-700 bg-gray-800/40">
              <th className="px-3 py-3 text-center w-8">
                <button onClick={toggleTodosVisiveis} title="Selecionar/desmarcar todos visíveis" className="text-gray-500 hover:text-blue-400 transition-colors">
                  {filtrados.length > 0 && filtrados.every(o => selecionados.has(o.id))
                    ? <CheckSquare className="w-4 h-4 text-blue-400" />
                    : <Square className="w-4 h-4" />}
                </button>
              </th>
              <th className="px-5 py-3 text-left">Nº</th>
              <th className="px-5 py-3 text-left">Cliente</th>
              <th className="px-5 py-3 text-left">Data</th>
              <th className="px-5 py-3 text-right">Total</th>
              <th className="px-5 py-3 text-center">Status</th>
              <th className="px-5 py-3 text-center">Ações</th>
            </tr>
          </thead>
          <tbody>
            {filtrados.length === 0 && (
              <tr><td colSpan={7} className="px-5 py-12 text-center text-gray-600">Nenhum orçamento encontrado.</td></tr>
            )}
            {filtrados.map(o => {
              const st = STATUS_ORC[o.status] ?? STATUS_ORC.rascunho;
              const marcado = selecionados.has(o.id);
              return (
                <tr key={o.id} onClick={() => abrirDetalhe(o)}
                  className={`border-b border-gray-800 hover:bg-gray-800/30 transition-colors cursor-pointer ${marcado ? 'bg-blue-500/5' : ''}`}>
                  <td className="px-3 py-3 text-center" onClick={e => e.stopPropagation()}>
                    <button onClick={() => toggleSelecionado(o.id)} className="text-gray-500 hover:text-blue-400 transition-colors">
                      {marcado ? <CheckSquare className="w-4 h-4 text-blue-400" /> : <Square className="w-4 h-4" />}
                    </button>
                  </td>
                  <td className="px-5 py-3 text-gray-500 font-mono text-xs">{o.numero ? `#${o.numero}` : '—'}</td>
                  <td className="px-5 py-3 font-medium text-white">
                    <span className="inline-flex items-center gap-2">
                      {o.origem === 'loja' && !o.loja_visto_em && (
                        <span title="Pedido novo da loja virtual" className="w-2.5 h-2.5 rounded-full bg-red-500 shadow-lg shadow-red-500/50 animate-pulse flex-shrink-0" />
                      )}
                      {o.cliente_nome || '—'}
                      {o.origem === 'loja' && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wide bg-amber-500/15 text-amber-400 border border-amber-500/30">Loja virtual</span>
                      )}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-gray-400 text-xs">{fmtData(o.created_at)}</td>
                  <td className="px-5 py-3 text-right font-bold text-white">{fmtBRL(o.total)}</td>
                  <td className="px-3 py-2 text-center" onClick={e => e.stopPropagation()}>
                    {o.status === 'convertido' ? (
                      <span className={`px-2 py-1 rounded-full text-[10px] font-bold border ${st.cor}`}>{st.label}</span>
                    ) : (
                      // muda o estágio direto da lista, sem abrir o orçamento
                      <div style={{ width: 118 }} className="mx-auto">
                        <DarkSelect
                          size="sm"
                          value={o.status}
                          allowEmpty={false}
                          onChange={v => atualizarStatus({ id: o.id, status: v as StatusOrcamento })}
                          triggerClassName={`w-full rounded-full px-2.5 py-1 text-[10px] font-bold border text-left flex items-center justify-between gap-1 cursor-pointer ${st.cor}`}
                          options={Object.entries(STATUS_ORC).filter(([k]) => k !== 'convertido').map(([k, v]) => ({ value: k, label: v.label }))}
                        />
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3 text-center" onClick={e => e.stopPropagation()}>
                    <div className="flex gap-1.5 justify-center">
                      <button onClick={() => abrirDetalhe(o)}
                        className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-blue-500/15 text-blue-400 hover:bg-blue-500/25 border border-blue-500/30">Editar</button>
                      {o.status === 'aprovado' && !o.venda_id && (
                        <button onClick={async (e) => {
                            e.stopPropagation();
                            const { supabase } = await import('../lib/supabase');
                            const { data: its } = await supabase.from('orcamento_itens').select('*').eq('orcamento_id', o.id);
                            await converterEmVenda({ orc: o, itens: its ?? [] });
                            navigate('/vendas');
                          }}
                          className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-400 hover:bg-sky-500/25 border border-sky-500/30">
                          Converter em Venda
                        </button>
                      )}
                      <button onClick={async () => { if (await confirmar('Deseja remover este orçamento? Esta ação não pode ser desfeita.', 'Remover Orçamento')) deletar(o.id); }}
                        className="text-[10px] font-bold px-2.5 py-1 rounded-lg bg-red-500/15 text-red-400 hover:bg-red-500/25 border border-red-500/30 flex items-center justify-center">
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
    {selecionados.size > 0 && (
      <BarraInferior><div className="bg-[#1f2937] border-t border-blue-500/40 shadow-2xl shadow-black/50">
        <div className="px-3 md:px-6 py-2 md:py-3 flex items-center gap-2 md:gap-4 flex-wrap">
          <span className="text-sm text-gray-300">
            <span className="font-black text-white">{selecionados.size}</span> selecionado{selecionados.size > 1 ? 's' : ''}
          </span>
          <span className="text-sm font-black text-blue-400">{fmtBRL(totalSelecionado)}</span>
          <div className="flex-1" />
          <button onClick={() => setSelecionados(new Set())}
            className="text-xs font-bold text-gray-400 hover:text-white transition-colors">
            Limpar seleção
          </button>
          <button onClick={imprimirSelecionados} disabled={imprimindoLote}
            className="flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-gray-600 hover:bg-gray-500 disabled:opacity-40 text-white transition-all">
            <Printer className="w-3.5 h-3.5" />
            {imprimindoLote ? 'Imprimindo...' : 'Imprimir selecionados'}
          </button>
          <button onClick={excluirSelecionados}
            className="flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white transition-all">
            <X className="w-3.5 h-3.5" /> Excluir selecionados
          </button>
        </div>
      </div></BarraInferior>
    )}

    {escolhaEnvio && (
      <Modal
        open={true}
        onClose={() => setEscolhaEnvio(null)}
        title="Enviar para quem?"
        maxWidth="380px"
        actions={<button onClick={() => setEscolhaEnvio(null)} className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg text-sm font-medium transition-all">Cancelar</button>}
      >
        <div className="space-y-2">
          {escolhaEnvio.opcoes.map(o => (
            <button key={o.tipo + o.telefone}
              onClick={() => { const e = escolhaEnvio; setEscolhaEnvio(null); abrirWhatsApp(o.telefone, e.dados); }}
              className="w-full text-left bg-[#111827] hover:bg-gray-800 border border-gray-700 hover:border-green-500 rounded-lg px-3 py-2 transition-all">
              <p className="text-sm font-semibold text-white">{o.rotulo}</p>
              <p className="text-xs text-gray-400">{o.telefone}</p>
            </button>
          ))}
        </div>
      </Modal>
    )}
    {posSalvar && (
      <Modal
        open={true}
        onClose={() => setPosSalvar(null)}
        title={<span className="flex items-center gap-1.5"><Check className="w-4 h-4 text-green-400" /> Orçamento salvo!</span>}
        maxWidth="420px"
        actions={<>
          <button onClick={() => setPosSalvar(null)}
            className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg text-sm font-medium transition-all">
            Fechar
          </button>
        </>}
      >
        <div className="space-y-2">
          <button onClick={() => copiarTextoOrcamento(posSalvar)}
            className="w-full flex items-center gap-2 justify-center bg-gray-700 hover:bg-gray-600 text-gray-200 px-4 py-3 rounded-xl font-bold text-sm transition-all">
            <Copy className="w-4 h-4" /> Copiar Texto
          </button>
          <button onClick={() => imprimir(posSalvar)}
            className="w-full flex items-center gap-2 justify-center bg-gray-700 hover:bg-gray-600 text-gray-200 px-4 py-3 rounded-xl font-bold text-sm transition-all">
            <Printer className="w-4 h-4" /> PDF
          </button>
          {podeVerCustos && (
            <button onClick={() => imprimirComCustos(posSalvar)}
              className="w-full flex items-center gap-2 justify-center bg-red-700 hover:bg-red-600 text-white px-4 py-3 rounded-xl font-bold text-sm transition-all">
              <Printer className="w-4 h-4" /> PDF com custos (interno)
            </button>
          )}
          <button onClick={() => enviarWhatsAppTexto(posSalvar)}
            className="w-full flex items-center gap-2 justify-center bg-green-700 hover:bg-green-600 text-white px-4 py-3 rounded-xl font-bold text-sm transition-all">
            <MessageCircle className="w-4 h-4" /> Enviar Orçamento
          </button>
          <button onClick={() => { const o = posSalvar.orcamento; setPosSalvar(null); abrirDetalhe(o); }}
            className="w-full flex items-center gap-2 justify-center bg-blue-600 hover:bg-blue-500 text-white px-4 py-3 rounded-xl font-bold text-sm transition-all">
            <Eye className="w-4 h-4" /> Ver Orçamento
          </button>
        </div>
      </Modal>
    )}
    </>
  );

  /* ── DETALHE ── */
  const orcAtual    = orcamentos.find(o => o.id === orcId);
  const jaConvertido = orcAtual?.status === 'convertido';

  return (
    <>
    <ConfirmModal />
    <div className="p-3 md:p-6 space-y-3 md:space-y-5">
      <div className="flex items-center gap-3 md:gap-4 flex-wrap">
        <button onClick={fechar}
          className="text-gray-400 hover:text-white bg-gray-800 hover:bg-gray-700 w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="flex-1 min-w-0 basis-[10rem]">
          <h1 className="text-xl font-black text-white truncate">
            {isNovo ? 'Novo Orçamento' : `Orçamento ${form.numero ? `#${form.numero}` : ''} — ${form.cliente_nome || 'Editar'}`}
          </h1>
        </div>
        <div className="flex gap-2 flex-wrap w-full sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none [&>button]:justify-center [&>button]:min-h-10">
          {!jaConvertido && (
            <DarkSelect
              value={form.status}
              onChange={v => { setF('status', v as any); if (!isNovo && orcId) atualizarStatus({ id: orcId, status: v as StatusOrcamento }); }}
              allowEmpty={false}
              triggerClassName="bg-[#1f2937] border border-gray-700 rounded-lg px-3 py-2 text-white text-sm focus:outline-none focus:border-blue-500 text-left flex items-center justify-between gap-2 cursor-pointer min-w-[140px]"
              options={Object.entries(STATUS_ORC).filter(([k]) => k !== 'convertido').map(([k, v]) => ({ value: k, label: v.label }))}
            />
          )}
          {itens.length > 0 && !jaConvertido && (
            <button onClick={handleConverter} disabled={isConvertendo || isSaving}
              className="bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white px-5 py-2 rounded-xl font-bold text-sm transition-all">
              {isConvertendo ? 'Convertendo...' : 'Converter em Venda'}
            </button>
          )}
          {!isNovo && (
            <button onClick={() => copiarTextoOrcamento()}
              title="Copia o texto do orçamento pra área de transferência, pra enviar manualmente onde quiser"
              className="bg-gray-700 hover:bg-gray-600 text-gray-300 px-4 py-2 rounded-xl font-bold text-sm transition-all flex items-center gap-2">
              <Copy className="w-4 h-4" /> Copiar Texto
            </button>
          )}
          {!isNovo && itens.length > 0 && (
            <button onClick={() => enviarWhatsAppTexto()}
              title="Abre direto a conversa do cliente no WhatsApp com o resumo do orçamento em texto (sem PDF, sem desconto visível)"
              className="bg-green-700 hover:bg-green-600 text-white px-4 py-2 rounded-xl font-bold text-sm transition-all flex items-center gap-2">
              <MessageCircle className="w-4 h-4" /> Enviar Orçamento
            </button>
          )}
          {jaConvertido && (
            <span className="px-4 py-2 rounded-xl text-sm font-bold bg-purple-500/20 text-purple-400 border border-purple-500/30">Convertido</span>
          )}
          <button onClick={handleSalvar} disabled={isSaving || !clienteOk}
            className="bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white px-5 py-2 rounded-xl font-bold text-sm transition-all">
            {isSaving ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </div>

      <div className="space-y-3 md:space-y-5">
          {/* Dados do Orçamento — largura total, igual à tela de Vendas */}
          <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 md:p-5">
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-4">Dados do Orçamento</h3>
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <div className="flex items-center justify-between mb-1.5 h-5">
                  <label className="text-xs font-bold text-gray-400 uppercase">Cliente</label>
                  <label className="flex items-center gap-1.5 text-[11px] text-gray-500 cursor-pointer hover:text-gray-300">
                    <input type="checkbox" checked={semCliente}
                      onChange={e => toggleSemCliente(e.target.checked)}
                      className="accent-blue-600 w-3.5 h-3.5" />
                    Sem cliente definido
                  </label>
                </div>
                {semCliente ? (
                  <div className="bg-[#111827] border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-gray-500 italic">
                    Cliente não identificado — possível cliente / orçamento avulso
                  </div>
                ) : (
                  <ClienteSelectorVenda
                    value={form.cliente_nome ?? ''}
                    clienteId={form.cliente_id}
                    onChange={(nome, id) => { setF('cliente_nome', nome); if ((id ?? null) !== form.cliente_id) setF('solicitante' as any, ''); setF('cliente_id', id ?? null); }}
                    onSolicitante={n => setF('solicitante' as any, n)}
                    hideLabel
                  />
                )}
              </div>
              <div>
                <div className="mb-1.5 h-5 flex items-center"><label className="text-xs font-bold text-gray-400 uppercase">Solicitante</label></div>
                {semCliente ? (
                  <div className="bg-[#111827] border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-gray-600 italic">—</div>
                ) : (
                  <SolicitanteInput hideLabel value={(form as any).solicitante ?? ''} clienteId={form.cliente_id}
                    onChange={n => setF('solicitante' as any, n)}
                    onPessoa={p => { setF('cliente_nome', p.empresaNome); setF('cliente_id', p.empresaId); setF('solicitante' as any, p.nome); }} />
                )}
              </div>
              <div>
                <div className="mb-1.5 h-5 flex items-center"><label className="text-xs font-bold text-gray-400 uppercase">Vendedor</label></div>
                <VendedorSelector
                  value={(form as any).vendedor ?? ''}
                  vendedorId={(form as any).vendedor_id ?? null}
                  onChange={(nome, id) => { setF('vendedor' as any, nome); setF('vendedor_id' as any, id ?? null); }}
                  hideLabel
                />
              </div>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">
                  Título <span className="text-gray-600 normal-case font-normal">(opcional)</span>
                </label>
                <input
                  value={form.tipo ?? ''}
                  onChange={e => setF('tipo', e.target.value)}
                  className={IN}
                  placeholder="Ex: Fachada, Cardápio, Plaquinha PIX..."
                />
                <p className="text-[10px] text-gray-600 mt-1">
                  Aparece no WhatsApp e, se aprovado, no card da Produção.
                </p>
              </div>
            </div>
          </div>

          {/* Itens — largura total, logo abaixo dos Dados */}
          <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 md:p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">Itens do Orçamento</h3>
              <div className="flex items-center gap-4">
                {/* Fica disponível sempre pra quem é admin/dono — inclusive
                    antes de ter qualquer item salvo, porque é o que controla
                    se o editor de item (abaixo) mostra o campo de custo
                    enquanto você ainda está montando o primeiro item. */}
                {podeVerCustos && (
                  <button onClick={() => setMostrarCusto(v => !v)}
                    className="flex items-center gap-1.5 text-[10px] font-bold text-gray-400 hover:text-white transition-colors">
                    {mostrarCusto ? <><EyeOff className="w-3.5 h-3.5" /> Ocultar custo</> : <><Eye className="w-3.5 h-3.5" /> Mostrar custo</>}
                  </button>
                )}
              </div>
            </div>

            {itens.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-gray-700">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-[10px] font-bold text-gray-500 uppercase bg-gray-800/50 border-b border-gray-700">
                      <th className="px-3 py-2 text-left">Descrição</th>
                      <th className="px-3 py-2 text-center">Categoria</th>
                      <th className="px-3 py-2 text-right w-14">Qtd</th>
                      <th className="px-3 py-2 text-right w-24">Unit.</th>
                      <th className="px-3 py-2 text-right w-24">Desconto</th>
                      {podeVerCustos && mostrarCusto && (
                        <th className="px-3 py-2 text-right w-24 text-red-400">Custo Unit.</th>
                      )}
                      <th className="px-3 py-2 text-right w-24">Total</th>
                      <th className="px-3 py-2 w-16"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {itens.map((it, i) => {
                      const produto = produtos.find(p => p.id === it.produto_id);
                      const categoria = categorias.find(c => c.id === produto?.categoria_id);
                      const nomeCategoria = categoria ? categoria.nome : '';
                      const custoBase = Number((it as any).custo_unitario ?? 0);
                      const area = (it as any).area_m2;
                      const custoUnit = custoBase > 0 ? custoBase * (area != null ? Number(area) : 1) : 0;
                      return (
                      <tr key={i} className="border-b border-gray-800 hover:bg-gray-800/20"
                        onKeyDownCapture={e => {
                          // Enter em qtd / preço unit. / desconto → volta pra seleção de itens (busca do catálogo)
                          if (e.key === 'Enter' && !jaConvertido && (e.target as HTMLElement).tagName === 'INPUT') {
                            e.preventDefault(); e.stopPropagation();
                            const busca = document.querySelector<HTMLInputElement>('input[data-busca-item-orc]');
                            if (busca) { busca.focus(); busca.scrollIntoView({ block: 'nearest' }); return; }
                            (e.target as HTMLElement).blur();
                            setEditandoIdx(null); setTipoItemNovo(null); setEditorContinuo(true); setEditorSeq(n => n + 1); setShowEditor(true);
                          }
                        }}>
                        <td className="px-3 py-2.5">
                          <div className="font-medium text-white">{it.descricao}{it.produto_id && !it.detalhe_placa && produtos.length > 0 && !produto && <span className="inline-block ml-1.5 text-[10px] font-bold text-yellow-400 bg-yellow-500/10 border border-yellow-500/30 rounded px-1.5 py-0 align-middle" title="Esse produto foi excluído do catálogo. O item continua na venda com o nome e o valor de quando foi lançado.">⚠ produto excluído do catálogo</span>}</div>
                          {it.acabamento_nome && it.acabamento_nome !== 'Sem acabamento' && (
                            <div className="text-[9px] text-gray-500 flex items-center gap-1">
                              <CornerDownRight className="w-3 h-3 flex-shrink-0" />
                              {it.acabamento_nome}
                              {it.acabamentos_por_folha ? ` (${it.acabamentos_por_folha}×${it.quantidade})` : ''}
                            </div>
                          )}
                          {it.arte_inclusa && <div className="text-[9px] text-green-500">Acréscimo da Arte</div>}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          {nomeCategoria && (
                            <span className="text-[9px] font-bold bg-gray-700 text-gray-300 px-1.5 py-0.5 rounded-full">
                              {nomeCategoria}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-1.5 text-right text-white">
                          {jaConvertido || it.tipo_calculo === 'placa' || it.tipo_calculo === 'instalacao'
                            ? it.quantidade
                            : <QtdInput value={String(it.quantidade ?? '')}
                                onChange={v => { setItens(p => p.map((x, idx) => idx === i ? aplicarQuantidadeItem(x, parseFloat(v) || 0) : x)); marcarSujoOrc(); }}
                                className="w-20 bg-[#111827] border border-gray-700 rounded-lg px-2 py-1 text-white text-base md:text-xs text-right focus:outline-none focus:border-blue-500" />}
                        </td>
                        <td className="px-3 py-1.5 text-right text-gray-300">
                          {jaConvertido
                            ? fmtBRL(brutoItem(it) / (Number(it.quantidade) || 1))
                            : <MoneyInput value={r2(brutoItem(it) / (Number(it.quantidade) || 1))}
                                onChange={v => { setItens(p => p.map((x, idx) => idx === i ? aplicarPrecoUnitarioItem(x, v) : x)); marcarSujoOrc(); }}
                                className="w-24 bg-[#111827] border border-gray-700 rounded-lg px-2 py-1 text-white text-base md:text-xs text-right focus:outline-none focus:border-blue-500"
                                placeholder="0,00" />}
                        </td>
                        <td className="px-3 py-1.5 text-right">
                          {jaConvertido
                            ? (Number(it.desconto_valor ?? 0) > 0 ? <span className="text-red-400">−{fmtBRL(Number(it.desconto_valor))}</span> : <span className="text-gray-600">—</span>)
                            : <MoneyInput value={Number(it.desconto_valor ?? 0)}
                                onChange={v => { setItens(p => p.map((x, idx) => idx === i ? aplicarDescontoItem(x, v) : x)); marcarSujoOrc(); }}
                                className="w-24 bg-[#111827] border border-gray-700 rounded-lg px-2 py-1 text-white text-base md:text-xs text-right focus:outline-none focus:border-blue-500"
                                placeholder="0,00" />}
                          {Number(it.desconto ?? 0) > 0 && <span className="block text-[10px] text-red-400 mt-0.5">−{Number(it.desconto)}%</span>}
                        </td>
                        {podeVerCustos && mostrarCusto && (
                          <td className="px-3 py-2.5 text-right text-red-300">
                            {custoUnit > 0 ? fmtBRL(custoUnit) : <span className="text-gray-600">—</span>}
                          </td>
                        )}
                        <td className="px-3 py-2.5 text-right font-black text-white">{fmtBRL(it.total)}</td>
                        <td className="px-3 py-2.5">
                          <div className="flex gap-1.5 justify-center items-center">
                            {it.produto_id && !!produto && !it.detalhe_placa && pode('/produtos/catalogo') && (
                              <button title="Ver / editar o cadastro deste produto (ao fechar, volta pra este orçamento sem perder nada)"
                                onClick={() => abrirProdutoDoItem(it)}
                                className="text-blue-400/80 hover:text-blue-300 transition-colors"><PackageSearch className="w-4 h-4" /></button>
                            )}
                          {!jaConvertido && (<>
                              <button onClick={() => { setEditandoIdx(i); setTipoItemNovo(null); setShowEditor(true); }}
                                className="text-gray-500 hover:text-blue-400 transition-colors"><Edit2 className="w-3.5 h-3.5" /></button>
                              <button onClick={() => { setItens(p => p.filter((_, idx) => idx !== i)); if (editandoIdx !== null) { setEditandoIdx(null); setShowEditor(false); } marcarSujoOrc(); }}
                                className="text-gray-500 hover:text-red-400 transition-colors">
                                <X className="w-3.5 h-3.5" />
                              </button>
                          </>)}
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : !showEditor ? (
              <div className="text-center py-10 border-2 border-dashed border-gray-700 rounded-xl">
                <p className="text-sm text-gray-600">Nenhum item adicionado.</p>
                <button onClick={() => { setEditandoIdx(null); setShowEditor(true); }}
                  className="mt-3 text-blue-400 hover:text-blue-300 text-xs font-bold underline flex items-center gap-1 mx-auto">
                  <Plus className="w-3.5 h-3.5" /> Adicionar primeiro item
                </button>
              </div>
            ) : null}

            {showEditor && (() => {
              const editandoItem = editandoIdx !== null ? itens[editandoIdx] : null;
              const tipoEditor = editandoItem ? (editandoItem.tipo_calculo === 'placa' ? 'placa' : 'padrao') : (tipoItemNovo ?? 'padrao');
              const cancelar = () => { setShowEditor(false); setEditandoIdx(null); setTipoItemNovo(null); };

              if (tipoEditor === 'placa') {
                return (
                  <div className="mt-3">
                    <PlacaOrcEditor
                      key={`placa-${editandoIdx ?? 'novo'}`}
                      editando={editandoItem}
                      onAdicionar={handleAdicionarItem}
                      onCancelar={cancelar}
                      mostrarCusto={mostrarCusto}
                    />
                  </div>
                );
              }

              return (
                <div className="mt-3">
                  <ItemOrcEditor
                    key={`${editorSeq}-${editandoIdx ?? 'novo'}`}
                    abaInicial={editorContinuo ? 'catalogo' : undefined}
                    focarBuscaAoAbrir={editorContinuo}
                    editando={editandoItem}
                    onAdicionar={handleAdicionarItem}
                    onCancelar={cancelar}
                    mostrarCusto={mostrarCusto}
                  />
                </div>
              );
            })()}

            {/* Adicionar item: fica ABAIXO dos itens já adicionados (e do editor, quando aberto) */}
            {!showEditor && !jaConvertido && itens.length > 0 && (
              <button onClick={() => { setEditandoIdx(null); setTipoItemNovo(null); setEditorContinuo(false); setEditorSeq(n => n + 1); setShowEditor(true); }}
                className="mt-3 bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl font-bold text-xs transition-all flex items-center gap-1.5">
                <Plus className="w-3.5 h-3.5" /> Adicionar Item
              </button>
            )}
          </div>

          {/* Observações: quadro próprio, largo e alto, logo antes do Resumo */}
          <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 md:p-5">
            <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-2">Observações</label>
            <AutoTextarea minRows={4} value={form.observacoes ?? ''}
              onChange={v => setF('observacoes', v)}
              className={IN + ' min-h-[7rem]'}
              placeholder="Condições, prazos, informações adicionais..." />
          </div>

          {/* Resumo — tudo em uma linha só, igual o resumo financeiro de Vendas */}
          <div className="bg-[#1f2937] border-t-2 border-blue-500 border-x border-b border-gray-700 rounded-xl px-3 md:px-5 py-3 md:py-4">
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Resumo</h3>

            <div className="flex items-center gap-x-4 gap-y-2 md:gap-4 flex-wrap justify-between">
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-gray-500 uppercase font-bold">Subtotal</span>
                <span className="text-2xl font-black text-white">{fmtBRL(subtotal)}</span>
              </div>

              <div className="w-px h-7 bg-gray-700 flex-shrink-0" />

              <div className="flex items-center gap-2">
                <span className="text-[10px] text-gray-500 uppercase font-bold">Desconto</span>
                <MoneyInput
                  value={descGlobalRs}
                  onChange={v => { setDescGlobalRs(v); setF('desconto', subtotal > 0 ? Math.min(100, (v / subtotal) * 100) : 0); }}
                  className="w-24 bg-[#111827] border border-gray-700 rounded-lg px-2 py-1 text-white text-base md:text-sm text-right focus:outline-none focus:border-blue-500"
                  placeholder="R$ 0,00"
                />
                <PctInput
                  value={Number(form.desconto ?? 0)}
                  onChange={v => { setF('desconto', v); setDescGlobalRs(subtotal > 0 ? subtotal * (v / 100) : 0); }}
                  className="w-16 bg-[#111827] border border-gray-700 rounded-lg px-2 py-1 text-white text-base md:text-sm text-right focus:outline-none focus:border-blue-500"
                />
                <span className="text-[10px] text-gray-500 font-bold">%</span>
              </div>

              <div className="w-px h-7 bg-gray-700 flex-shrink-0" />

              <div className="flex items-center gap-2">
                <span className="text-[10px] text-gray-500 uppercase font-bold">Total</span>
                <span className="text-2xl font-black text-blue-400">{fmtBRL(totalFinal)}</span>
                {totalFinal > 0 && (
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => arredondarTotal('baixo')} title={`Arredondar para ${fmtBRL(proximoMultiploCinco(totalFinal, 'baixo'))}`}
                      className="text-[10px] text-yellow-400 hover:text-yellow-300 underline">
                      ↓ {fmtBRL(proximoMultiploCinco(totalFinal, 'baixo'))}
                    </button>
                    <button onClick={() => arredondarTotal('cima')} title={`Arredondar para ${fmtBRL(proximoMultiploCinco(totalFinal, 'cima'))}`}
                      className="text-[10px] text-yellow-400 hover:text-yellow-300 underline">
                      ↑ {fmtBRL(proximoMultiploCinco(totalFinal, 'cima'))}
                    </button>
                  </div>
                )}
              </div>

              {!jaConvertido && (
                <>
                  <div className="w-px h-7 bg-gray-700 flex-shrink-0" />
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[10px] text-gray-500 uppercase font-bold">Status</span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {Object.entries(STATUS_ORC).filter(([k]) => k !== 'convertido').map(([k, v]) => (
                        <button key={k} onClick={() => { setF('status', k as any); if (!isNovo && orcId) atualizarStatus({ id: orcId, status: k as StatusOrcamento }); }}
                          className={`px-3.5 py-2 rounded-lg text-xs font-bold border transition-all ${form.status === k ? v.cor : 'border-gray-700 text-gray-500 hover:text-white hover:bg-gray-700/30'}`}>
                          {v.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              <div className="flex items-center gap-2 flex-wrap w-full md:w-auto [&>button]:flex-1 md:[&>button]:flex-none [&>button]:justify-center [&>button]:min-h-10">
              {itens.length > 0 && !jaConvertido && (
                <button onClick={handleConverter} disabled={isConvertendo || isSaving}
                  className="bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white px-5 py-2.5 rounded-xl font-bold text-sm transition-all flex-shrink-0">
                  {isConvertendo ? 'Convertendo...' : 'Converter em Venda'}
                </button>
              )}

              {itens.length > 0 && (
                <button onClick={() => imprimir()}
                  className="flex items-center gap-1.5 bg-gray-700 hover:bg-gray-600 text-gray-200 px-4 py-2.5 rounded-xl font-bold text-sm transition-all flex-shrink-0">
                  <Printer className="w-4 h-4" /> PDF
                </button>
              )}
              {podeVerCustos && itens.length > 0 && (
                <button onClick={() => imprimirComCustos()}
                  className="flex items-center gap-1.5 bg-red-700 hover:bg-red-600 text-white px-4 py-2.5 rounded-xl font-bold text-sm transition-all flex-shrink-0">
                  <Printer className="w-4 h-4" /> PDF com custos
                </button>
              )}

              <button onClick={handleSalvar} disabled={isSaving || !clienteOk}
                className="bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white px-6 py-2.5 rounded-xl font-bold text-sm transition-all flex-shrink-0">
                {isSaving ? 'Salvando...' : 'Salvar Orçamento'}
              </button>
              </div>
            </div>

            {/* Custo Total — soma o custo de cada item (calculado no editor
                de item, gravado em cada linha) — só admin/dono, nunca
                aparece em impressão/mensagem. O toggle que liga/desliga
                isso fica lá em cima, no cabeçalho de Itens do Orçamento. */}
            {podeVerCustos && mostrarCusto && custoTotalOrcamento > 0 && (
              <div className="mt-4 pt-4 border-t border-gray-800">
                <div className="bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2 max-w-xl">
                  <div className="flex justify-between items-center">
                    <span className="text-[10px] font-bold text-red-400 uppercase flex items-center gap-1">
                      🔒 Custo Total (só você vê)
                    </span>
                    <div className="text-right">
                      <p className="text-sm font-black text-red-300">{fmtBRL(custoTotalOrcamento)}</p>
                      {totalFinal > 0 && (
                        <p className="text-[9px] text-gray-500">
                          Margem: {(((totalFinal - custoTotalOrcamento) / totalFinal) * 100).toFixed(1)}%
                        </p>
                      )}
                    </div>
                  </div>

                  <button onClick={() => setVerCustoDetalhado(v => !v)}
                    className="text-[9px] font-bold text-red-400/70 hover:text-red-300 underline mt-1.5">
                    {verCustoDetalhado ? 'Esconder detalhamento' : 'Ver detalhamento do custo'}
                  </button>

                  {verCustoDetalhado && (
                    <div className="mt-2 pt-2 border-t border-red-500/20 space-y-1">
                      {[
                        { label: 'Material / impressão',      valor: resumoCusto.material },
                        { label: 'Estrutura / serralheria',    valor: resumoCusto.estrutura },
                        { label: 'Acabamentos',                valor: resumoCusto.acabamentos },
                        { label: 'Instalação',                 valor: resumoCusto.instalacao },
                        { label: 'Outros itens (m²/folha/produto)', valor: resumoCusto.outros },
                      ].filter(l => l.valor > 0).map(l => (
                        <div key={l.label} className="flex justify-between items-baseline text-[10px]">
                          <span className="text-gray-400">{l.label}</span>
                          <span className="text-gray-300 font-bold">
                            {fmtBRL(l.valor)}
                            <span className="text-gray-600 font-normal ml-1">
                              ({((l.valor / custoTotalOrcamento) * 100).toFixed(0)}%)
                            </span>
                          </span>
                        </div>
                      ))}
                      <p className="text-[9px] font-bold text-gray-500 uppercase pt-2">Por item (o que compõe o custo)</p>
                      <DetalheCustoItens itens={itens as any} />
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
      </div>
    </div>
    </>
  );
}
