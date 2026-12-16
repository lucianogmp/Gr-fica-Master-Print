import { usePersistente } from '../hooks/usePersistente';
import { AutoTextarea } from '../components/ui/AutoTextarea';
import { useState, useMemo, useEffect, useRef } from 'react';
import { ModalMP } from '../components/estoque/ModalMP';
import { useSearchParams, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useRole } from '../hooks/useRole';
import { registrarRascunho, lerRascunho, limparRascunho } from '../lib/rascunhosInatividade';
import { useProdutos } from '../hooks/useProdutos';
import { useCategorias } from '../hooks/useCategorias';
import { CategoriasModal } from '../components/CategoriasModal';
import { CategoriaSelector } from '../components/ui/CategoriaSelector';
import { useMateriasPrimas } from '../hooks/useEstoque';
import { useGestaoCustos } from '../hooks/useGestaoCustos';
import { useCustosEquipamentos } from '../hooks/useEquipamentos';
import { useAcabamentos } from '../hooks/useAcabamentos';
import { useFornecedores } from '../hooks/useFornecedores';
import { loadBom, saveBom, calcCustoBOM } from '../hooks/useBom';
import { Produto, BomItem, CustosProduto } from '../types/produto';
import type { MaquinaTempo } from '../types/equipamento';
import type { CustoEquipamento } from '../lib/custoEquipamento';
import { BomEditor } from '../components/produtos/BomEditor';
import { PrecPanel } from '../components/produtos/PrecPanel';
import { KpiCard } from '../components/ui/KpiCard';
import { Modal } from '../components/ui/Modal';
import { MoneyInput } from '../components/ui/MoneyInput';
import { QtdInput } from '../components/ui/QtdInput';
import { InteiroInput } from '../components/ui/InteiroInput';
import { HelpTooltip } from '../components/ui/HelpTooltip';
import { correspondeABuscaEmCampos } from '../lib/buscaFlexivel';
import { DarkSelect } from '../components/ui/DarkSelect';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';
import { createErrorMessage } from '../utils/errorHandler';
import { useConfirm } from '../components/ui/ConfirmModal';
import {
  ArrowLeft, Plus, Scissors, Package, CheckCircle2, Tag, Tags,
  ClipboardList, Factory, Handshake, Briefcase, Save, X,
  Ruler, Copy,
} from 'lucide-react';
import { BarraLista } from '../components/ui/BarraLista';
import { CampoFiltro, FiltroValor, passaPeriodo, passaMulti, passaFaixa, passaSimNao } from '../components/ui/FiltroModal';
import { CabecalhoFiltro } from '../components/ui/CabecalhoFiltro';
import { aplicarOrdenacao, Ordenacao } from '../components/ui/OrdenarMenu';
import { useRolarAoAbrir } from '../hooks/useRolarAoAbrir';

type View = 'lista' | 'detalhe' | 'acabamentos';

const STATUS_COR: Record<string, string> = {
  ativo:    'bg-green-500/15 text-green-400 border-green-500/30',
  inativo:  'bg-gray-500/15 text-gray-400 border-gray-500/30',
  rascunho: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30',
};

const STATUS_OPCOES = [
  { value: 'ativo',    label: 'Ativo' },
  { value: 'inativo',  label: 'Inativo' },
  { value: 'rascunho', label: 'Rascunho' },
];

const fmtBRL = (v: number | null | undefined) =>
  Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const IN = "w-full bg-[#111827] border border-gray-700 rounded-lg px-3 py-2.5 text-white text-base md:text-sm focus:outline-none focus:border-blue-500 transition-colors";

const UNIDADES_MP = ['un', 'kg', 'g', 'l', 'ml', 'm', 'm2', 'cm', 'folha', 'caixa', 'resma', 'par'];
const UNIDADES_MP_OPCOES = UNIDADES_MP.map(u => ({ value: u, label: u === 'm2' ? 'm²' : u }));

const NOVO: Omit<Produto, 'id' | 'created_at' | 'updated_at' | 'empresa_id'> = {
  nome: '', sku: '', descricao: '', categoria_id: null,
  status: 'rascunho', preco_venda: 0,
  custo_mao_obra: 0, custo_acabamento: 0, custo_operacional: 0,
  tempo_producao: '', prazo_entrega_dias: null, maquina: '', setor: '', acabamento: '', checklist: '',
  unidade_medida: 'unidade',
  terceirizado: false,
};

// ── helpers para máquinas ──────────────────────────────────────────────────
function parseMaquinas(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [raw];
  } catch { return raw ? [raw] : []; }
}
function stringifyMaquinas(arr: string[]): string {
  return arr.length === 0 ? '' : JSON.stringify(arr);
}

// ── Tempo de Produção: Horas : Minutos ──────────────────────────────────────
// Guarda internamente como decimal (ex: 1h30 = "1.5"), igual sempre foi —
// só a forma de DIGITAR muda, pra não precisar fazer conta de cabeça
// (3 minutos = 0,05h era ruim de digitar; agora é só "0" horas "3" minutos).
function TempoProducaoInput({ valor, onChange }: { valor: string; onChange: (v: string) => void }) {
  const decimal      = parseFloat(valor) || 0;
  const horasAtuais   = Math.floor(decimal);
  const minutosAtuais = Math.round((decimal - horasAtuais) * 60);

  function atualizar(h: number, m: number) {
    const totalMinutos = Math.max(0, h) * 60 + Math.max(0, Math.min(59, m));
    if (totalMinutos === 0) { onChange(''); return; }
    // Corta zeros à direita sem virar notação científica nem perder precisão.
    onChange((totalMinutos / 60).toFixed(4).replace(/\.?0+$/, ''));
  }

  const NUM = IN + " text-center [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none";

  return (
    <div className="flex items-end gap-2">
      <div className="flex-1">
        <InteiroInput value={horasAtuais} placeholder="0"
          onChange={h => atualizar(h, minutosAtuais)}
          className={NUM} />
        <span className="text-[9px] text-gray-500 block mt-0.5 text-center">horas</span>
      </div>
      <span className="text-gray-600 font-black pb-4">:</span>
      <div className="flex-1">
        <InteiroInput value={minutosAtuais} max={59} placeholder="0"
          onChange={m => atualizar(horasAtuais, m)}
          className={NUM} />
        <span className="text-[9px] text-gray-500 block mt-0.5 text-center">minutos</span>
      </div>
    </div>
  );
}

/** Lê produtos.maquinas_tempo (jsonb) para um mapa nome → horas, acompanhando o nome atual do equipamento. */
function temposDoProduto(raw: any, equipamentos: { id: string; nome: string }[]): Record<string, number> {
  if (!Array.isArray(raw)) return {};
  const mapa: Record<string, number> = {};
  for (const t of raw as MaquinaTempo[]) {
    const horas = Number(t?.horas);
    if (!isFinite(horas) || horas <= 0) continue;
    const nome = equipamentos.find(e => e.id === t.equipamento_id)?.nome ?? t.nome;
    if (nome) mapa[nome] = horas;
  }
  return mapa;
}

// ── Editor de máquinas ─────────────────────────────────────────────────────
// Cada máquina tem o seu custo por hora (depreciação, manutenção, energia, consumíveis por hora...)
// calculado em Gestão de Custos → Equipamentos. Aqui só se informa QUANTO TEMPO o produto usa cada
// uma; sem tempo próprio, a máquina usa o tempo de produção do produto (comportamento antigo).
function MaquinasEditor({ maquinas, disponiveis, custos, tempoHoras, tempos, onChange, onTempoChange }: {
  maquinas: string[];
  disponiveis: { id: string; nome: string; valor: number; vida_util_anos: number; ativo?: boolean | null }[];
  custos: Record<string, CustoEquipamento>;
  tempoHoras: number;
  tempos: Record<string, number>;
  onChange: (maquinas: string[]) => void;
  onTempoChange: (nome: string, horas: number | null) => void;
}) {
  const [selecionando, setSelecionando] = useState('');
  const opcoes = disponiveis.filter(d => !maquinas.includes(d.nome) && d.ativo !== false);
  function adicionar() {
    if (!selecionando) return;
    onChange([...maquinas, selecionando]);
    setSelecionando('');
  }
  function remover(nome: string) { onChange(maquinas.filter(m => m !== nome)); onTempoChange(nome, null); }
  const horasDe = (nome: string) => tempos[nome] ?? tempoHoras;
  function custoProduto(nome: string): number {
    const d = disponiveis.find(x => x.nome === nome);
    return d ? horasDe(nome) * (custos[d.id]?.hora.total ?? 0) : 0;
  }
  const total = maquinas.reduce((s, n) => s + custoProduto(n), 0);
  const fmtH = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 4 });
  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <DarkSelect
          value={selecionando}
          onChange={setSelecionando}
          placeholder={opcoes.length === 0 ? 'Todas as máquinas já adicionadas' : 'Selecionar máquina...'}
          className="flex-1"
          options={opcoes.map(d => ({ value: d.nome, label: `${d.nome} — ${fmtH(custos[d.id]?.hora.total ?? 0)}/h` }))}
        />
        <button onClick={adicionar} disabled={!selecionando}
          className="flex-shrink-0 px-4 py-2.5 bg-yellow-600/30 hover:bg-yellow-600/50 disabled:opacity-30 border border-yellow-500/40 text-yellow-300 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5">
          <Plus className="w-3.5 h-3.5" /> Adicionar
        </button>
      </div>
      {maquinas.length > 0 && (
        <div className="border border-gray-700 rounded-xl overflow-hidden">
          <div className="bg-gray-800/40 px-4 py-2 border-b border-gray-700 flex items-center justify-between">
            <span className="text-[10px] font-bold text-gray-500 uppercase">{maquinas.length} máquina(s)</span>
            <span className="text-[10px] font-bold text-yellow-400">Custo das máquinas: {fmtBRL(total)}</span>
          </div>
          {maquinas.map((nome, i) => {
            const d = disponiveis.find(x => x.nome === nome);
            const c = d ? custos[d.id] : undefined;
            const proprio = tempos[nome] != null;
            const minutos = proprio ? Math.round(tempos[nome] * 60) : 0;
            return (
              <div key={nome} className={`flex items-center justify-between gap-3 px-4 py-3 flex-wrap ${i < maquinas.length - 1 ? 'border-b border-gray-800' : ''}`}>
                <div className="flex-1 min-w-[160px]">
                  <p className="text-sm font-bold text-white truncate">{nome}</p>
                  {d && c ? (
                    <p className="text-[10px] text-gray-500">
                      {fmtH(c.hora.total)}/h
                      {horasDe(nome) > 0 && <span className="text-yellow-400 ml-1">→ {fmtBRL(custoProduto(nome))} neste produto</span>}
                    </p>
                  ) : (
                    <p className="text-[10px] text-red-400">Máquina não encontrada em Equipamentos</p>
                  )}
                </div>
                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <span className="text-[10px] text-gray-500 uppercase">Usa</span>
                  <InteiroInput value={minutos} onChange={m => onTempoChange(nome, m > 0 ? m / 60 : null)} max={9999}
                    className="bg-[#111827] border border-gray-700 rounded-md px-2 py-1 text-white text-base md:text-xs text-center focus:outline-none focus:border-blue-500"
                    placeholder="0" />
                  <span className="text-[10px] text-gray-500">min</span>
                  {!proprio && (
                    <span className="text-[10px] text-gray-600" title="Sem tempo próprio, usa o Tempo de Produção do produto">
                      (= produto{tempoHoras > 0 ? `: ${Math.round(tempoHoras * 60)} min` : ''})
                    </span>
                  )}
                </div>
                <button onClick={() => remover(nome)} className="flex-shrink-0 text-gray-600 hover:text-red-400 transition-colors">
                  <X className="w-4 h-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {maquinas.length === 0 && (
        <p className="text-[10px] text-gray-600">
          {disponiveis.length === 0 ? 'Nenhum equipamento em Gestão de Custos → Equipamentos.' : 'Nenhuma máquina adicionada.'}
        </p>
      )}
    </div>
  );
}

// ── Componente principal ───────────────────────────────────────────────────
export function Produtos() {
  const { data: produtos = [], isLoading, criar, atualizar, deletar, isSaving } = useProdutos();
  const { data: categorias  = [] } = useCategorias();
  const [modalCats, setModalCats] = useState(false);
  const { data: materias    = [] } = useMateriasPrimas();
  const { data: gc }               = useGestaoCustos();
  const { equipamentos: deprs, custos: custosEquip } = useCustosEquipamentos();
  const { data: acabamentos = [], criar: criarAcab, atualizar: atualizarAcab, deletar: deletarAcab } = useAcabamentos();
  const { confirmar, ConfirmModal } = useConfirm();

  // Mesmos cargos que o banco deixa alterar produto (policy produtos_update).
  const { role } = useRole();
  const podeAlterarStatus = role === 'dono' || role === 'admin' || role === 'producao';
  const [salvandoStatus, setSalvandoStatus] = useState<string | null>(null);

  // Troca o status direto na lista, sem abrir o produto.
  async function mudarStatus(p: Produto, status: Produto['status']) {
    if (status === p.status) return;
    setSalvandoStatus(p.id);
    try { await atualizar({ id: p.id, payload: { status } }); }
    catch { /* o aviso de erro já vem do useProdutos */ }
    finally { setSalvandoStatus(null); }
  }

  // Vindo de uma venda (lápis no item): abre direto este produto e, ao salvar ou fechar,
  // volta pra venda que estava aberta (o rascunho dela fica guardado no navegador).
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const editarId = searchParams.get('editar');
  const retornoPara = searchParams.get('retorno');
  const abriuDaVendaRef = useRef(false);
  const novoDaVenda = searchParams.get('novo') === '1';
  const abriuNovoRef = useRef(false);

  const [view, setView]         = useState<View>('lista');
  const [produtoId, setProdutoId] = useState<string | null>(null);
  useRolarAoAbrir(`${view}:${produtoId}`);
  const [form, setForm]         = useState({ ...NOVO });
  const [maquinas, setMaquinas] = useState<string[]>([]);
  // tempo (em horas) que ESTE produto usa de cada máquina; sem entrada = usa o tempo de produção do produto
  const [maquinasTempo, setMaquinasTempo] = useState<Record<string, number>>({});
  const [bom, setBom]           = useState<BomItem[]>([]);
  const [bomLoading, setBomLoading] = useState(false);
  const [busca, setBusca] = usePersistente('busca', '');
  const [soRevisar, setSoRevisar] = useState(false);
  const pendentesRevisao = useMemo(() => produtos.filter(p => (p as any).precisa_revisao).length, [produtos]);
  const [modalMP, setModalMP]   = useState(false);
  const { criar: criarMateriaPrima } = useMateriasPrimas();
  const [clonando, setClonando] = useState<string | null>(null);

  // Acabamentos form
  const [acabNome, setAcabNome]   = useState('');
  const [acabCusto, setAcabCusto] = useState(0);
  const [acabTipoCalculo, setAcabTipoCalculo] = useState<'perimetro' | 'm2' | 'metro_linear' | 'manual'>('manual');
  const [acabFator, setAcabFator] = useState(0);
  const [acabTerc, setAcabTerc] = useState(false);
  const [acabForn, setAcabForn] = useState('');
  const fornecedoresQ = useFornecedores();
  const fornecedoresLista = ((fornecedoresQ as any).data ?? (fornecedoresQ as any).fornecedores ?? []) as { id: string; nome: string; ativo?: boolean }[];
  const [salvandoAcab, setSalvandoAcab] = useState(false);

  const ACAB_TIPO_CALCULO_LABEL: Record<string, string> = {
    manual:       'Manual (sem cálculo automático)',
    perimetro:    'Por espaçamento na borda (ex: parafuso, ilhós, rebite)',
    m2:           'Por m² da placa',
    metro_linear: 'Por perímetro da placa (ex: fita dupla face, cantoneira)',
  };


  const isNovo      = produtoId === '__novo__';
  const gcData      = gc ?? { depr: 0, fixos: 0, total: 0, porHora: 0, porHoraFixos: 0 };
  const tempoHoras  = parseFloat((form as any).tempo_producao ?? '') || 0;
  const porM2       = (form as any).unidade_medida === 'm2';
  const terceirizado = !!(form as any).terceirizado;
  const misto = !terceirizado && !!(form as any).terc_parcial;

  // Custo das máquinas = tempo de uso de cada uma × custo por hora dela (Gestão de Custos → Equipamentos:
  // depreciação + manutenção + energia + consumíveis por hora + outros). Consumíveis "cobrados por
  // consumo" ficam de fora (já estão no BOM). Sem tempo próprio, a máquina usa o tempo do produto.
  // Terceirizado: o "tempo" é o prazo do fornecedor (ex.: 48 h), não uso da sua gráfica — não tem
  // máquina nem rateio de custos fixos. O custo é só o que você paga ao fornecedor.
  const totalMaquinas = useMemo(() => terceirizado ? 0 :
    maquinas.reduce((soma, nome) => {
      const d = deprs.find(x => x.nome === nome);
      if (!d) return soma;
      const horas = maquinasTempo[nome] ?? tempoHoras;
      return soma + horas * (custosEquip[d.id]?.hora.total ?? 0);
    }, 0)
  , [maquinas, maquinasTempo, deprs, custosEquip, tempoHoras, terceirizado]);

  // Custos fixos por hora × tempo real de trabalho + custo das máquinas escolhidas.
  // (O custo por hora das máquinas NÃO inclui custos fixos, e os custos fixos não incluem as máquinas — sem dupla contagem.)
  const overhead = terceirizado ? 0 : gcData.porHoraFixos * tempoHoras + totalMaquinas;

  const custos: CustosProduto = {
    custoBOM:   calcCustoBOM(bom),
    maoObra:    Number((form as any).custo_mao_obra    ?? 0),
    acabamento: Number((form as any).custo_acabamento  ?? 0),
    outros:     Number((form as any).custo_operacional ?? 0),
    overhead,
    total:
      calcCustoBOM(bom) +
      Number((form as any).custo_mao_obra    ?? 0) +
      Number((form as any).custo_acabamento  ?? 0) +
      Number((form as any).custo_operacional ?? 0) +
      (misto ? Number((form as any).terc_custo ?? 0) : 0) +
      overhead,
  };

  async function abrirDetalhe(p: Produto | null) {
    if (p) {
      setProdutoId(p.id);
      setForm({ ...NOVO, ...p });
      setMaquinas(parseMaquinas((p as any).maquina));
      setMaquinasTempo(temposDoProduto((p as any).maquinas_tempo, deprs));
      setBomLoading(true);
      try { setBom(await loadBom(p.id)); } finally { setBomLoading(false); }
    } else {
      setProdutoId('__novo__');
      setForm({ ...NOVO });
      setMaquinas([]);
      setMaquinasTempo({});
      setBom([]);
    }
    setView('detalhe');
  }

  function fecharDetalhe() {
    setView('lista'); setProdutoId(null);
    setForm({ ...NOVO }); setMaquinas([]); setMaquinasTempo({}); setBom([]);
    // só volta se o retorno for uma rota interna do sistema
    if (retornoPara && retornoPara.startsWith('/') && !retornoPara.startsWith('//')) navigate(retornoPara, { replace: true });
  }

  useEffect(() => {
    if (!editarId || abriuDaVendaRef.current || produtos.length === 0) return;
    const p = produtos.find(x => x.id === editarId);
    if (p) { abriuDaVendaRef.current = true; abrirDetalhe(p); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editarId, produtos]);

  // Vindo do botão "Novo produto" da venda: já abre o formulário em branco.
  useEffect(() => {
    if (!novoDaVenda || abriuNovoRef.current) return;
    abriuNovoRef.current = true;
    abrirDetalhe(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [novoDaVenda]);

  function setF(field: string, val: any) { setForm(f => ({ ...f, [field]: val })); }

  // ── Recuperar produto em edição quando a sessão expirou por inatividade ──
  const { user: usuarioProd } = useAuth();
  const locationProd = useLocation();
  const instantaneoProdRef = useRef<any>(null);
  instantaneoProdRef.current = { view, produtoId, form, maquinas, maquinasTempo, bom };
  // foto do estado "limpo" (ao abrir / terminar de carregar) pra saber se há algo não salvo
  const inicialProdRef = useRef<string | null>(null);
  const recuperadoProdRef = useRef(false);
  useEffect(() => {
    if (view !== 'detalhe' || bomLoading) { inicialProdRef.current = null; return; }
    const d = instantaneoProdRef.current;
    // produto recuperado de rascunho continua "sujo" (nunca foi salvo)
    inicialProdRef.current = recuperadoProdRef.current ? '__recuperado__' : JSON.stringify({ f: d.form, m: d.maquinas, t: d.maquinasTempo, b: d.bom });
    recuperadoProdRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, produtoId, bomLoading]);
  useEffect(() => registrarRascunho('produto', () => {
    const d = instantaneoProdRef.current;
    if (d.view !== 'detalhe' || inicialProdRef.current === null) return null;
    if (JSON.stringify({ f: d.form, m: d.maquinas, t: d.maquinasTempo, b: d.bom }) === inicialProdRef.current) return null;
    return { chave: d.produtoId ?? '__novo__', rotulo: `${d.produtoId === '__novo__' ? 'Novo produto' : 'Produto'}${d.form?.nome ? ' — ' + d.form.nome : ''}`, dados: { produtoId: d.produtoId, form: d.form, maquinas: d.maquinas, maquinasTempo: d.maquinasTempo, bom: d.bom } };
  }), []);
  useEffect(() => {
    if (!(locationProd.state as any)?.recuperar || !usuarioProd?.id) return;
    const r = lerRascunho(usuarioProd.id, 'produto');
    navigate(locationProd.pathname, { replace: true, state: null });
    if (!r) return;
    limparRascunho(usuarioProd.id, 'produto');
    const d = r.dados;
    setProdutoId(d.produtoId); setForm(d.form); setMaquinas(d.maquinas ?? []); setMaquinasTempo(d.maquinasTempo ?? {}); setBom(d.bom ?? []);
    setBomLoading(false);
    recuperadoProdRef.current = true;
    setView('detalhe');
    toast.success('Produto recuperado.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationProd.state, usuarioProd?.id]);

  // Duplica um produto (dados + BOM/composição de materiais) e já abre a
  // cópia na tela de edição — útil pra cadastrar rápido uma variação de um
  // produto que já existe (ex: mesma lona em outro tamanho/acabamento padrão).
  async function clonarProduto(p: Produto) {
    setClonando(p.id);
    try {
      const bomOriginal = await loadBom(p.id);

      const { id: _id, created_at: _c, updated_at: _u, empresa_id: _e, ...dadosBase } = p as any;
      const dadosClone = { ...dadosBase, nome: `${p.nome} (cópia)` };

      const novo = await criar(dadosClone as any);
      const novoId = (novo as any)?.id;
      if (!novoId) {
        toast.error('Produto clonado, mas não recebi o ID da cópia — atualize a lista pra encontrá-la.');
        return;
      }

      if (bomOriginal.length > 0) {
        try { await saveBom(novoId, bomOriginal); }
        catch (e: any) { toast.error('Produto clonado, mas falhou ao copiar a composição de materiais: ' + e.message); }
      }

      toast.success('Produto clonado! Editando a cópia...');

      // abre a cópia recém-criada direto na tela de edição
      setProdutoId(novoId);
      setForm({ ...NOVO, ...dadosClone, id: novoId });
      setMaquinas(parseMaquinas(dadosClone.maquina));
      setMaquinasTempo(temposDoProduto(dadosClone.maquinas_tempo, deprs));
      setBom(bomOriginal);
      setView('detalhe');
    } catch (e: any) {
      toast.error('Erro ao clonar produto: ' + e.message);
    } finally {
      setClonando(null);
    }
  }

  async function handleSalvar() {
    const temposSalvar: MaquinaTempo[] = maquinas
      .filter(n => maquinasTempo[n] != null)
      .map(n => ({ equipamento_id: deprs.find(d => d.nome === n)?.id ?? '', nome: n, horas: maquinasTempo[n] }));
    const payload = {
      ...form,
      maquina: stringifyMaquinas(maquinas),
      maquinas_tempo: temposSalvar.length > 0 ? temposSalvar : null,
    };
    const { id: _id, created_at: _c, updated_at: _u, empresa_id: _e, ...clean } =
      { id: '', created_at: '', updated_at: '', empresa_id: '', ...payload };
    try {
      if (isNovo) {
        const novo = await criar(clean as any);
        const novoId = (novo as any)?.id;
        if (novoId) {
          try { await saveBom(novoId, bom); }
          catch (e: any) { toast.error('Produto criado, mas falhou ao salvar BOM: ' + e.message); }
        }
      } else if (produtoId) {
        await atualizar({ id: produtoId, payload: { ...(clean as any), precisa_revisao: false } });
        try { await saveBom(produtoId, bom); }
        catch (e: any) { toast.error('Produto atualizado, mas falhou ao salvar BOM: ' + e.message); }
      }
    } catch (err: any) {
      console.error(createErrorMessage(err));
      toast.error('Erro ao salvar produto: ' + createErrorMessage(err));
      return;
    }
    fecharDetalhe();
  }

  async function handleSalvarAcab() {
    if (!acabNome.trim()) return;
    setSalvandoAcab(true);
    try {
      await criarAcab({
        nome: acabNome.trim(),
        custo: acabCusto || 0,
        ativo: true,
        tipo_calculo: acabTipoCalculo,
        fator_calculo: acabTipoCalculo === 'manual' ? null : (acabFator || 0),
        terceirizado: acabTerc,
        fornecedor_id: acabTerc && acabForn ? acabForn : null,
      } as any);
      setAcabTerc(false); setAcabForn('');
      setAcabNome(''); setAcabCusto(0); setAcabTipoCalculo('manual'); setAcabFator(0);
    } finally { setSalvandoAcab(false); }
  }

  const [ordenacao, setOrdenacao] = useState<Ordenacao | null>(null);
  const [filtros, setFiltros] = usePersistente<FiltroValor>('filtros', {});
  const camposFiltro = useMemo<CampoFiltro[]>(() => {
    const uniq = (arr: (string | null | undefined)[]) =>
      Array.from(new Set(arr.map(x => (x ?? '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'pt-BR')).map(x => ({ value: x, label: x }));
    return [
      { tipo: 'periodo', chave: 'periodo', label: 'Cadastrado em' },
      { tipo: 'busca', chave: 'busca', label: 'Busca (nome, SKU, descrição)', placeholder: 'Nome, SKU...' },
      { tipo: 'faixa', chave: 'preco', label: 'Preço de venda' },
      { tipo: 'faixa', chave: 'prazo', label: 'Prazo de entrega (dias)' },
      { tipo: 'multi', chave: 'status', label: 'Status', opcoes: [{ value: 'ativo', label: 'Ativo' }, { value: 'inativo', label: 'Inativo' }, { value: 'rascunho', label: 'Rascunho' }] },
      { tipo: 'multi', chave: 'categoria', label: 'Categoria', opcoes: categorias.map(c => ({ value: c.id, label: c.nome })), largo: true },
      { tipo: 'multi', chave: 'unidade', label: 'Unidade', opcoes: [{ value: 'unidade', label: 'Unidade (un)' }, { value: 'm2', label: 'Metro quadrado (m²)' }] },
      { tipo: 'multi', chave: 'setor', label: 'Setor', opcoes: uniq(produtos.map(p => (p as any).setor)) },
      { tipo: 'simnao', chave: 'terceirizado', label: 'Terceirizado' },
      { tipo: 'simnao', chave: 'sku', label: 'Tem SKU' },
      { tipo: 'simnao', chave: 'descricao', label: 'Tem descrição' },
      { tipo: 'simnao', chave: 'maquina', label: 'Usa máquina cadastrada' },
    ];
  }, [produtos, categorias]);
  const filtrados = useMemo(() => {
    const f = filtros;
    const bm = String(f.busca ?? '').trim();
    const lista = produtos
      .filter(p => !soRevisar || (p as any).precisa_revisao)
      .filter(p => correspondeABuscaEmCampos([p.nome, p.sku], busca))
      .filter(p => passaPeriodo(f.periodo, p.created_at))
      .filter(p => !bm || correspondeABuscaEmCampos([p.nome, p.sku, p.descricao], bm))
      .filter(p => passaFaixa(f.preco, p.preco_venda))
      .filter(p => passaFaixa(f.prazo, p.prazo_entrega_dias))
      .filter(p => passaMulti(f.status, p.status))
      .filter(p => passaMulti(f.categoria, p.categoria_id ?? ''))
      .filter(p => passaMulti(f.unidade, p.unidade_medida))
      .filter(p => passaMulti(f.setor, (p as any).setor ?? ''))
      .filter(p => passaSimNao(f.terceirizado, !!p.terceirizado))
      .filter(p => passaSimNao(f.sku, !!p.sku))
      .filter(p => passaSimNao(f.descricao, !!p.descricao))
      .filter(p => passaSimNao(f.maquina, parseMaquinas((p as any).maquina).length > 0));
    return aplicarOrdenacao(lista, ordenacao, {
      nome: p => p.nome, preco: p => Number(p.preco_venda), sku: p => p.sku, cadastro: p => p.created_at,
      categoria: p => categorias.find(c => c.id === p.categoria_id)?.nome,
    });
  }, [produtos, busca, filtros, ordenacao, categorias, soRevisar]);
  const opcoesCat = (camposFiltro.find(c => c.chave === 'categoria') as any)?.opcoes ?? [];
  const opcoesStatus = (camposFiltro.find(c => c.chave === 'status') as any)?.opcoes ?? [];

  const ativos    = produtos.filter(p => p.status === 'ativo').length;
  const avgPreco  = produtos.length
    ? produtos.reduce((s, p) => s + Number(p.preco_venda ?? 0), 0) / produtos.length
    : 0;

  if (isLoading) return <div className="p-8 text-blue-500 animate-pulse font-bold">Carregando Produtos...</div>;

  // ── VIEW: ACABAMENTOS ──────────────────────────────────────────────────────
  if (view === 'acabamentos') return (
    <div className="p-3 md:p-6 space-y-4 md:space-y-6">
      <div className="flex items-center gap-3 md:gap-4">
        <button onClick={() => setView('lista')}
          className="text-gray-400 hover:text-white bg-gray-800 hover:bg-gray-700 w-9 h-9 rounded-lg flex items-center justify-center">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h1 className="text-xl font-black text-white flex items-center gap-2"><Scissors className="w-5 h-5 text-blue-400" /> Gerenciar Acabamentos</h1>
          <p className="text-gray-500 text-sm">Opções disponíveis nos orçamentos</p>
        </div>
      </div>
      <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 md:p-5">
        <h3 className="text-xs font-bold text-gray-400 uppercase mb-4 flex items-center gap-1.5"><Plus className="w-3.5 h-3.5" /> Novo Acabamento</h3>
        <div className="flex gap-2 md:gap-3 items-end mb-3">
          <div className="flex-1 min-w-0">
            <label className="text-[10px] text-gray-500 uppercase block mb-1.5">Nome *</label>
            <input value={acabNome} onChange={e => setAcabNome(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') handleSalvarAcab(); }}
              className={IN} placeholder="Ex: Laminação Fosca, Ilhós..." />
          </div>
          <div className="w-28 sm:w-36 flex-shrink-0">
            <label className="text-[10px] text-gray-500 uppercase block mb-1.5">Custo por un (R$)</label>
            <MoneyInput value={acabCusto}
              onChange={setAcabCusto} className={IN} placeholder="0,00" />
          </div>
        </div>
        <div className="flex gap-2 md:gap-3 items-end flex-wrap">
          <div className="flex-1 min-w-[200px]">
            <label className="text-[10px] text-gray-500 uppercase block mb-1.5 flex items-center gap-1">
              Cálculo automático (Orçamento de Placa)
              <HelpTooltip texto="Define como a quantidade é sugerida quando esse acabamento é usado num orçamento de placa. O usuário sempre pode ajustar a quantidade manualmente depois." />
            </label>
            <DarkSelect
              value={acabTipoCalculo}
              onChange={v => setAcabTipoCalculo((v as any) || 'manual')}
              allowEmpty={false}
              options={Object.entries(ACAB_TIPO_CALCULO_LABEL).map(([value, label]) => ({ value, label }))}
            />
          </div>
          {acabTipoCalculo !== 'manual' && (
            <div className="w-full sm:w-48">
              <label className="text-[10px] text-gray-500 uppercase block mb-1.5">
                Fator {acabTipoCalculo === 'm2' ? '(un/m²)' : acabTipoCalculo === 'perimetro' ? '(un por metro de borda)' : '(m de material por m de perímetro)'}
              </label>
              <QtdInput value={acabFator ? String(acabFator) : ''}
                onChange={v => setAcabFator(v === '' ? 0 : parseFloat(v))}
                className={IN} placeholder={acabTipoCalculo === 'perimetro' ? 'Ex: 6,67 (a cada 15cm)' : acabTipoCalculo === 'metro_linear' ? 'Ex: 1 (1m por 1m de perímetro)' : 'Ex: 2,5'} />
              {acabTipoCalculo === 'perimetro' && (
                <p className="text-[9px] text-gray-600 mt-1">Fator = 1 ÷ espaçamento em metros. A cada 15cm → 1 ÷ 0,15 ≈ 6,67</p>
              )}
            </div>
          )}
          <div className="flex items-end gap-2 flex-wrap">
            <label className="flex items-center gap-1.5 text-xs font-bold text-yellow-400 cursor-pointer py-2.5">
              <input type="checkbox" checked={acabTerc} onChange={e => setAcabTerc(e.target.checked)} /> Terceirizado
            </label>
            {acabTerc && (
              <div className="w-44">
                <DarkSelect value={acabForn} onChange={v => setAcabForn(v || '')} searchable placeholder="Fornecedor padrão"
                  options={fornecedoresLista.filter(f => f.ativo !== false).map(f => ({ value: f.id, label: f.nome }))} />
              </div>
            )}
          </div>
          <button onClick={handleSalvarAcab} disabled={salvandoAcab || !acabNome.trim()}
            className="bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white px-5 py-2.5 rounded-xl font-bold text-sm transition-all flex-shrink-0 w-full sm:w-auto">
            {salvandoAcab ? 'Salvando...' : 'Adicionar'}
          </button>
        </div>
      </div>
      <div className="bg-[#1f2937] border border-gray-700 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-gray-400 text-[10px] font-bold uppercase border-b border-gray-700 bg-gray-800/40">
              <th className="px-3 md:px-5 py-3 text-left">Nome</th>
              <th className="px-3 md:px-5 py-3 text-right">Custo/un</th>
              <th className="px-3 md:px-5 py-3 text-left">Cálculo (Placa)</th>
              <th className="px-3 md:px-5 py-3 text-left">Terceirizado</th>
              <th className="px-3 md:px-5 py-3 text-center">Ativo</th>
              <th className="px-3 md:px-5 py-3 text-center">Ações</th>
            </tr>
          </thead>
          <tbody>
            {acabamentos.length === 0 && (
              <tr><td colSpan={6} className="px-5 py-12 text-center text-gray-600">Nenhum acabamento cadastrado.</td></tr>
            )}
            {acabamentos.map(a => (
              <tr key={a.id} className="border-b border-gray-800 hover:bg-gray-800/30">
                <td className="px-3 md:px-5 py-3 font-medium text-white">{a.nome}</td>
                <td className="px-3 md:px-5 py-3 text-right text-gray-300">{fmtBRL(a.custo)}</td>
                <td className="px-3 md:px-5 py-3 text-gray-400 text-xs">
                  {ACAB_TIPO_CALCULO_LABEL[a.tipo_calculo ?? 'manual']}
                  {a.tipo_calculo && a.tipo_calculo !== 'manual' && a.fator_calculo != null && (
                    <span className="text-gray-600"> · fator {a.fator_calculo}</span>
                  )}
                </td>
                <td className="px-3 md:px-5 py-3 text-xs">
                  <button onClick={() => atualizarAcab({ id: a.id, dados: { terceirizado: !(a as any).terceirizado } as any })}
                    className={`px-2 py-1 rounded-full text-[10px] font-bold border ${(a as any).terceirizado ? 'bg-yellow-500/15 text-yellow-400 border-yellow-500/30' : 'bg-gray-500/15 text-gray-400 border-gray-500/30'}`}>
                    {(a as any).terceirizado ? 'Sim' : 'Não'}
                  </button>
                  {(a as any).terceirizado && (
                    <div className="mt-1 w-40">
                      <DarkSelect value={(a as any).fornecedor_id ?? ''} onChange={v => atualizarAcab({ id: a.id, dados: { fornecedor_id: v || null } as any })} searchable placeholder="Fornecedor padrão"
                        options={fornecedoresLista.filter(f => f.ativo !== false).map(f => ({ value: f.id, label: f.nome }))} />
                    </div>
                  )}
                </td>
                <td className="px-3 md:px-5 py-3 text-center">
                  <button onClick={() => atualizarAcab({ id: a.id, dados: { ativo: !a.ativo } })}
                    className={`px-2 py-1 rounded-full text-[10px] font-bold border transition-all ${a.ativo ? 'bg-green-500/15 text-green-400 border-green-500/30' : 'bg-gray-500/15 text-gray-400 border-gray-500/30'}`}>
                    {a.ativo ? 'Ativo' : 'Inativo'}
                  </button>
                </td>
                <td className="px-3 md:px-5 py-3 text-center">
                  <button onClick={async () => { if (await confirmar(`Remover "${a.nome}"?`)) deletarAcab(a.id); }}
                    className="text-[10px] font-bold px-2.5 py-2 md:py-1 rounded-lg bg-red-500/15 text-red-400 hover:bg-red-500/25 border border-red-500/30">
                    Excluir
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>
    </div>
  );

  // ── VIEW: LISTA ────────────────────────────────────────────────────────────
  if (view === 'lista') return (
    <div className="p-3 md:p-6 space-y-4 md:space-y-6">
      <CategoriasModal tipo="produto" open={modalCats} onClose={() => setModalCats(false)} />
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-white flex items-center gap-2"><Package className="w-6 h-6 text-blue-400" /> Produtos</h1>
          <p className="text-gray-500 text-sm">{produtos.length} produto(s) cadastrado(s)</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* KPIs — encaixados na mesma linha do título, compactos */}
          <KpiCard compact label="Total"        value={produtos.length} icon={Package}     color="text-blue-400" />
          <KpiCard compact label="Ativos"       value={ativos}          icon={CheckCircle2} color="text-green-400" />
          <KpiCard compact label="Preço médio"  value={fmtBRL(avgPreco)} icon={Tag}         color="text-yellow-400" />
          <KpiCard compact label="Acabamentos"  value={acabamentos.length} icon={Scissors}  color="text-purple-400" />

          <button onClick={() => setModalCats(true)}
            className="bg-gray-700 hover:bg-gray-600 text-gray-300 px-3 md:px-4 py-2.5 rounded-xl font-bold text-sm transition-all flex items-center gap-2 whitespace-nowrap">
            <Tags className="w-4 h-4 flex-shrink-0" /> Categorias
          </button>
          <button onClick={() => setView('acabamentos')}
            className="bg-gray-700 hover:bg-gray-600 text-gray-300 px-3 md:px-4 py-2.5 rounded-xl font-bold text-sm transition-all flex items-center gap-2 whitespace-nowrap">
            <Scissors className="w-4 h-4 flex-shrink-0" /> Acabamentos
          </button>
          <button onClick={() => abrirDetalhe(null)}
            className="bg-blue-600 hover:bg-blue-500 text-white px-4 md:px-5 py-2.5 rounded-xl font-bold text-sm transition-all shadow-lg shadow-blue-900/30 whitespace-nowrap">
            + Novo Produto
          </button>
        </div>
      </div>

      {pendentesRevisao > 0 && (
        <div className="flex items-center justify-between gap-3 flex-wrap bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-2.5">
          <p className="text-xs text-amber-300">
            <b>{pendentesRevisao}</b> produto(s) importado(s) ainda precisam ser revisados (máquina, tempo, matérias-primas). O selo <b>Revisar</b> some quando você salva o produto.
          </p>
          <button onClick={() => setSoRevisar(v => !v)}
            className="text-[11px] font-bold px-3 py-2 md:py-1 rounded-lg bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 border border-amber-500/40 whitespace-nowrap">
            {soRevisar ? 'Ver todos' : 'Ver só os pendentes'}
          </button>
        </div>
      )}

      <div className="bg-[#1f2937] border border-gray-700 rounded-xl overflow-hidden">
        <div className="p-3 border-b border-gray-700">
          <BarraLista busca={busca} onBusca={setBusca} placeholder="Buscar por nome ou SKU..."
            camposOrdem={[
              { key: 'nome', label: 'Nome', labelAsc: 'A → Z', labelDesc: 'Z → A' },
              { key: 'preco', label: 'Preço', labelAsc: 'Menor primeiro', labelDesc: 'Maior primeiro' },
              { key: 'categoria', label: 'Categoria', labelAsc: 'A → Z', labelDesc: 'Z → A' },
              { key: 'sku', label: 'SKU', labelAsc: 'A → Z', labelDesc: 'Z → A' },
              { key: 'cadastro', label: 'Cadastro', labelAsc: 'Mais antigo primeiro', labelDesc: 'Mais recente primeiro' },
            ]}
            ordenacao={ordenacao} onOrdenar={setOrdenacao}
            camposFiltro={camposFiltro} filtros={filtros} onFiltros={setFiltros} titulo="Filtro avançado — Produtos" />
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-gray-400 text-[10px] font-bold uppercase border-b border-gray-700 bg-gray-800/40">
              <th className="px-3 md:px-5 py-3 text-left">Produto</th>
              <th className="hidden md:table-cell px-3 md:px-5 py-3 text-left">SKU</th>
              <th className="px-3 md:px-5 py-3 text-left">
                <CabecalhoFiltro label="Categoria" valor={filtros.categoria?.length === 1 ? filtros.categoria[0] : ''}
                  opcoes={opcoesCat} onChange={x => setFiltros(p => ({ ...p, categoria: x ? [x] : [] }))} />
              </th>
              <th className="px-3 md:px-5 py-3 text-right">Preço</th>
              <th className="hidden md:table-cell px-3 md:px-5 py-3 text-center">Unidade</th>
              <th className="hidden md:table-cell px-3 md:px-5 py-3 text-center">Tipo</th>
              <th className="px-3 md:px-5 py-3 text-center">
                <CabecalhoFiltro label="Status" align="center" valor={filtros.status?.length === 1 ? filtros.status[0] : ''}
                  opcoes={opcoesStatus} onChange={x => setFiltros(p => ({ ...p, status: x ? [x] : [] }))} />
              </th>
              <th className="px-3 md:px-5 py-3 text-center">Ações</th>
            </tr>
          </thead>
          <tbody>
            {filtrados.length === 0 && (
              <tr><td colSpan={8} className="px-5 py-12 text-center text-gray-600">Nenhum produto encontrado.</td></tr>
            )}
            {filtrados.map(p => {
              const cat    = categorias.find(c => c.id === p.categoria_id);
              const maqArr = parseMaquinas((p as any).maquina);
              const pM2    = (p as any).unidade_medida === 'm2';
              return (
                <tr key={p.id} onClick={() => abrirDetalhe(p)}
                  className="border-b border-gray-800 hover:bg-gray-800/30 transition-colors cursor-pointer">
                  <td className="px-3 md:px-5 py-3 font-medium text-white">
                    {p.nome}
                    {(p as any).precisa_revisao && (
                      <span title="Importado de outro sistema: abra e complete máquina, tempo e matérias-primas. O selo some ao salvar."
                        className="ml-2 text-[9px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 px-1.5 py-0.5 rounded-full align-middle">Revisar</span>
                    )}
                  </td>
                  <td className="hidden md:table-cell px-3 md:px-5 py-3 text-gray-500 font-mono text-xs">{p.sku || '—'}</td>
                  <td className="px-3 md:px-5 py-3 text-gray-400 text-xs">{cat?.nome || '—'}</td>
                  <td className="px-3 md:px-5 py-3 text-right font-bold text-white">
                    {fmtBRL(p.preco_venda)}{pM2 ? <span className="text-[10px] text-gray-500 ml-0.5">/m²</span> : ''}
                  </td>
                  <td className="hidden md:table-cell px-3 md:px-5 py-3 text-center">
                    {pM2 ? (
                      <span className="text-[10px] font-bold bg-blue-500/15 text-blue-400 border border-blue-500/30 px-2 py-0.5 rounded-full flex items-center gap-1 w-fit mx-auto">
                        <Ruler className="w-3 h-3" /> m²
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold bg-gray-500/15 text-gray-400 border border-gray-500/30 px-2 py-0.5 rounded-full">un</span>
                    )}
                  </td>
                  <td className="hidden md:table-cell px-3 md:px-5 py-3 text-center">
                    {(p as any).terceirizado ? (
                      <span className="text-[9px] font-bold bg-yellow-500/15 text-yellow-400 border border-yellow-500/30 px-2 py-0.5 rounded-full">Terceirizado</span>
                    ) : (p as any).terc_parcial ? (
                      <span className="text-[9px] font-bold bg-purple-500/15 text-purple-300 border border-purple-500/30 px-2 py-0.5 rounded-full">Misto</span>
                    ) : (
                      <span className="text-[9px] font-bold bg-blue-500/15 text-blue-400 border border-blue-500/30 px-2 py-0.5 rounded-full">
                        {maqArr.length > 0 ? `${maqArr.length} máq.` : 'Próprio'}
                      </span>
                    )}
                  </td>
                  <td className="px-3 md:px-5 py-3 text-center" onClick={e => e.stopPropagation()}>
                    {podeAlterarStatus ? (
                      <DarkSelect
                        value={p.status}
                        onChange={v => mudarStatus(p, v as Produto['status'])}
                        options={STATUS_OPCOES}
                        allowEmpty={false}
                        disabled={salvandoStatus === p.id}
                        className="w-28 mx-auto"
                        triggerClassName={`w-full rounded-full border px-3 py-2 md:py-1 text-[11px] font-bold flex items-center justify-between gap-1 cursor-pointer disabled:opacity-50 [&>span]:!text-inherit ${STATUS_COR[p.status] ?? STATUS_COR.rascunho}`}
                      />
                    ) : (
                      <span className={`px-2 py-1 rounded-full text-[10px] font-bold border ${STATUS_COR[p.status] ?? STATUS_COR.rascunho}`}>
                        {p.status}
                      </span>
                    )}
                  </td>
                  <td className="px-3 md:px-5 py-3 text-center" onClick={e => e.stopPropagation()}>
                    <div className="flex gap-1.5 md:gap-2 justify-center">
                      <button onClick={() => abrirDetalhe(p)}
                        className="text-[10px] font-bold px-2.5 py-2 md:py-1 rounded-lg bg-blue-500/15 text-blue-400 hover:bg-blue-500/25 border border-blue-500/30">Editar</button>
                      <button onClick={() => clonarProduto(p)} disabled={clonando === p.id}
                        title="Duplicar produto (com a composição de materiais) e editar a cópia"
                        className="text-[10px] font-bold px-2.5 py-2 md:py-1 rounded-lg bg-purple-500/15 text-purple-400 hover:bg-purple-500/25 border border-purple-500/30 disabled:opacity-40 flex items-center gap-1">
                        <Copy className="w-3 h-3" /> {clonando === p.id ? 'Clonando...' : 'Clonar'}
                      </button>
                      <button onClick={async () => {
                        const [{ count: nv }, { count: no }] = await Promise.all([
                          supabase.from('venda_itens').select('id', { count: 'exact', head: true }).eq('produto_id', p.id),
                          supabase.from('orcamento_itens').select('id', { count: 'exact', head: true }).eq('produto_id', p.id),
                        ]);
                        const usos = (nv ?? 0) + (no ?? 0) > 0
                          ? `\n\nEle aparece em ${nv ?? 0} item(ns) de venda e ${no ?? 0} de orçamento. Esses registros NÃO são apagados nem mudam de valor: continuam com o nome e o preço de quando foram lançados, só com um aviso de que o produto não existe mais.`
                          : '';
                        if (await confirmar(`Remover "${p.nome}"?${usos}`)) deletar(p.id);
                      }}
                        className="text-[10px] font-bold px-2.5 py-2 md:py-1 rounded-lg bg-red-500/15 text-red-400 hover:bg-red-500/25 border border-red-500/30">Excluir</button>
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
  );

  // ── VIEW: DETALHE ──────────────────────────────────────────────────────────
  return (
    <>
      {/* Mesmo cadastro de matéria-prima da tela de Estoque (um único formulário no sistema). */}
      <ModalMP open={modalMP} editando={null} onClose={() => setModalMP(false)}
        onSalvar={async dados => {
          const mp: any = await criarMateriaPrima(dados);
          // já entra na lista de matérias-primas do produto, com quantidade 1 (ajuste na tabela abaixo)
          setBom(prev => prev.some(b => b.materia_id === mp.id) ? prev : [
            ...prev,
            {
              produto_id: '',
              materia_id: mp.id,
              quantidade: 1,
              materias_primas: { id: mp.id, nome: mp.nome, unidade: mp.unidade ?? 'un', custo_unitario: Number(mp.custo_unitario ?? 0) },
            },
          ]);
          toast.success(`"${mp.nome}" criada e adicionada ao produto — ajuste a quantidade na lista.`);
        }} />

      <div className="p-3 md:p-6 space-y-4 md:space-y-6">
        {!isNovo && (produtos.find(x => x.id === produtoId) as any)?.precisa_revisao && (
          <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-2.5 text-xs text-amber-300">
            Produto importado de outro sistema — complete a máquina, o tempo e as matérias-primas e salve. O aviso some ao salvar.
          </div>
        )}
        {/* Header */}
        <div className="flex items-center gap-2 md:gap-4">
          <button onClick={fecharDetalhe}
            className="text-gray-400 hover:text-white bg-gray-800 hover:bg-gray-700 w-9 h-9 rounded-lg flex items-center justify-center transition-all">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-lg md:text-xl font-black text-white truncate">
              {isNovo ? 'Novo Produto' : (form as any).nome || 'Editar Produto'}
            </h1>
            <p className="text-gray-500 text-sm">
              {isNovo ? 'Preencha os dados e salve' : 'Edite e salve — retorna automaticamente à lista'}
            </p>
          </div>
          <button onClick={handleSalvar} disabled={isSaving || !(form as any).nome?.trim()}
            className="bg-green-600 hover:bg-green-500 disabled:opacity-40 text-white px-4 md:px-6 py-2.5 rounded-xl font-bold text-sm transition-all flex items-center gap-2 flex-shrink-0">
            <Save className="w-4 h-4" /> {isSaving ? 'Salvando...' : 'Salvar'}
          </button>
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 md:gap-6">
          <div className="xl:col-span-2 space-y-3 md:space-y-5 min-w-0">

            {/* ── Dados Básicos ── */}
            <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 md:p-5">
              <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-4 flex items-center gap-1.5">
                <ClipboardList className="w-3.5 h-3.5" /> Dados Básicos
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-12 gap-x-2 md:gap-x-3 gap-y-2 md:gap-y-2.5">
                <div className="col-span-2 md:col-span-12">
                  <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">Nome *</label>
                  <input value={(form as any).nome} onChange={e => setF('nome', e.target.value)}
                    className={IN} placeholder="Ex: Lona Fosca" />
                </div>
                <div className="md:col-span-3">
                  <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">SKU</label>
                  <input value={(form as any).sku ?? ''} onChange={e => setF('sku', e.target.value)} className={IN} />
                </div>
                {/* Categoria */}
                <div className="col-span-2 md:col-span-5">
                  <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">Categoria</label>
                  <CategoriaSelector tipo="produto" value={(form as any).categoria_id ?? ''} onChange={v => setF('categoria_id', v || null)} />
                </div>
                <div className="md:col-span-4">
                  <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">Status</label>
                  <DarkSelect
                    value={(form as any).status}
                    onChange={v => setF('status', v)}
                    allowEmpty={false}
                    options={[
                      { value: 'rascunho', label: 'Rascunho' },
                      { value: 'ativo', label: 'Ativo' },
                      { value: 'inativo', label: 'Inativo' },
                    ]}
                  />
                </div>
                <div className="md:col-span-5">
                  <label className="text-xs font-bold text-gray-400 uppercase mb-1.5 flex items-center gap-1.5">
                    Tempo de Produção
                    <HelpTooltip texto="Só o tempo em que você ou a máquina estão realmente trabalhando pra fazer 1 unidade (ex.: 20 min). É o que gera o overhead no custo: custos fixos por hora × esse tempo + depreciação das máquinas escolhidas. NÃO coloque prazo de entrega nem tempo de espera aqui — pra isso use o campo 'Prazo de entrega'." />
                  </label>
                  <TempoProducaoInput valor={(form as any).tempo_producao ?? ''} onChange={v => setF('tempo_producao', v)} />
                </div>
                <div className="md:col-span-4">
                  <label className="text-xs font-bold text-gray-400 uppercase mb-1.5 flex items-center gap-1.5">
                    Prazo de entrega
                    <HelpTooltip texto="Em quantos dias úteis você entrega esse produto ao cliente (ex.: 2). É só informativo — NÃO entra no custo nem no preço. Deixe em branco se não tiver prazo fixo." />
                  </label>
                  <div className="flex items-center gap-2">
                    <InteiroInput value={(form as any).prazo_entrega_dias ?? ''} placeholder="0"
                      onChange={v => setF('prazo_entrega_dias', v > 0 ? v : null)}
                      className={IN + ' text-center'} />
                    <span className="text-xs text-gray-500 whitespace-nowrap">dias úteis</span>
                  </div>
                </div>
                <div className="col-span-2 md:col-span-12">
                  <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">Descrição</label>
                  <AutoTextarea value={(form as any).descricao ?? ''} onChange={v => setF('descricao', v)}
                    minRows={2} className={IN} />
                </div>
              </div>

              {/* ── Unidade de medida + Tipo — lado a lado, numa única linha ── */}
              <div className="mt-3 md:mt-5 pt-3 md:pt-4 border-t border-gray-700 grid grid-cols-1 sm:grid-cols-2 gap-3 md:gap-4">
                {/* Unidade de medida: Unidade vs m² */}
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">Unidade de Medida</label>
                  <div className="flex gap-2">
                    <button onClick={() => setF('unidade_medida', 'unidade')}
                      className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-bold border transition-all ${
                        !porM2
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-white'
                      }`}>
                      <Package className="w-3.5 h-3.5 flex-shrink-0" /> Por Unidade
                    </button>
                    <button onClick={() => setF('unidade_medida', 'm2')}
                      className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-bold border transition-all ${
                        porM2
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-white'
                      }`}>
                      <Ruler className="w-3.5 h-3.5 flex-shrink-0" /> Por m²
                    </button>
                  </div>
                </div>

                {/* Tipo: Próprio vs Terceirizado */}
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase mb-1.5 flex items-center gap-1.5">
                    Tipo de Produto
                    <HelpTooltip texto="Próprio: você mesmo produz, o custo vem da receita (BOM) + mão de obra + overhead. Terceirizado: você compra pronto de outro fornecedor — aparece na tela de Serviços e o custo é só o valor que você paga a esse fornecedor." />
                  </label>
                  <div className="flex gap-2">
                    <button onClick={() => { setF('terceirizado', false); setF('terc_parcial', false); }}
                      className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-bold border transition-all ${
                        !terceirizado && !misto
                          ? 'bg-green-600 border-green-500 text-white'
                          : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-white'
                      }`}>
                      <Factory className="w-3.5 h-3.5 flex-shrink-0" /> Próprio
                    </button>
                    <button onClick={() => { setF('terceirizado', true); setF('terc_parcial', false); }}
                      className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-bold border transition-all ${
                        terceirizado
                          ? 'bg-yellow-600 border-yellow-500 text-white'
                          : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-white'
                      }`}>
                      <Handshake className="w-3.5 h-3.5 flex-shrink-0" /> Terceirizado
                    </button>
                    <button onClick={() => { setF('terceirizado', false); setF('terc_parcial', true); }}
                      className={`flex-1 flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg text-xs font-bold border transition-all ${
                        misto
                          ? 'bg-purple-600 border-purple-500 text-white'
                          : 'bg-gray-800 border-gray-700 text-gray-400 hover:text-white'
                      }`}>
                      <Handshake className="w-3.5 h-3.5 flex-shrink-0" /> Misto
                    </button>
                  </div>
                </div>

                {porM2 && (
                  <div className="sm:col-span-2 bg-blue-500/10 border border-blue-500/20 rounded-lg px-3 py-3 space-y-2.5">
                    <p className="text-xs text-blue-300">
                      No orçamento, o sistema pedirá a área (m²) para calcular o total automaticamente.
                    </p>
                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-blue-500/20">
                      <div>
                        <p className="text-xs font-bold text-white">Aparece na aba "m² Material" do Orçamento?</p>
                        <p className="text-[10px] text-gray-400">
                          Ligado: some direto na aba de material (tipo "Adesivo de Papel"), com largura/altura livres.
                          Desligado: só aparece na aba "Catálogo" normal.
                        </p>
                      </div>
                      <button type="button" onClick={() => setF('por_metro_quadrado', !(form as any).por_metro_quadrado)}
                        className={`flex-shrink-0 w-11 h-6 rounded-full relative transition-all ${
                          (form as any).por_metro_quadrado ? 'bg-green-600' : 'bg-gray-700'
                        }`}>
                        <div className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all`}
                          style={{ left: (form as any).por_metro_quadrado ? 22 : 2 }} />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-3 pt-2 border-t border-blue-500/20">
                      <div>
                        <p className="text-xs font-bold text-white">Aparece no Orçamento de Placa?</p>
                        <p className="text-[10px] text-gray-400">
                          Ligado (padrão): some como opção de material no passo "Material" do orçamento de Placa.
                          Desligado: continua disponível no resto do sistema, só não aparece ali.
                        </p>
                      </div>
                      <button type="button" onClick={() => setF('usar_em_orcamento_placa', !(form as any).usar_em_orcamento_placa)}
                        className={`flex-shrink-0 w-11 h-6 rounded-full relative transition-all ${
                          (form as any).usar_em_orcamento_placa !== false ? 'bg-green-600' : 'bg-gray-700'
                        }`}>
                        <div className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all`}
                          style={{ left: (form as any).usar_em_orcamento_placa !== false ? 22 : 2 }} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* ── Loja virtual ── */}
            <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 md:p-5">
              <div className="flex items-center justify-between gap-3 md:gap-4">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white">Aparece no site (loja virtual)?</p>
                  <p className="text-[10px] text-gray-400">
                    Ligado: o produto aparece no site da loja. Fotos, descrição, medidas e envio são cadastrados só lá.
                    Produtos por m² aparecem sem preço (pedido fechado pelo WhatsApp).
                  </p>
                </div>
                <button type="button" onClick={() => setF('publicar_no_catalogo', !(form as any).publicar_no_catalogo)}
                  className={`flex-shrink-0 w-11 h-6 rounded-full relative transition-all ${
                    (form as any).publicar_no_catalogo ? 'bg-green-600' : 'bg-gray-700'
                  }`}>
                  <div className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all`}
                    style={{ left: (form as any).publicar_no_catalogo ? 22 : 2 }} />
                </button>
              </div>
            </div>

            {/* ── Parte terceirizada (produto misto) ── */}
            {misto && (
              <div className="bg-purple-500/10 border border-purple-500/20 rounded-xl p-3 md:p-5">
                <h3 className="text-xs font-bold text-purple-300 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                  <Handshake className="w-3.5 h-3.5" /> Parte terceirizada (produto misto)
                </h3>
                <p className="text-xs text-purple-200/80 mb-3">
                  A parte própria usa os custos/BOM abaixo. A parte terceirizada soma ao custo e é a única que aparece no Fechamento de fornecedor.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 md:gap-4">
                  <div>
                    <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">O que é terceirizado</label>
                    <input value={(form as any).terc_nome ?? ''} onChange={e => setF('terc_nome', e.target.value)}
                      className={IN} placeholder="Ex: Impressão adesivo vinil" />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">Custo do fornecedor {porM2 ? '(R$/m²)' : '(R$/un)'}</label>
                    <MoneyInput value={(form as any).terc_custo ?? 0} onChange={v => setF('terc_custo', v)} className={IN} />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">Fornecedor padrão</label>
                    <DarkSelect value={(form as any).terc_fornecedor_id ?? ''} onChange={v => setF('terc_fornecedor_id', v || null)} searchable placeholder="Escolha (pode trocar no fechamento)"
                      options={fornecedoresLista.filter(f => f.ativo !== false).map(f => ({ value: f.id, label: f.nome }))} />
                  </div>
                </div>
              </div>
            )}

            {/* ── Máquinas (produto próprio) ── */}
            {!terceirizado && (
              <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 md:p-5">
                <div className="flex items-center justify-between gap-2 flex-wrap mb-3 md:mb-4">
                  <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
                    <Factory className="w-3.5 h-3.5" /> Máquinas Utilizadas
                  </h3>
                  {maquinas.length > 0 && (
                    <span className="text-[10px] font-bold text-yellow-400 bg-yellow-500/10 border border-yellow-500/20 px-2 py-1 rounded-lg">
                      Custo das máquinas: {fmtBRL(totalMaquinas)}
                    </span>
                  )}
                </div>
                <MaquinasEditor maquinas={maquinas} disponiveis={deprs} custos={custosEquip} tempoHoras={tempoHoras}
                  tempos={maquinasTempo} onChange={setMaquinas}
                  onTempoChange={(nome, horas) => setMaquinasTempo(t => {
                    const { [nome]: _removido, ...resto } = t;
                    return horas == null ? resto : { ...resto, [nome]: horas };
                  })} />
              </div>
            )}

            {/* ── Custos adicionais (produto próprio) ── */}
            {!terceirizado && (
              <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 md:p-5">
                <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-4 flex items-center gap-1.5">
                  <Briefcase className="w-3.5 h-3.5" /> Custos Adicionais {porM2 && <span className="text-blue-400">(por m²)</span>}
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 md:gap-4">
                  {([
                    { field: 'custo_mao_obra',    label: porM2 ? 'Mão de Obra (R$/m²)' : 'Mão de Obra (R$)' },
                    { field: 'custo_acabamento',  label: porM2 ? 'Acabamento (R$/m²)'  : 'Acabamento (R$)' },
                    { field: 'custo_operacional', label: porM2 ? 'Outros (R$/m²)'      : 'Outros (R$)' },
                  ] as const).map(({ field, label }) => (
                    <div key={field}>
                      <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">{label}</label>
                      <MoneyInput
                        value={(form as any)[field] ?? 0}
                        onChange={v => setF(field, v)}
                        className={IN} />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ── BOM (produto próprio) ── */}
            {!terceirizado && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <h3 className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                    Matérias-Primas (BOM) {porM2 && <span className="text-blue-400 normal-case">— quantidades por m²</span>}
                  </h3>
                  <button onClick={() => setModalMP(true)}
                    className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 bg-blue-600/20 hover:bg-blue-600/40 border border-blue-500/30 text-blue-400 rounded-lg transition-all">
                    <Plus className="w-3.5 h-3.5" /> Nova Matéria-Prima
                  </button>
                </div>
                {bomLoading
                  ? <div className="text-gray-500 animate-pulse p-4">Carregando BOM...</div>
                  : <BomEditor bom={bom} materias={materias} onChange={setBom} porMetroQuadrado={porM2} />
                }
              </div>
            )}

            {/* ── Custo terceirizado ── */}
            {terceirizado && (
              <div className="bg-yellow-500/10 border border-yellow-500/20 rounded-xl p-3 md:p-5">
                <h3 className="text-xs font-bold text-yellow-400 uppercase tracking-wider mb-3 flex items-center gap-1.5">
                  <Handshake className="w-3.5 h-3.5" /> Produto Terceirizado
                </h3>
                <p className="text-xs text-yellow-300 mb-4">
                  {porM2
                    ? 'Informe o custo de aquisição por m². O total será calculado multiplicando pela área informada no orçamento.'
                    : 'Informe o custo de aquisição por unidade.'}
                </p>
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">
                    Custo de Aquisição {porM2 ? '(R$/m²)' : '(R$)'}
                  </label>
                  <MoneyInput
                    value={(form as any).custo_operacional ?? 0}
                    onChange={v => setF('custo_operacional', v)}
                    className={IN} placeholder={porM2 ? 'Custo por m²' : 'Custo por unidade'} />
                </div>
              </div>
            )}
          </div>

          {/* ── Painel de Precificação ── */}
          <div className="xl:col-span-1 min-w-0">
            {/* Resumo do custo das máquinas */}
            {maquinas.length > 0 && (
              <div className="bg-[#1f2937] border border-yellow-500/20 rounded-xl p-4 mb-4">
                <p className="text-[10px] font-bold text-yellow-400 uppercase mb-2 flex items-center gap-1.5">
                  <Factory className="w-3.5 h-3.5" /> Custo das Máquinas
                </p>
                <div className="space-y-1.5">
                  {maquinas.map(nome => {
                    const d = deprs.find(x => x.nome === nome);
                    if (!d) return null;
                    const horaMaq = custosEquip[d.id]?.hora.total ?? 0;
                    const horas   = maquinasTempo[nome] ?? tempoHoras;
                    return (
                      <div key={nome} className="flex justify-between text-xs">
                        <span className="text-gray-400 truncate max-w-28">{nome}</span>
                        <span className="text-yellow-300 font-bold ml-1 flex-shrink-0">
                          {horas > 0 ? fmtBRL(horas * horaMaq) : fmtBRL(horaMaq) + '/h'}
                        </span>
                      </div>
                    );
                  })}
                  {maquinas.length > 1 && (
                    <div className="flex justify-between text-xs border-t border-gray-700 pt-1.5 mt-1">
                      <span className="text-gray-300 font-bold">Total</span>
                      <span className="text-yellow-400 font-black">{fmtBRL(totalMaquinas)}</span>
                    </div>
                  )}
                </div>
              </div>
            )}

            {porM2 && (
              <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4 mb-4">
                <p className="text-[10px] font-bold text-blue-400 uppercase mb-1 flex items-center gap-1.5">
                  <Ruler className="w-3.5 h-3.5" /> Produto por m²
                </p>
                <p className="text-xs text-blue-300">
                  Todos os custos e o preço de venda abaixo são <strong>por metro quadrado</strong>.
                  No orçamento, informe a área para calcular o total.
                </p>
              </div>
            )}

            <PrecPanel
              custos={custos}
              preco={Number((form as any).preco_venda ?? 0)}
              onPrecoChange={v => setF('preco_venda', v)}
              gc={gcData}
              tempo={tempoHoras}
            />

            {porM2 && (
              <div className="mt-3 bg-gray-800/40 border border-gray-700 rounded-xl p-3 text-xs text-gray-400 space-y-1">
                <p className="font-bold text-gray-300">Exemplo de cálculo no orçamento:</p>
                <p>Área: 2,500 m² × {fmtBRL(Number((form as any).preco_venda ?? 0))}/m²</p>
                <p className="text-white font-bold">= {fmtBRL((Number((form as any).preco_venda ?? 0)) * 2.5)}</p>
              </div>
            )}
          </div>
        </div>
      </div>
      <ConfirmModal />
    </>
  );
}
