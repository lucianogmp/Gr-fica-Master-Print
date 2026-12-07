// src/pages/Vendas/VendaDetalhe.tsx
// Extraído de Vendas.tsx original — tela de criar/editar uma venda.
// Usado por: Vendas/Nova.tsx (criar) e reaproveitado via navegação /vendas/nova/:id (editar)
import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useProdutos } from '../../hooks/useProdutos';
import { prazoEstimadoDias, dataEntregaPrevista } from '../../lib/prazoEntrega';
import { guardarRascunhoVenda, lerRascunhoVenda, limparRascunhoVenda } from '../../lib/rascunhoVenda';
import { registrarRascunho } from '../../lib/rascunhosInatividade';
import { useVendas, useVendaItens } from '../../hooks/useVendas';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import { usePagamentosVenda, recalcularFinanceiroVenda } from '../../hooks/usePagamentosVenda';
import { useLancamentos } from '../../hooks/useLancamentos';
import { useConfiguracoes } from '../../hooks/useConfiguracoes';
import { useProducao } from '../../hooks/useProducao';
import { Venda, VendaItem, StatusVenda, STATUS_VENDA, STATUS_VENDA_SELECIONAVEIS, PagamentoVenda } from '../../types/venda';
import { formatarDescricaoImpressaoPlaca } from '../../lib/placaCalc';
import { Lancamento } from '../../types/financeiro';
import { formatarEnderecoCliente } from '../../types/cliente';
import { useClientes } from '../../hooks/useClientes';
import { ItensEditor, normalizarItem } from '../../components/vendas/ItensEditor';
import { ClienteSelectorVenda } from '../../components/vendas/ClienteSelectorVenda';
import { SolicitanteInput } from '../../components/vendas/SolicitanteInput';
import { VendedorSelector } from '../../components/vendas/VendedorSelector';
import { AutoTextarea } from '../../components/ui/AutoTextarea';
import { PainelFinanceiro, RascunhoParcela, resolverTaxaRascunho } from '../../components/vendas/PainelFinanceiro';
import { useContasBancarias } from '../../hooks/useContasBancarias';
import { GastosVenda } from '../../components/vendas/GastosVenda';
import { DateInput } from '../../components/ui/DateInput';
import { useConfirm } from '../../components/ui/ConfirmModal';
import { useAuth } from '../../hooks/useAuth';
import { useRole } from '../../hooks/useRole';
import {
  ArrowLeft, Save, Package, Settings, Printer, Calendar, AlertTriangle, Check, Download, Eye, Trash2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Modal } from '../../components/ui/Modal';
import { baixarPdfOrcamento, baixarPdfCustos } from '../../components/impressao/baixarPdf';
import { tamanhoDoItem } from '../../lib/fechamentoFornecedor';
import { DocumentoImpressaoData } from '../../components/impressao/DocumentoImpressao';
import { imprimirDocumento } from '../../components/impressao/imprimirDocumento';
import { DEFAULT_LAYOUT_VENDA } from '../../types/layoutImpressao';
import { marcarAlteracoesPendentes, limparAlteracoesPendentes, unsavedChangesGuard } from '../../lib/unsavedChangesGuard';

const IN = "w-full bg-[#111827] border border-gray-700 rounded-lg px-3 py-2.5 text-white text-base md:text-sm focus:outline-none focus:border-blue-500 transition-colors";

const NOVA_VENDA = {
  cliente_nome:    '',
  cliente_id:      null as string | null,
  solicitante:     '',
  status:          'producao' as StatusVenda,
  desconto:        0,
  frete:           0,
  taxa_adicional:  0,
  parcelas:        1,
  juros:           0,
  observacoes:     '',
  consumidor_final: false,
  data_entrega:    '',
  data_venda:      new Date().toISOString().split('T')[0],
  vendedor:        '',
  vendedor_id:     null as string | null,
  palavra_chave:   '',
  tipo:            '',
  valor_total:     0,
  valor_pago:      0,
  forma_pagamento: '',
};

type VendaDetalheProps = {
  /** ID da venda a editar, ou null/'__novo__' para criar uma nova */
  vendaId: string | null;
  /** Rota para voltar ao fechar/salvar (ex: '/vendas/pedidos') */
  rotaVoltar: string;
};

export function VendaDetalhe({ vendaId: vendaIdProp, rotaVoltar }: VendaDetalheProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const { data: produtosCatalogo = [], isFetching: carregandoProdutos } = useProdutos();

  const { data: vendas = [], criar, atualizar, atualizarStatus, deletar, isSaving } = useVendas();
  const { data: clientes = [] } = useClientes();
  const { data: cfg } = useConfiguracoes();
  const { criar: criarOP } = useProducao();
  const { criar: criarLancamento } = useLancamentos();
  const { confirmar, ConfirmModal } = useConfirm();

  const isNovo = !vendaIdProp || vendaIdProp === '__novo__';
  const vendaId = isNovo ? '__novo__' : vendaIdProp;

  // Voltando do cadastro de produto (lápis do item): traz de volta o que estava sendo digitado.
  const [retorno] = useState(() => lerRascunhoVenda(vendaIdProp && vendaIdProp !== '__novo__' ? vendaIdProp : '__novo__'));
  const restauradoRef = useRef(!!retorno);
  const edicaoAplicadaRef = useRef(false);

  const [form, setForm]   = useState({ ...NOVA_VENDA });
  const [itens, setItens] = useState<VendaItem[]>([]);
  const qc = useQueryClient();
  const origemId = (form as any)?.orcamento_origem_id as string | undefined;
  const { data: origemLoja = false } = useQuery({
    queryKey: ['venda-origem-loja', origemId],
    enabled: !!origemId,
    queryFn: async () => {
      const { data } = await supabase.from('orcamentos').select('origem').eq('id', origemId!).maybeSingle();
      return data?.origem === 'loja';
    },
  });
  // Previsão de pagamento já salva (vencimento do lançamento pendente desta venda).
  const { data: vencSalvo, isLoading: carregandoVenc } = useQuery({
    queryKey: ['lancamentos', 'venc-venda', vendaId],
    enabled: !!vendaId && vendaId !== '__novo__',
    queryFn: async () => {
      const { data } = await supabase.from('lancamentos').select('data_vencimento')
        .eq('venda_id', vendaId!).eq('tipo', 'receita').eq('status', 'pendente').limit(1).maybeSingle();
      return (data?.data_vencimento as string | null) ?? null;
    },
  });
  const [pagamentosRascunho, setPagamentosRascunho] = useState<RascunhoParcela[]>([]);
  // A data de pagamento das parcelas "a receber" acompanha a data de entrega (na maioria
  // das vezes o cliente paga na entrega). Só mexe nas parcelas que ainda estão com a data
  // "automática" (hoje ou a entrega anterior) — se a pessoa digitou outra data, respeita.
  const entregaAnteriorRef = useRef<string | null>(null);
  useEffect(() => {
    const nova = form.data_entrega || null;
    const antiga = entregaAnteriorRef.current;
    entregaAnteriorRef.current = nova;
    if (!nova) return;
    const d = new Date();
    const hoje = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    setPagamentosRascunho(prev => {
      let mudou = false;
      const novas = prev.map(r => {
        if (r.status !== 'a_receber') return r;
        const dt = String(r.data_pagamento ?? '').slice(0, 10);
        if (dt === nova || (dt !== hoje && dt !== antiga)) return r;
        mudou = true;
        return { ...r, data_pagamento: nova };
      });
      return mudou ? novas : prev;
    });
  }, [form.data_entrega, pagamentosRascunho.length]);
  const [gastosRascunho, setGastosRascunho] = useState<Lancamento[]>([]);
  // Trava contra clique repetido em Salvar: enquanto a venda e os pagamentos
  // estão sendo gravados, um segundo clique não pode gravar tudo de novo
  // (era o que duplicava/quadruplicava as parcelas).
  const salvandoRef = useRef(false);
  const [salvandoTudo, setSalvandoTudo] = useState(false);
  // Venda nova que já foi criada no banco nesta tela: se algo falhar depois (ex.: pagamento),
  // o próximo clique em Salvar ATUALIZA essa venda em vez de criar outra (evita duplicar).
  const vendaCriadaRef = useRef<{ id: string; numero: any } | null>(null);
  // Número da venda: o formulário não guarda o número (ele vem do banco), então lê direto da venda aberta
  const numeroVenda: number | null = (vendas.find(x => x.id === vendaId)?.numero ?? vendaCriadaRef.current?.numero ?? null) as number | null;
  // Enquanto os dados ainda estão sendo carregados (venda existente: form +
  // itens chegam em momentos diferentes), ignora as mudanças de estado pra
  // não marcar "alterações pendentes" por causa do próprio carregamento.
  const carregandoRef = useRef(true);

  const { data: itensCarregados } = useVendaItens(isNovo ? null : vendaId);
  const {
    data: pagamentos = [],
    registrar: registrarPagamento,
    excluir: excluirPagamento,
    isLoading: carregandoPagamentos,
  } = usePagamentosVenda(vendaId);
  const { data: contas = [] } = useContasBancarias();
  const { user } = useAuth();

  useEffect(() => {
    carregandoRef.current = true;
  }, [vendaId, isNovo]);

  // Sai da tela por qualquer outro caminho (voltar do navegador, trocar de
  // venda) sem passar por fechar()/handleSalvar — garante que o aviso não
  // fique "grudado" pra próxima tela que a pessoa abrir.
  useEffect(() => {
    return () => limparAlteracoesPendentes();
  }, []);

  useEffect(() => {
    if (restauradoRef.current) return;
    if (isNovo) { carregandoRef.current = false; return; }
    // O total gravado no banco é só quantidade × preço; recalcula com o desconto de cada item.
    if (itensCarregados !== undefined) setItens(itensCarregados.map(it => normalizarItem(it)));
    if (itensCarregados !== undefined) carregandoRef.current = false;
  }, [itensCarregados, isNovo, vendaId]);

  // Carrega dados da venda existente — UMA vez por venda. Antes, o formulário inteiro era
  // recarregado do banco toda vez que a lista de vendas mudava (ex.: ao trocar o status), o que
  // apagava o vendedor e qualquer outra edição ainda não salva.
  const formCarregadoRef = useRef<string | null>(null);
  useEffect(() => {
    if (restauradoRef.current) return;
    if (formCarregadoRef.current === vendaId) return;
    if (isNovo) {
      formCarregadoRef.current = vendaId;
      setForm({ ...NOVA_VENDA, data_venda: new Date().toISOString().split('T')[0] });
      setItens([]);
      setPagamentosRascunho([]);
      setGastosRascunho([]);
      return;
    }
    const v = vendas.find(x => x.id === vendaId);
    if (v) {
      formCarregadoRef.current = vendaId;
      setForm({
        cliente_nome:    v.cliente_nome,
        cliente_id:      (v as any).cliente_id ?? null,
        solicitante:     (v as any).solicitante ?? '',
        status:          v.status,
        desconto:        Number(v.desconto ?? 0),
        frete:           Number((v as any).frete ?? 0),
        taxa_adicional:  Number((v as any).taxa_adicional ?? 0),
        parcelas:        Number((v as any).parcelas ?? 1),
        juros:           Number((v as any).juros_parcelas ?? 0),
        observacoes:     v.observacoes ?? '',
        consumidor_final: v.consumidor_final ?? false,
        data_entrega:    v.data_entrega ?? '',
        data_venda:      v.data_venda ?? new Date().toISOString().split('T')[0],
        vendedor:        v.vendedor ?? '',
        vendedor_id:     (v as any).vendedor_id ?? null,
        palavra_chave:   v.palavra_chave ?? '',
        tipo:            v.tipo ?? '',
        valor_total:     Number(v.valor_total ?? v.total ?? 0),
        valor_pago:      Number(v.valor_pago ?? 0),
        forma_pagamento: v.forma_pagamento ?? '',
      });
    }
  }, [vendaId, isNovo, vendas]);

  // Registrar/reabrir pagamento recalcula valores financeiros no banco: só estes campos acompanham o
  // banco depois do carregamento inicial (o resto do formulário fica como está sendo digitado).
  useEffect(() => {
    if (isNovo || formCarregadoRef.current !== vendaId) return;
    const v = vendas.find(x => x.id === vendaId);
    if (!v) return;
    setForm(f => {
      const total = Number(v.valor_total ?? v.total ?? 0);
      const pago = Number(v.valor_pago ?? 0);
      const forma = v.forma_pagamento ?? '';
      return (f.valor_total === total && f.valor_pago === pago && f.forma_pagamento === forma)
        ? f : { ...f, valor_total: total, valor_pago: pago, forma_pagamento: forma };
    });
  }, [vendas]);

  // Previsão de entrega: vem do prazo dos produtos da venda (média dos produtos
  // distintos). Só preenche venda nova e enquanto você não mexer na data à mão.
  const entregaManualRef = useRef(false);
  const [prazoEstimado, setPrazoEstimado] = useState<number | null>(null);
  useEffect(() => {
    if (!isNovo) return;
    const mapa = new Map(produtosCatalogo.map(p => [p.id, p.prazo_entrega_dias] as const));
    const dias = prazoEstimadoDias(itens, mapa);
    setPrazoEstimado(dias);
    if (entregaManualRef.current || restauradoRef.current) return;
    setForm(f => {
      const novaData = dias ? dataEntregaPrevista(dias) : '';
      return f.data_entrega === novaData ? f : { ...f, data_entrega: novaData };
    });
  }, [isNovo, itens, produtosCatalogo]);

  useEffect(() => {
    if (restauradoRef.current) return;
    if (isNovo && cfg) {
      setForm(f => ({
        ...f,
        frete:          cfg.venda_frete_padrao ?? 0,
        taxa_adicional: cfg.venda_taxa_adicional_padrao ?? 0,
        parcelas:       1,
        juros:          cfg.venda_juros_parcela ?? 0,
      }));
    }
  }, [isNovo, cfg]);

  // Vendedor = quem está logado, automaticamente, em toda venda nova (pode trocar à vontade; o que
  // você escolher fica). Roda depois dos efeitos que montam o formulário, senão o reset o apagava, e
  // só uma vez, pra não sobrescrever o que for digitado.
  const vendedorPadraoAplicadoRef = useRef(false);
  useEffect(() => {
    if (!isNovo || !user || restauradoRef.current || vendedorPadraoAplicadoRef.current) return;
    vendedorPadraoAplicadoRef.current = true;
    setForm(f => (f.vendedor_id || f.vendedor?.trim()) ? f : { ...f, vendedor: user.name, vendedor_id: user.id });
  }, [isNovo, user]);

  // Se a sessão expirar por inatividade com a venda suja, ela é guardada pra recuperar depois.
  const instantaneoRef = useRef<any>(null);
  instantaneoRef.current = { vendaId, form, itens, pagamentosRascunho, gastosRascunho };
  useEffect(() => registrarRascunho('venda', () => {
    if (!unsavedChangesGuard.mensagem) return null;
    const d = instantaneoRef.current;
    return { chave: d.vendaId, rotulo: `${d.vendaId === '__novo__' ? 'Nova venda' : 'Venda'}${d.form?.cliente_nome ? ' — ' + d.form.cliente_nome : ''}`, dados: d };
  }), []);

  // Aplica o rascunho guardado antes de abrir o produto (roda por último na montagem, pra valer sobre os demais).
  useEffect(() => {
    if (!retorno) return;
    setForm(retorno.form);
    setItens(retorno.itens);
    setPagamentosRascunho(retorno.pagamentosRascunho ?? []);
    setGastosRascunho(retorno.gastosRascunho ?? []);
    carregandoRef.current = false;
    marcarAlteracoesPendentes('Você tem alterações não salvas nessa venda. Sair mesmo assim?');
    if (!retorno.edicao) limparRascunhoVenda();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // O item cujo produto foi editado puxa o nome/preço novos do cadastro — só o que de fato mudou lá,
  // pra não desfazer um preço ou nome que você ajustou à mão nesta venda.
  useEffect(() => {
    const ed = retorno?.edicao;
    if (!ed || edicaoAplicadaRef.current || carregandoProdutos || produtosCatalogo.length === 0) return;
    edicaoAplicadaRef.current = true;
    limparRascunhoVenda();
    const prod = produtosCatalogo.find(p => p.id === ed.produtoId);
    if (!prod) return;
    setItens(prev => prev.map((it, i) => {
      if (i !== ed.indice || it.produto_id !== prod.id) return it;
      const novoPreco = Number(prod.preco_venda ?? 0);
      const mudouPreco = Math.abs(novoPreco - ed.precoAntes) > 0.0001;
      const mudouNome = prod.nome !== ed.nomeAntes && it.descricao === ed.nomeAntes;
      if (!mudouPreco && !mudouNome) return it;
      return normalizarItem({
        ...it,
        descricao: mudouNome ? prod.nome : it.descricao,
        preco_unitario: mudouPreco ? novoPreco : it.preco_unitario,
      });
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [carregandoProdutos, produtosCatalogo]);

  function handleEditarProduto(indice: number) {
    const it = itens[indice];
    if (!it?.produto_id) return;
    guardarRascunhoVenda({
      vendaId, form, itens, pagamentosRascunho, gastosRascunho,
      edicao: {
        indice, produtoId: it.produto_id, nomeAntes: it.descricao,
        precoAntes: Number(produtosCatalogo.find(p => p.id === it.produto_id)?.preco_venda ?? it.preco_unitario),
      },
    });
    limparAlteracoesPendentes(); // não é "sair sem salvar": o rascunho volta junto
    const voltar = location.pathname + location.search;
    navigate(`/produtos/catalogo?editar=${encodeURIComponent(it.produto_id)}&retorno=${encodeURIComponent(voltar)}`);
  }

  // Criar produto novo a partir da venda: guarda a venda inteira e abre o cadastro; ao salvar
  // (ou fechar) o cadastro, volta pra cá com tudo no lugar.
  function handleCriarProduto() {
    guardarRascunhoVenda({ vendaId, form, itens, pagamentosRascunho, gastosRascunho } as any);
    limparAlteracoesPendentes();
    const voltar = location.pathname + location.search;
    navigate(`/produtos/catalogo?novo=1&retorno=${encodeURIComponent(voltar)}`);
  }

  async function excluirVenda() {
    if (!vendaId || vendaId === '__novo__') return;
    const nome = form.cliente_nome || 'este cliente';
    const num = numeroVenda ? ` #${numeroVenda}` : '';
    if (!(await confirmar(`Excluir a venda${num} de "${nome}"? Os pagamentos e lançamentos ligados a ela também serão removidos. Esta ação não pode ser desfeita.`, 'Excluir venda'))) return;
    limparAlteracoesPendentes();
    deletar(vendaId, { onSuccess: () => navigate(rotaVoltar) });
  }

  function fechar() {
    limparAlteracoesPendentes();
    navigate(rotaVoltar);
  }

  // ESC fecha a venda. Com alterações não salvas, pergunta: salvar e fechar / fechar sem salvar / continuar aqui.
  const [perguntaSair, setPerguntaSair] = useState(false);
  const escRef = useRef<() => void>(() => {});
  escRef.current = () => {
    if (perguntaSair) { setPerguntaSair(false); return; } // ESC de novo = Cancelar (continua na venda)
    if (posSalvar) return;
    if (unsavedChangesGuard.mensagem) setPerguntaSair(true);
    else fechar();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Já tem um modal/editor/lista aberto na frente: o ESC é dele, não da venda.
      // (o diálogo de saída tem data-sair-venda e fica de fora desta checagem)
      const overlays = Array.from(document.querySelectorAll('.fixed.inset-0')).filter(el => !el.hasAttribute('data-sair-venda'));
      if (overlays.length > 0) return;
      const t = e.target as HTMLElement | null;
      if (t && t.closest('[role="listbox"], [aria-expanded="true"]')) return;
      escRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Reabrir uma parcela já travada (paga e salva): remove o pagamento de
  // verdade (desfaz os efeitos financeiros — conta, taxa, lançamento, igual
  // já acontece ao excluir) e devolve os mesmos dados como uma parcela
  // editável, voltando a "A receber": se está sendo editado, o valor pode não ter
  // sido recebido de fato. Só vale como recebido de novo quando for marcado e a venda salva.
  async function handleReabrirPagamento(pagamento: PagamentoVenda) {
    if (!vendaId) return;
    const ok = await confirmar(
      `Para editar este lançamento é necessário reabri-lo: o recebimento será desfeito (conta, taxa e lançamento) e ele volta para "A receber" até você marcar "Recebido" de novo e salvar. Reabrir este financeiro (código ${pagamento.id.slice(0, 8)})?`,
      'Reabrir lançamento'
    );
    if (!ok) return;
    await excluirPagamento(pagamento.id, vendaId);
    const { created_at: _createdAt, ...dadosPagamento } = pagamento;
    setPagamentosRascunho(prev => [...prev, { ...dadosPagamento, status: 'a_receber' }]);
    marcarAlteracoesPendentes('Você tem alterações não salvas nessa venda. Sair mesmo assim?');
  }

  function setF(f: keyof typeof NOVA_VENDA, v: any) {
    setForm(p => ({ ...p, [f]: v }));
    if (!carregandoRef.current) {
      marcarAlteracoesPendentes('Você tem alterações não salvas nessa venda. Sair mesmo assim?');
    }
  }

  function toggleConsumidorFinal(marcado: boolean) {
    setF('consumidor_final', marcado);
    if (marcado) { setF('cliente_nome', 'Cliente sem cadastro'); setF('cliente_id', null); }
    else { setF('cliente_nome', ''); setF('cliente_id', null); }
  }

  // Cálculos financeiros
  const subtotal        = itens.reduce((s, i) => s + Number(i.total), 0);
  const descontoValor   = subtotal * (form.desconto / 100);
  const subtotalDescont = subtotal - descontoValor;
  const totalSemJuros   = subtotalDescont + Number(form.frete || 0) + Number(form.taxa_adicional || 0);
  const totalFinal      = totalSemJuros; // A taxa é da maquininha e não repassada ao cliente

  async function handleMudarStatus(novoStatus: StatusVenda) {
    setF('status', novoStatus);
    // Marcou como entregue: a data de entrega passa a ser o dia em que foi marcada.
    let dataEntregaHoje: string | undefined;
    if (novoStatus === 'entregue') {
      const d = new Date();
      dataEntregaHoje = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      entregaManualRef.current = true;
      setF('data_entrega', dataEntregaHoje);
    }
    if (vendaId && vendaId !== '__novo__') {
      atualizarStatus({ id: vendaId, status: novoStatus, data_entrega: dataEntregaHoje });

      if (novoStatus === 'producao') {
        try {
          const venda = vendas.find(v => v.id === vendaId);
          if (venda) {
            await criarOP({
              titulo:       venda.tipo?.trim() || 'Sem título',
              descricao:    venda.observacoes ?? null,
              etapa:        'fila',
              prioridade:   'normal',
              responsavel:  null,
              data_entrega: venda.data_entrega ?? null,
              venda_id:     venda.id,
            } as any);
          }
        } catch (e) {
          console.warn('Aviso: falha ao criar OP automática', e);
        }
      }
    }
  }

  // Popup "Venda salva!": guarda uma cópia do documento exatamente como foi salvo.
  const [posSalvar, setPosSalvar] = useState<{ id: string; doc: DocumentoImpressaoData } | null>(null);

  // Criar/editar produto só pra quem tem acesso ao Catálogo nas permissões.
  const { pode, podeVerCustos, isVendedor, isAdmin } = useRole();
  const podeProdutos = pode('/produtos/catalogo');

  const layoutVenda = { ...DEFAULT_LAYOUT_VENDA, ...(cfg?.layout_impressao_venda ?? {}) };

  const clienteSelecionado = clientes.find(c => c.id === form.cliente_id);

  const docImpressaoVenda: DocumentoImpressaoData = {
    tipo: 'venda',
    numero: numeroVenda ?? null,
    data: form.data_venda ?? null,
    dataEntrega: form.data_entrega ?? null,
    clienteNome: form.cliente_nome,
    solicitante: form.solicitante || null,
    clienteTelefone: clienteSelecionado?.telefone ?? null,
    clienteEmail: clienteSelecionado?.email ?? null,
    clienteEndereco: formatarEnderecoCliente(clienteSelecionado) || null,
    itens: itens.map(i => ({
      descricao: formatarDescricaoImpressaoPlaca(i.descricao, i.detalhe_placa, i.obs),
      quantidade: Number(i.quantidade),
      unidade: i.unidade ?? 'un',
      precoUnitario: Number(i.preco_unitario),
      desconto: Number(i.desconto ?? 0), descontoValor: (i as any).desconto_valor != null ? Number((i as any).desconto_valor) : null,
      total: Number(i.total),
    })),
    subtotal,
    descontoGlobalPct: form.desconto,
    total: totalFinal,
    valorPago: form.valor_pago,
    taxaMaquininha: (pagamentos ?? []).reduce((s, p: any) => { const t = Number(p.juros_pct ?? 0); return s + (t > 0 ? Math.round(Number(p.valor) * t) / 100 : 0); }, 0),
    formaPagamento: form.forma_pagamento,
    observacoes: form.observacoes,
  };

  // Venda só salva com cliente cadastrado (vinculado) ou marcada como "Cliente sem cadastro".
  const clienteOk = !!form.consumidor_final || !!form.cliente_id;
  async function handleSalvar(fecharDepois = false) {
    if (!clienteOk) {
      toast.error('Escolha um cliente cadastrado, cadastre um novo ou marque "Cliente sem cadastro".');
      return;
    }
    if (salvandoRef.current) return;
    salvandoRef.current = true;
    setSalvandoTudo(true);
    try {
      await salvarVenda(fecharDepois);
    } finally {
      salvandoRef.current = false;
      setSalvandoTudo(false);
    }
  }

  async function salvarVenda(fecharDepois = false) {
    const payload = {
      cliente_nome:    form.cliente_nome,
      cliente_id:      form.cliente_id,
      solicitante:     form.solicitante?.trim() || null,
      status:          form.status,
      desconto:        form.desconto,
      frete:           form.frete,
      taxa_adicional:  form.taxa_adicional,
      parcelas:        form.parcelas,
      juros_parcelas:  form.juros,
      observacoes:     form.observacoes,
      consumidor_final: form.consumidor_final,
      data_entrega:    form.data_entrega || null,
      data_venda:      form.data_venda,
      vendedor:        form.vendedor,
      vendedor_id:     form.vendedor_id,
      palavra_chave:   form.palavra_chave,
      tipo:            form.tipo,
      valor_total:     pagamentos.length > 0 ? (form.valor_total || totalFinal) : totalFinal,
      valor_pago:      form.valor_pago,
      forma_pagamento: form.forma_pagamento,
      // Total bruto atual (sem taxa de maquininha). O financeiro recalcula em cima dele —
      // antes ficava o valor antigo e o lançamento não acompanhava edição de itens/desconto.
      valor_original:  totalFinal,
    };

    // Só parcelas marcadas como "Recebido" viram pagamento de verdade (com
    // todos os efeitos financeiros — conta, taxa, lançamento). Parcela ainda
    // "A receber" não é salva em lugar nenhum: da próxima vez que a venda for
    // aberta, o valor que falta é recalculado sozinho e uma parcela nova
    // aparece automaticamente pra cobrir a diferença.
    // O id da parcela segue junto: se o mesmo pagamento chegar duas vezes ao
    // banco, ele é reconhecido e não é lançado de novo. A taxa da maquininha é
    // garantida aqui também (parcela sem taxa gravada usa a da configuração).
    const parcelasParaCommitar = pagamentosRascunho
      .filter(p => p.status === 'recebido')
      .map(p => ({ ...p, juros_pct: resolverTaxaRascunho(p, cfg) || null }));

    // Vendedor: a conta de destino é definida pela configuração (ele não escolhe). Se a parcela
    // ficou sem conta (ex.: a tela recriou a linha), resolve aqui pelo mesmo critério da tela.
    if (isVendedor) {
      for (const p of parcelasParaCommitar) {
        if (p.conta_id || !p.forma_pagamento) continue;
        const { data } = await supabase.rpc('obter_conta_padrao_pagamento', { p_forma: p.forma_pagamento });
        const reg: any = Array.isArray(data) ? data[0] : data;
        if (reg?.conta_id) p.conta_id = reg.conta_id;
      }
    }

    let idSalvo: string | null = vendaId ?? null;
    let numeroSalvo: any = numeroVenda ?? null;
    if (isNovo && vendaCriadaRef.current) {
      // Segunda tentativa de uma venda nova que já foi criada: só atualiza e completa pagamentos.
      const { id: idJa, numero: numJa } = vendaCriadaRef.current;
      idSalvo = idJa; numeroSalvo = numJa ?? numeroSalvo;
      await atualizar({ id: idJa, payload: payload as any, itens });
      for (const pag of parcelasParaCommitar) {
        const { status: _status, ...pagamento } = pag;
        await registrarPagamento({ ...pagamento, venda_id: idJa });
      }
      for (const gasto of gastosRascunho) {
        const { id: _id, created_at: _createdAt, ...lancamento } = gasto;
        await criarLancamento({ ...lancamento, venda_id: idJa });
      }
    } else if (isNovo) {
      const vendaCriada = await criar({ venda: payload as any, itens });
      vendaCriadaRef.current = { id: vendaCriada.id, numero: (vendaCriada as any).numero ?? null };
      idSalvo = vendaCriada.id;
      numeroSalvo = (vendaCriada as any).numero ?? numeroSalvo;
      for (const pag of parcelasParaCommitar) {
        const { status: _status, ...pagamento } = pag;
        await registrarPagamento({
          ...pagamento,
          venda_id: vendaCriada.id,
        });
      }
      for (const gasto of gastosRascunho) {
        const { id: _id, created_at: _createdAt, ...lancamento } = gasto;
        await criarLancamento({
          ...lancamento,
          venda_id: vendaCriada.id,
        });
      }
    } else if (vendaId) {
      await atualizar({ id: vendaId, payload: payload as any, itens });
      for (const pag of parcelasParaCommitar) {
        const { status: _status, ...pagamento } = pag;
        await registrarPagamento({
          ...pagamento,
          venda_id: vendaId,
        });
      }
      // Editou itens/desconto/frete numa venda que já tem pagamento? Reconcilia o
      // lançamento (pendente ↔ pago e valor) com o que está realmente pago.
      const { count } = await supabase.from('pagamentos_venda').select('id', { count: 'exact', head: true }).eq('venda_id', vendaId);
      if ((count ?? 0) > 0) {
        await recalcularFinanceiroVenda(vendaId);
        qc.invalidateQueries({ queryKey: ['vendas'] });
        qc.invalidateQueries({ queryKey: ['lancamentos'] });
      }
    }
    // Data prevista de pagamento (parcela "a receber"): grava no vencimento do lançamento
    // pendente. Antes essa data só existia na tela e voltava ao padrão ao reabrir a venda,
    // deixando o lançamento "atrasado" mesmo depois de ajustada.
    const previstas = pagamentosRascunho.filter(p => p.status === 'a_receber' && Number(p.valor) > 0.01 && p.data_pagamento).map(p => p.data_pagamento).sort();
    if (idSalvo && previstas.length > 0) {
      await supabase.from('lancamentos').update({ data_vencimento: previstas[0] })
        .eq('venda_id', idSalvo).eq('tipo', 'receita').eq('status', 'pendente');
    }
    qc.invalidateQueries({ queryKey: ['lancamentos'] });
    setPagamentosRascunho([]);
    if (idSalvo && fecharDepois) {
      // Salvar vindo do ESC: salva e fecha a venda, sem passar pelas ações pós-salvar.
      fechar();
    } else if (idSalvo) {
      // Em vez de sair direto: mostra as ações da venda recém-salva (imprimir, PDF, abrir).
      limparAlteracoesPendentes();
      setPosSalvar({ id: idSalvo, doc: { ...docImpressaoVenda, numero: numeroSalvo, valorPago: form.valor_pago } });
    } else {
      fechar();
    }
  }

  // Igual ao popup de orçamento: fecha sozinho depois de 1 minuto parado na tela.
  useEffect(() => {
    if (!posSalvar) return;
    const timer = setTimeout(() => fechar(), 60_000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posSalvar]);

  // PDF interno de custos da venda (só quem tem a permissão de custos — dono/admin).
  function baixarCustosVenda() {
    if (!podeVerCustos) return;
    const itensCusto = itens.map(i => {
      const tam = i.detalhe_placa ? null : tamanhoDoItem(i);
      const porM2 = !!tam && tam.areaTotal != null && !(i.unidade ?? '').toLowerCase().startsWith('m') && !!i.obs;
      return {
        produto_id: i.produto_id ?? null, descricao: i.descricao, tipo_calculo: (i.detalhe_placa ? 'placa' : 'livre') as any,
        quantidade: Number(i.quantidade), custo_unitario: (i as any).custo_unitario ?? null,
        preco_unitario: Number(i.preco_unitario), total: Number(i.total),
        desconto: Number(i.desconto ?? 0), descontoValor: (i as any).desconto_valor != null ? Number((i as any).desconto_valor) : null, desconto_valor: i.desconto_valor ?? null,
        area_m2: i.area_m2 ?? null, // custo_unitario do item da venda já é por peça
        detalhe_placa: i.detalhe_placa ?? null,
        tamanho_texto: tamanhoDoItem(i).texto, area_total_m2: i.detalhe_placa ? null : tamanhoDoItem(i).areaTotal,
      };
    });
    const id = toast.loading('Gerando PDF...');
    baixarPdfCustos(cfg ?? {}, {
      numero: numeroVenda ?? null, data: form.data_venda ?? null, clienteNome: form.cliente_nome,
      titulo: form.tipo ?? null, itens: itensCusto as any, descontoPct: Number(form.desconto ?? 0), observacoes: form.observacoes,
    })
      .then(() => toast.success('PDF baixado!', { id }))
      .catch(e => { console.error(e); toast.error('Não foi possível gerar o PDF.', { id }); });
  }

  function baixarPdfVenda(doc: DocumentoImpressaoData) {
    const id = toast.loading('Gerando PDF...');
    baixarPdfOrcamento(layoutVenda, cfg ?? {}, doc)
      .then(() => toast.success('PDF baixado!', { id }))
      .catch(e => { console.error(e); toast.error('Não foi possível gerar o PDF.', { id }); });
  }

  return (
    <>
      <ConfirmModal />
      {posSalvar && (
        <Modal
          open={true}
          onClose={fechar}
          title={<span className="flex items-center gap-1.5"><Check className="w-4 h-4 text-green-400" /> Venda salva!{posSalvar.doc.numero ? ` #${posSalvar.doc.numero}` : ''}</span>}
          maxWidth="420px"
          actions={
            <button onClick={fechar}
              className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg text-sm font-medium transition-all">
              Fechar
            </button>
          }
        >
          <div className="space-y-2">
            <button onClick={() => imprimirDocumento(layoutVenda, cfg ?? {}, posSalvar.doc)}
              className="w-full flex items-center gap-2 justify-center bg-gray-700 hover:bg-gray-600 text-gray-200 px-4 py-3 rounded-xl font-bold text-sm transition-all">
              <Printer className="w-4 h-4" /> Imprimir
            </button>
            <button onClick={() => baixarPdfVenda(posSalvar.doc)}
              className="w-full flex items-center gap-2 justify-center bg-gray-700 hover:bg-gray-600 text-gray-200 px-4 py-3 rounded-xl font-bold text-sm transition-all">
              <Download className="w-4 h-4" /> Baixar PDF
            </button>
            <button onClick={() => { const id = posSalvar.id; setPosSalvar(null); navigate(`/vendas/nova/${id}`, { replace: true }); }}
              className="w-full flex items-center gap-2 justify-center bg-blue-600 hover:bg-blue-500 text-white px-4 py-3 rounded-xl font-bold text-sm transition-all">
              <Eye className="w-4 h-4" /> Abrir / Editar venda
            </button>
          </div>
        </Modal>
      )}
      {perguntaSair && (
        <div data-sair-venda className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onMouseDown={e => { if (e.target === e.currentTarget) setPerguntaSair(false); }}>
          <div className="bg-[#1f2937] border border-gray-700 rounded-2xl shadow-2xl w-full max-w-sm p-5 space-y-4">
            <div>
              <h3 className="text-base font-black text-white">Salvar as alterações?</h3>
              <p className="text-sm text-gray-400 mt-1">Você fez alterações nesta venda que ainda não foram salvas.</p>
            </div>
            <div className="flex flex-col gap-2">
              <button autoFocus onClick={() => { setPerguntaSair(false); handleSalvar(true); }}
                className="w-full bg-green-600 hover:bg-green-500 text-white px-4 py-2.5 rounded-xl font-bold text-sm flex items-center justify-center gap-2">
                <Save className="w-4 h-4" /> Salvar e fechar
              </button>
              <button onClick={() => { setPerguntaSair(false); fechar(); }}
                className="w-full bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/30 px-4 py-2.5 rounded-xl font-bold text-sm">
                Fechar sem salvar
              </button>
              <button onClick={() => setPerguntaSair(false)}
                className="w-full bg-gray-700 hover:bg-gray-600 text-gray-200 px-4 py-2.5 rounded-xl font-bold text-sm">
                Cancelar (continuar na venda)
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="p-3 md:p-6 space-y-3 md:space-y-6">
        {/* Header */}
        <div className="flex items-center gap-3 md:gap-4 flex-wrap">
          <button onClick={fechar}
            className="text-gray-400 hover:text-white bg-gray-800 hover:bg-gray-700 w-9 h-9 rounded-lg flex items-center justify-center transition-all flex-shrink-0">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex-1 min-w-0 basis-[10rem]">
            <h1 className="text-xl font-black text-white truncate">
              {isNovo
                ? 'Nova Venda'
                : `Venda ${numeroVenda ? `#${numeroVenda}` : ''} — ${form.cliente_nome || 'Editar'}`}
            </h1>
            <p className="text-gray-500 text-sm">
              {isNovo ? 'Preencha os dados e salve' : 'Edite e salve as alterações'}
              {!isNovo && (form as any).orcamento_origem_id && (
                <button type="button"
                  onClick={() => navigate(`${origemLoja ? '/loja-virtual' : '/orcamentos'}?abrir=${(form as any).orcamento_origem_id}`)}
                  className="ml-2 text-purple-300 hover:text-purple-200 underline text-xs font-bold">
                  {origemLoja ? 'Veio da loja virtual (pedido' : 'Veio do orçamento'} #{(form as any).orcamento_origem_numero ?? ''}{origemLoja ? ')' : ''} — abrir
                </button>
              )}
            </p>
          </div>
          <button
            onClick={() => handleSalvar()}
            disabled={isSaving || salvandoTudo || !clienteOk}
            title={!clienteOk ? 'Escolha ou cadastre o cliente (ou marque Cliente sem cadastro)' : undefined}
            className="ml-auto bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white px-5 py-2 rounded-xl font-bold text-sm transition-all flex items-center gap-2 min-h-9"
          >
            <Save className="w-4 h-4" /> {(isSaving || salvandoTudo) ? 'Salvando...' : 'Salvar'}
          </button>
        </div>

        <div className="space-y-3 md:space-y-5">

          {/* ── Linha 1: Dados da Venda + Status ── */}
          <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 md:p-4">
            <div className="flex flex-col sm:flex-row gap-3 md:gap-4">
              <div className="flex-1 min-w-0 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 md:gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10px] font-bold text-gray-500 uppercase">Cliente</label>
                      <label className="flex items-center gap-1 text-[10px] text-gray-500 cursor-pointer hover:text-gray-300">
                        <input type="checkbox" checked={form.consumidor_final}
                          onChange={e => toggleConsumidorFinal(e.target.checked)}
                          className="accent-blue-600 w-3 h-3" />
                        Cliente sem cadastro
                      </label>
                    </div>
                    {form.consumidor_final ? (
                      <div className="bg-[#111827] border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-gray-500 italic">
                        Cliente sem cadastro — sem cliente identificado
                      </div>
                    ) : (
                      <ClienteSelectorVenda
                        hideLabel
                        value={form.cliente_nome}
                        clienteId={form.cliente_id}
                        onChange={(nome, id) => { setF('cliente_nome', nome); if ((id ?? null) !== form.cliente_id) setF('solicitante', ''); setF('cliente_id', id ?? null); }}
                        onSolicitante={n => setF('solicitante', n)}
                      />
                    )}
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">Solicitante</label>
                    {form.consumidor_final ? (
                      <div className="bg-[#111827] border border-gray-700 rounded-lg px-3 py-2.5 text-sm text-gray-600 italic">—</div>
                    ) : (
                      <SolicitanteInput hideLabel value={form.solicitante} clienteId={form.cliente_id} onChange={n => setF('solicitante', n)}
                        onPessoa={p => { setF('cliente_nome', p.empresaNome); setF('cliente_id', p.empresaId); setF('solicitante', p.nome); }} />
                    )}
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">Vendedor</label>
                    <VendedorSelector
                      hideLabel
                      value={form.vendedor}
                      vendedorId={form.vendedor_id}
                      onChange={(nome, id) => { setF('vendedor', nome); setF('vendedor_id', id ?? null); }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:flex sm:items-end gap-3">
                  <div className="sm:w-40 sm:flex-shrink-0">
                    <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">Data da Venda</label>
                    <DateInput value={form.data_venda}
                      onChange={v => setF('data_venda', v)} className={IN} />
                  </div>
                  <div className="sm:w-40 sm:flex-shrink-0">
                    <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1 flex items-center gap-1">
                      <Calendar className="w-3 h-3" /> Entrega
                      {isNovo && prazoEstimado && (
                        <span className="text-[9px] text-blue-400 font-normal">(previsão {prazoEstimado}d)</span>
                      )}
                    </label>
                    <DateInput value={form.data_entrega}
                      onChange={v => { entregaManualRef.current = true; setF('data_entrega', v); }} className={IN} />
                  </div>
                  <div className="col-span-2 sm:col-span-1 sm:flex-1 min-w-0">
                    <label className="text-[10px] font-bold text-gray-500 uppercase block mb-1">Título</label>
                    <input value={form.tipo ?? ''}
                      onChange={e => setF('tipo', e.target.value)}
                      className={IN} placeholder="Ex: Fachada, Cardápio..." />
                  </div>
                </div>
              </div>

              <div className="hidden sm:block w-px bg-gray-700/60 flex-shrink-0" />
              <div className="sm:hidden h-px bg-gray-700/60" />

              <div className="w-full sm:w-44 flex-shrink-0 flex flex-col">
                <p className="text-[10px] font-bold text-gray-500 uppercase mb-2 flex items-center gap-1">
                  <Settings className="w-3 h-3" /> Status
                </p>
                <div className="grid grid-cols-2 gap-1 sm:block sm:space-y-1 flex-1">
                  {STATUS_VENDA_SELECIONAVEIS.map(k => {
                    const v = STATUS_VENDA[k];
                    return (
                    <button
                      key={k}
                      onClick={() => handleMudarStatus(k as StatusVenda)}
                      className={`w-full text-left px-2.5 py-2 sm:py-1.5 rounded-lg text-[11px] font-bold border transition-all flex items-center justify-between ${
                        form.status === k
                          ? v.cor + ' opacity-100'
                          : 'border-gray-700 text-gray-500 hover:text-white hover:bg-gray-700/30'
                      }`}
                    >
                      {v.label}
                      {k === 'producao' && (
                        <span className="text-[8px] text-yellow-400 font-normal">OP auto</span>
                      )}
                    </button>
                  );})}
                </div>
                {form.status === 'producao' && !isNovo && (
                  <div className="mt-2 flex items-start gap-1.5 bg-yellow-500/10 border border-yellow-500/20 rounded-lg p-2">
                    <AlertTriangle className="w-3 h-3 text-yellow-400 flex-shrink-0 mt-0.5" />
                    <p className="text-[9px] text-yellow-300">Verifique a OP criada automaticamente.</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ── Linha 2: Itens da Venda ── */}
          <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 md:p-5">
            <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3 md:mb-4 flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5" /> Itens da Venda
            </h3>
            <ItensEditor itens={itens} onEditarProduto={podeProdutos ? handleEditarProduto : undefined} onCriarProduto={podeProdutos ? handleCriarProduto : undefined} onChange={novosItens => {
              setItens(novosItens);
              if (!carregandoRef.current) {
                marcarAlteracoesPendentes('Você tem alterações não salvas nessa venda. Sair mesmo assim?');
              }
            }} />
          </div>

          {/* ── Observações: quadro próprio, largo e alto, logo antes do Resumo Financeiro ── */}
          <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 md:p-4">
            <label className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-2">Observações</label>
            <AutoTextarea minRows={4} value={form.observacoes ?? ''}
              onChange={v => setF('observacoes', v)}
              className={IN + ' min-h-[7rem]'}
              placeholder="Observações para o cliente, instrução de entrega..." />
          </div>

          {/* ── Gastos da venda: só dono/administrador vê e lança (vendedor não enxerga) ── */}
          {isAdmin && (
          <GastosVenda
            vendaId={vendaId}
            clienteNome={form.cliente_nome}
            itens={itens}
            gastosRascunho={gastosRascunho}
            onAdicionarRascunho={gasto => {
              setGastosRascunho(prev => [
                ...prev,
                { ...gasto, id: crypto.randomUUID(), created_at: new Date().toISOString() } as Lancamento,
              ]);
              marcarAlteracoesPendentes('Você tem alterações não salvas nessa venda. Sair mesmo assim?');
            }}
            onEditarRascunho={(id, dados) => {
              setGastosRascunho(prev => prev.map(g => g.id === id ? ({ ...g, ...dados } as Lancamento) : g));
              marcarAlteracoesPendentes('Você tem alterações não salvas nessa venda. Sair mesmo assim?');
            }}
            onExcluirRascunho={id => {
              setGastosRascunho(prev => prev.filter(g => g.id !== id));
              marcarAlteracoesPendentes('Você tem alterações não salvas nessa venda. Sair mesmo assim?');
            }}
          />
          )}

          {/* ── Linha 3: Resumo Financeiro (fica DEPOIS de Gastos; o resumo não
              desconta o gasto da venda, ele é só o custo, calculado à parte) ── */}
          <PainelFinanceiro
            subtotal={subtotal}
            desconto={form.desconto}
            frete={form.frete}
            taxaAdicional={form.taxa_adicional}
            formaPagamento={form.forma_pagamento}
            pagamentos={pagamentos}
            rascunhos={pagamentosRascunho}
            cfg={cfg}
            vendaId={vendaId}
            contas={contas}
            onDescontoChange={v => setF('desconto', v)}
            onFreteChange={v => setF('frete', v)}
            onTaxaChange={v => setF('taxa_adicional', v)}
            onRascunhosChange={novos => {
              setPagamentosRascunho(novos);
              if (!carregandoRef.current) {
                marcarAlteracoesPendentes('Você tem alterações não salvas nessa venda. Sair mesmo assim?');
              }
            }}
            onReabrirPagamento={handleReabrirPagamento}
            carregandoPagamentos={carregandoPagamentos || (!isNovo && carregandoVenc)}
            vencimentoPadrao={vencSalvo ?? (form.data_entrega || undefined)}
            isSalvando={isSaving}
          />

          {/* Ações logo abaixo do pagamento — é onde a pessoa termina de lançar */}
          <div className="flex gap-2 flex-wrap justify-end [&>button]:flex-1 sm:[&>button]:flex-none [&>button]:justify-center [&>button]:min-h-10">
            {!isNovo && (
              <button
                onClick={() => imprimirDocumento(layoutVenda, cfg ?? {}, docImpressaoVenda)}
                className="bg-gray-700 hover:bg-gray-600 text-gray-300 px-4 py-2.5 rounded-xl font-bold text-sm transition-all flex items-center gap-2"
              >
                <Printer className="w-4 h-4" /> Imprimir
              </button>
            )}
            {!isNovo && podeVerCustos && (
              <button
                onClick={baixarCustosVenda}
                className="bg-gray-700 hover:bg-gray-600 text-gray-300 px-4 py-2.5 rounded-xl font-bold text-sm transition-all flex items-center gap-2"
              >
                <Download className="w-4 h-4" /> PDF de custos
              </button>
            )}
            {!isNovo && (
              <button
                onClick={excluirVenda}
                className="bg-red-500/15 hover:bg-red-500/25 text-red-400 border border-red-500/30 px-4 py-2.5 rounded-xl font-bold text-sm transition-all flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" /> Excluir
              </button>
            )}
            <button
              onClick={() => handleSalvar()}
              disabled={isSaving || salvandoTudo || !clienteOk}
              title={!clienteOk ? 'Escolha ou cadastre o cliente (ou marque Cliente sem cadastro)' : undefined}
              className="bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white px-6 py-2.5 rounded-xl font-bold text-sm transition-all flex items-center gap-2"
            >
              <Save className="w-4 h-4" /> {(isSaving || salvandoTudo) ? 'Salvando...' : 'Salvar'}
            </button>
          </div>

        </div>
      </div>
    </>
  );
}
