// src/components/Layout.tsx
import { limparPersistentes } from '../hooks/usePersistente';
import { useState, useEffect } from 'react';
import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom';
import { ConfirmHost } from './ui/ConfirmModal';
import { useAuth } from '../hooks/useAuth';
import { versiculoDoDia } from '../lib/versiculos';
import { useRole } from '../hooks/useRole';
import { ROLES, ROUTE_PERMISSIONS, Role } from '../types/roles';
import { supabase } from '../lib/supabase';
import { EstoqueAlertBanner } from './EstoqueAlertBanner';
import { BackupAlertBanner } from './BackupAlertBanner';
import { rolarParaTopo } from '../hooks/useRolarAoAbrir';
import { useTabelasMobile } from '../hooks/useTabelasMobile';
import { useIniciarNaDashboard } from '../hooks/useIniciarNaDashboard';
import { useTheme } from '../hooks/useTheme';
import { limparAtividade } from '../lib/sessaoInatividade';
import { NotificacoesSino } from './NotificacoesSino';
import { usePedidosSiteNovos } from '../hooks/usePedidosSiteNovos';
import { useBloqueioInatividade } from '../hooks/useBloqueioInatividade';
import { useConfiguracoes } from '../hooks/useConfiguracoes';
import { lerLogoCache, salvarLogoCache, logosDaConfig } from '../lib/logoCache';
import { useRealtimeSync } from '../hooks/useRealtimeSync';
import { unsavedChangesGuard, sairComAviso } from '../lib/unsavedChangesGuard';
import { TrocarSenhaModal } from './TrocarSenhaModal';
import { RascunhosRecuperaveis } from './RascunhosRecuperaveis';
import toast from 'react-hot-toast';
import {
  LayoutDashboard, ShoppingCart, Users, Landmark, FileText,
  Package, Warehouse, Factory, TrendingDown, Settings, Bell, Menu, X,
  ShieldCheck, BarChart3, Moon, Sun, ChevronDown, ChevronRight,
  PlusCircle, ClipboardList, History, Truck,
  Receipt, CreditCard, ArrowUpCircle, ArrowDownCircle, PieChart,
  BookOpen, Tag, DollarSign, Wrench,
  BarChart2, Users2, PackageSearch,
  PhoneCall, Cake,
  Building2, UserCog, Printer, HardDrive,
  Boxes, GitCompare, TrendingUp, FileBarChart2,
  DollarSign as DollarSignIcon,
  FileUp, PanelLeftClose, PanelLeftOpen, CalendarHeart,
  Globe, Calculator, Target, ShoppingBag,
} from 'lucide-react';

const SIDEBAR_COLLAPSED_KEY = 'sidebarCollapsed';

// ─── Tipos ──────────────────────────────────────────────────────────────────

type SubItem = {
  path: string;
  label: string;
  icon: React.ElementType;
};

type MenuItem = {
  path?: string;           // se tiver path direto, não tem sub-itens
  label: string;
  icon: React.ElementType;
  children?: SubItem[];    // sub-itens do accordion
  rota?: string;           // rota base para verificar permissão
};

// ─── Estrutura do Menu ───────────────────────────────────────────────────────

const ALL_MENU: MenuItem[] = [
  {
    path: '/',
    label: 'Dashboard',
    icon: LayoutDashboard,
    rota: '/',
  },

  // ── Produção ──
  {
    path: '/producao',
    label: 'Produção',
    icon: Factory,
    rota: '/producao',
  },

  // ── Orçamentos ──
  {
    path: '/orcamentos',
    label: 'Orçamentos',
    icon: FileText,
    rota: '/orcamentos',
  },

  // ── Vendas ──
  // Histórico, Em Produção e Entregues foram consolidadas dentro de
  // "Pedidos" (mesma lista, com filtro de status cobrindo tudo, incluindo
  // Entregue) — evita telas redundantes fazendo praticamente a mesma coisa.
  {
    label: 'Vendas',
    icon: ShoppingCart,
    rota: '/vendas',
    children: [
      { path: '/vendas/nova',    label: 'Nova Venda', icon: PlusCircle },
      { path: '/vendas/pedidos', label: 'Pedidos',     icon: ClipboardList },
    ],
  },

  // ── Loja virtual (pedidos do site) ──
  {
    label: 'Loja virtual',
    icon: Globe,
    rota: '/loja-virtual',
    children: [
      { path: '/loja-virtual',         label: 'Site',   icon: Globe },
      { path: '/loja-virtual/shopee',  label: 'Shopee', icon: ShoppingBag },
    ],
  },

  // ── CRM ──
  {
    label: 'CRM',
    icon: Users,
    rota: '/crm',
    children: [
      { path: '/crm/clientes',            label: 'Clientes',               icon: Users2 },
      { path: '/crm/contatos',            label: 'Empresas',               icon: Building2 },
      { path: '/crm/aniversariantes',     label: 'Aniversariantes',        icon: Cake },
      { path: '/crm/historico-atendimento', label: 'Histórico de Clientes', icon: History },
    ],
  },

  // ── Financeiro ──
  {
    label: 'Financeiro',
    icon: Landmark,
    rota: '/financeiro',
    children: [
      { path: '/financeiro/lancamentos',  label: 'Lançamentos',        icon: Receipt },
      { path: '/financeiro/receber',      label: 'Contas a Receber',   icon: ArrowDownCircle },
      { path: '/financeiro/pagar',        label: 'Contas a Pagar',     icon: ArrowUpCircle },
      { path: '/financeiro/simulador-impostos', label: 'Simulador de Impostos (teste)', icon: Calculator },
      { path: '/financeiro/fornecedores-fechamento', label: 'Fechar Fornecedor', icon: Truck },
      { path: '/financeiro/fluxo-caixa',  label: 'Fluxo de Caixa',    icon: TrendingUp },
      { path: '/financeiro/resumo',       label: 'Resumo Financeiro',  icon: PieChart },
      { path: '/financeiro/metas',        label: 'Metas e Funil',      icon: Target },
    ],
  },

  // ── Produtos ──
  {
    label: 'Produtos',
    icon: Package,
    rota: '/produtos',
    children: [
      { path: '/produtos/catalogo',   label: 'Catálogo',        icon: BookOpen },
      { path: '/produtos/precos',     label: 'Tabela de Preços', icon: DollarSign },
      { path: '/produtos/servicos',   label: 'Terceirizados',  icon: Wrench },
      { path: '/produtos/datas-comerciais', label: 'Datas Comerciais', icon: CalendarHeart },
    ],
  },

  // ── Estoque ──
  {
    label: 'Estoque',
    icon: Warehouse,
    rota: '/estoque',
    children: [
      { path: '/estoque/atual',     label: 'Estoque Atual', icon: Boxes },
      { path: '/estoque/gerenciar', label: 'Gerenciar',     icon: PackageSearch },
      { path: '/estoque/lista-compras', label: 'Lista de Compras', icon: ShoppingCart },
      { path: '/estoque/historico', label: 'Histórico',     icon: History },
      { path: '/fornecedores',      label: 'Fornecedores',  icon: Truck },
    ],
  },

  // ── Impressoras ──
  {
    path: '/monitoramento-impressoras',
    label: 'Impressoras',
    icon: Printer,
    rota: '/monitoramento-impressoras',
  },

  // ── Gestão de Custos ──
  {
    label: 'Gestão de Custos',
    icon: TrendingDown,
    rota: '/custos',
    children: [
      { path: '/custos/fixos',      label: 'Custos Fixos',     icon: DollarSignIcon },
      { path: '/custos/variaveis',  label: 'Custos Variáveis', icon: GitCompare },
      { path: '/custos/depreciacao', label: 'Equipamentos',    icon: TrendingDown },
      { path: '/custos/resumo',     label: 'Resumo',           icon: PieChart },
      { path: '/custos/serralheria', label: 'Serralheria',     icon: Wrench },
      { path: '/custos/instalacao', label: 'Instalação',       icon: Truck },
    ],
  },

  // ── Relatórios ──
  {
    label: 'Relatórios',
    icon: BarChart3,
    rota: '/relatorios',
    children: [
      { path: '/relatorios/vendas',    label: 'Vendas',    icon: ShoppingCart },
      { path: '/relatorios/financeiro', label: 'Financeiro', icon: FileBarChart2 },
      { path: '/relatorios/producao',  label: 'Produção',  icon: Factory },
      { path: '/relatorios/clientes',  label: 'Clientes',  icon: Users2 },
      { path: '/relatorios/produtos',  label: 'Produtos',  icon: Package },
    ],
  },

  // ── Audit Log (só dono) ──
  {
    path: '/audit-log',
    label: 'Audit Log',
    icon: ShieldCheck,
    rota: '/audit-log',
  },

  // ── Configurações ──
  {
    label: 'Configurações',
    icon: Settings,
    rota: '/configuracoes',
    children: [
      { path: '/configuracoes/empresa',          label: 'Empresa',           icon: Building2 },
      { path: '/configuracoes/usuarios',         label: 'Usuários',          icon: UserCog },
      { path: '/configuracoes/formas-pagamento', label: 'Formas de Pagamento', icon: CreditCard },
      { path: '/configuracoes/impressao',        label: 'Impressão',         icon: Printer },
      { path: '/configuracoes/backup',           label: 'Backup',            icon: HardDrive },
      { path: '/configuracoes/importar-dados',   label: 'Importar Dados',    icon: FileUp },
    ],
  },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Verifica se um caminho está ativo (exato ou sub-rota) */
function isPathActive(pathname: string, path: string): boolean {
  if (path === '/') return pathname === '/';
  // "Site" não fica ativo dentro de /loja-virtual/shopee
  if (path === '/loja-virtual') return pathname === path;
  return pathname === path || pathname.startsWith(path + '/');
}

/** Verifica se qualquer filho está ativo */
function hasActiveChild(pathname: string, children: SubItem[]): boolean {
  return children.some(c => isPathActive(pathname, c.path));
}

// ─── Componente ──────────────────────────────────────────────────────────────

export function Layout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  useRealtimeSync(!!user); // telas se atualizam sozinhas quando algo muda no banco (sem F5)
  const { role, pode } = useRole();
  const { data: siteNovos = 0 } = usePedidosSiteNovos(pode('/loja-virtual'));
  const { isDark, toggleTheme } = useTheme();
  const { data: cfg } = useConfiguracoes();
  // Logo da gráfica: usa o cache do aparelho enquanto a configuração carrega (sem piscar texto/logo antigo)
  const logosCfg = cfg ? logosDaConfig(cfg) : null;
  useEffect(() => { if (logosCfg) salvarLogoCache(logosCfg); }, [logosCfg?.escuro, logosCfg?.claro]);
  const logoSidebar = (logosCfg ?? lerLogoCache())[isDark ? 'escuro' : 'claro'];
  const [menuOpen, setMenuOpen] = useState(false);
  const [trocarSenhaAberto, setTrocarSenhaAberto] = useState(false);

  // Barra lateral recolhida (só ícones) — padrão é recolhida, pra ganhar
  // espaço vertical em telas como orçamento/venda; a escolha do usuário fica
  // salva e volta a mesma na próxima visita.
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    const salvo = localStorage.getItem(SIDEBAR_COLLAPSED_KEY);
    return salvo !== null ? salvo === '1' : true;
  });

  function toggleCollapsed() {
    setCollapsed(prev => {
      const next = !prev;
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      return next;
    });
  }

  // "Recolhida" só existe visualmente no desktop (md+) — no mobile a barra
  // sempre abre cheia por cima do conteúdo, então nada disso deve interferir lá.
  function isDesktopWidth() {
    return typeof window !== 'undefined' && window.innerWidth >= 768;
  }

  // Expande a barra ao clicar num grupo com sub-itens estando recolhida —
  // senão não daria pra ver/acessar os sub-itens de jeito nenhum.
  function expandirSeRecolhido() {
    if (collapsed && isDesktopWidth()) {
      setCollapsed(false);
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, '0');
    }
  }

  // Quais accordions estão abertos (por label)
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => {
    // Abre automaticamente o grupo que contém a rota atual
    const initial = new Set<string>();
    ALL_MENU.forEach(item => {
      if (item.children?.some(c => isPathActive(location.pathname, c.path))) {
        initial.add(item.label);
      }
    });
    return initial;
  });

  const initials = (user?.name ?? 'U').slice(0, 1).toUpperCase();
  const roleInfo = role ? ROLES[role as Role] : null;

  // Fecha menu mobile ao navegar
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);
  useTabelasMobile();
  useIniciarNaDashboard();
  useBloqueioInatividade();
  // Trocou de tela (ex.: abriu uma venda a partir da lista): começa no topo, não onde estava a rolagem da anterior.
  useEffect(() => { rolarParaTopo(); }, [location.pathname]);

  // Abre o grupo correto ao navegar (ex: deep link)
  useEffect(() => {
    ALL_MENU.forEach(item => {
      if (item.children?.some(c => isPathActive(location.pathname, c.path))) {
        setOpenGroups(prev => new Set([...prev, item.label]));
      }
    });
  }, [location.pathname]);

  function toggleGroup(label: string) {
    setOpenGroups(prev => {
      const next = new Set(prev);
      next.has(label) ? next.delete(label) : next.add(label);
      return next;
    });
  }

  // Trocou de tela pelo menu → zera as pesquisas lembradas. Se estava dentro de uma venda/orçamento
  // (tela que não é item do menu) e está voltando pra lista, mantém a pesquisa daquela lista.
  function aoTrocarDeTela(destino: string) {
    const caminhos = new Set<string>();
    ALL_MENU.forEach(i => { if (i.path) caminhos.add(i.path); i.children?.forEach(c => caminhos.add(c.path)); });
    const emDetalhe = !caminhos.has(location.pathname);
    limparPersistentes(emDetalhe ? destino : undefined);
  }

  async function handleLogout() {
    limparPersistentes();
    limparAtividade();
    await supabase.auth.signOut();
    toast.success('Até logo!');
    navigate('/login');
  }

  // Filtra itens sem permissão. Para grupos com sub-itens, mostra o grupo
  // se ao menos UM sub-item for permitido, e dentro dele só os sub-itens
  // que o perfil realmente pode acessar (ex: vendedor vê só "Fluxo de Caixa"
  // dentro do grupo Financeiro, não os demais).
  const menuItems = ALL_MENU
    .map(item => {
      if (!item.children) return item;
      const filhosPermitidos = item.children.filter(c => pode(c.path));
      return { ...item, children: filhosPermitidos };
    })
    .filter(item => {
      if (item.children) return item.children.length > 0;
      const rota = item.rota ?? item.path ?? '/';
      return pode(rota);
    });

  // Label da página atual (para o breadcrumb)
  function getCurrentPageLabel(): string {
    for (const item of ALL_MENU) {
      if (item.path && isPathActive(location.pathname, item.path)) return item.label;
      if (item.children) {
        const child = item.children.find(c => isPathActive(location.pathname, c.path));
        if (child) return `${item.label} › ${child.label}`;
      }
    }
    return 'Dashboard';
  }

  function getCurrentPageIcon(): React.ElementType | null {
    for (const item of ALL_MENU) {
      if (item.path && isPathActive(location.pathname, item.path)) return item.icon;
      if (item.children) {
        const child = item.children.find(c => isPathActive(location.pathname, c.path));
        if (child) return child.icon;
      }
    }
    return LayoutDashboard;
  }

  const CurrentIcon = getCurrentPageIcon();

  // Quem não tem acesso ao Dashboard não vê o versículo do dia lá; mostramos
  // a saudação + versículo aqui na barra do topo (troca à meia-noite).
  const semDashboard = !pode('/');
  const primeiroNome = String(user?.name ?? '').split(/[\s@]/)[0];
  const versiculoTopo = semDashboard ? versiculoDoDia() : null;

  // ── Render ──────────────────────────────────────────────────────────────

  return (
    <div className="flex h-dvh bg-[#111827] text-gray-100 overflow-hidden">
      {/* Backdrop mobile */}
      {menuOpen && (
        <div
          onClick={() => setMenuOpen(false)}
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm md:hidden"
          aria-hidden
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 ${collapsed ? 'md:w-[72px]' : 'md:w-64'} w-64 bg-[#1f2937] border-r border-gray-700 flex flex-col
          transition-all duration-300 ease-out
          md:static md:translate-x-0 md:shadow-none
          ${menuOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full shadow-none'}`}
      >
        {/* Logo */}
        <div className="p-4 border-b border-gray-700 flex-shrink-0 relative">
          <button
            onClick={() => setMenuOpen(false)}
            className="md:hidden absolute top-2 right-2 w-10 h-10 flex items-center justify-center text-gray-400 hover:text-white"
            aria-label="Fechar menu"
          >
            <X className="w-5 h-5" />
          </button>

          {/* Botão de recolher/expandir foi pro rodapé, perto do usuário */}

          <div className={`flex flex-col items-center text-center gap-1.5 ${collapsed ? 'md:pt-1' : ''}`}>
            {logoSidebar ? (
              <img
                src={logoSidebar}
                alt={cfg?.empresa_nome || 'Logo'}
                className={`${collapsed ? 'md:h-8' : 'h-14'} w-auto object-contain transition-all`}
              />
            ) : cfg?.empresa_nome ? (
              <h1 className={`font-black tracking-tighter text-blue-500 ${collapsed ? 'md:text-sm' : 'text-xl'}`}>
                {collapsed ? <span className="md:inline hidden">{cfg.empresa_nome.slice(0, 2).toUpperCase()}</span> : null}
                <span className={collapsed ? 'md:hidden' : ''}>{cfg.empresa_nome}</span>
              </h1>
            ) : null}
            <p className={`text-xs text-gray-400 ${collapsed ? 'md:hidden' : ''}`}>Sistema de Gestão</p>
          </div>
        </div>

        {/* Nav */}
        <nav className={`flex-1 overflow-y-auto py-3 ${collapsed ? 'md:px-2' : 'px-3'} px-3 space-y-0.5`}>
          {menuItems.map((item, idx) => {
            const Icon = item.icon;
            const hasChildren = !!item.children;
            const isOpen = openGroups.has(item.label) && (!collapsed || !isDesktopWidth());
            const anyChildActive = hasChildren && hasActiveChild(location.pathname, item.children!);

            // Separadores visuais antes de Relatórios e Audit Log
            const showSeparator =
              item.rota === '/relatorios' ||
              item.rota === '/audit-log';

            // Item simples (sem filhos)
            if (!hasChildren) {
              const isActive = isPathActive(location.pathname, item.path ?? '/');
              return (
                <div key={item.path}>
                  {showSeparator && <div className="border-t border-gray-700/50 my-2" />}
                  <Link
                    to={item.path!}
                    onClick={e => {
                      if (isActive) { e.preventDefault(); return; }
                      if (unsavedChangesGuard.mensagem) {
                        e.preventDefault();
                        sairComAviso(() => { aoTrocarDeTela(item.path!); navigate(item.path!); setMenuOpen(false); });
                        return;
                      }
                      aoTrocarDeTela(item.path!);
                    }}
                    title={collapsed ? item.label : undefined}
                    className={`flex items-center gap-3 px-3 py-2.5 md:py-2 rounded-lg text-sm font-medium transition-all ${collapsed ? 'md:justify-center md:px-2' : ''} ${
                      isActive
                        ? 'bg-blue-600 text-white shadow-lg'
                        : 'text-gray-300 hover:bg-gray-700/60 hover:text-white'
                    }`}
                  >
                    <span className="relative flex-shrink-0">
                      <Icon className="w-[18px] h-[18px]" />
                      {item.path === '/loja-virtual' && siteNovos > 0 && (
                        <span className={`absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-500 shadow shadow-red-500/60 animate-pulse ${collapsed ? '' : 'md:hidden'}`} />
                      )}
                    </span>
                    <span className={`flex-1 ${collapsed ? 'md:hidden' : ''}`}>{item.label}</span>
                    {item.path === '/loja-virtual' && siteNovos > 0 && (
                      <span className={`bg-red-500 text-white text-[10px] font-black min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center animate-pulse ${collapsed ? 'md:hidden' : ''}`}>
                        {siteNovos}
                      </span>
                    )}
                  </Link>
                </div>
              );
            }

            // Item com accordion
            return (
              <div key={item.label}>
                {showSeparator && <div className="border-t border-gray-700/50 my-2" />}

                {/* Header do grupo */}
                <button
                  onClick={() => { expandirSeRecolhido(); toggleGroup(item.label); }}
                  title={collapsed ? item.label : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 md:py-2 rounded-lg text-sm font-medium transition-all ${collapsed ? 'md:justify-center md:px-2' : ''} ${
                    anyChildActive && !isOpen
                      ? 'text-blue-400 bg-blue-500/10'
                      : 'text-gray-300 hover:bg-gray-700/60 hover:text-white'
                  }`}
                >
                  <span className="relative flex-shrink-0">
                    <Icon className="w-[18px] h-[18px]" />
                    {item.rota === '/loja-virtual' && siteNovos > 0 && !isOpen && (
                      <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-500 shadow shadow-red-500/60 animate-pulse" />
                    )}
                  </span>
                  <span className={`flex-1 text-left ${collapsed ? 'md:hidden' : ''}`}>{item.label}</span>
                  <span className={collapsed ? 'md:hidden' : ''}>
                    {isOpen
                      ? <ChevronDown className="w-4 h-4 text-gray-500 flex-shrink-0" />
                      : <ChevronRight className="w-4 h-4 text-gray-500 flex-shrink-0" />
                    }
                  </span>
                </button>

                {/* Sub-itens */}
                {isOpen && (
                  <div className="mt-0.5 ml-3 pl-3 border-l border-gray-700/70 space-y-0.5">
                    {item.children!.map(child => {
                      const ChildIcon = child.icon;
                      const isActive = isPathActive(location.pathname, child.path);
                      return (
                        <Link
                          key={child.path}
                          to={child.path}
                          onClick={e => {
                            if (isActive) { e.preventDefault(); return; }
                            if (unsavedChangesGuard.mensagem) {
                              e.preventDefault();
                              sairComAviso(() => { aoTrocarDeTela(child.path); navigate(child.path); setMenuOpen(false); });
                              return;
                            }
                            aoTrocarDeTela(child.path);
                          }}
                          className={`flex items-center gap-2.5 px-3 py-2.5 md:py-2 rounded-lg text-xs font-medium transition-all ${
                            isActive
                              ? 'bg-blue-600 text-white shadow-md'
                              : 'text-gray-400 hover:bg-gray-700/60 hover:text-gray-200'
                          }`}
                        >
                          <ChildIcon className="w-3.5 h-3.5 flex-shrink-0" />
                          <span className="flex-1">{child.label}</span>
                          {child.path === '/loja-virtual' && siteNovos > 0 && (
                            <span className="bg-red-500 text-white text-[10px] font-black min-w-[18px] h-[18px] px-1 rounded-full flex items-center justify-center animate-pulse">{siteNovos}</span>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Rodapé: usuário */}
        <div className={`${collapsed ? 'md:p-2' : 'md:p-2.5'} p-2.5 border-t border-gray-700 bg-[#1a222f] flex-shrink-0`}>
          {/* Recolher/expandir — só desktop; fica junto do usuário, mais discreto que lá em cima na logo */}
          <button
            onClick={toggleCollapsed}
            title={collapsed ? 'Expandir menu' : 'Recolher menu'}
            className={`hidden md:flex items-center gap-2 w-full text-[11px] font-medium text-gray-500 hover:text-white hover:bg-gray-700/60 px-2 py-1 rounded-lg transition-all mb-1 ${collapsed ? 'md:justify-center' : ''}`}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4 flex-shrink-0" /> : <PanelLeftClose className="w-4 h-4 flex-shrink-0" />}
            <span className={collapsed ? 'md:hidden' : ''}>Recolher menu</span>
          </button>

          <div className={`flex items-center gap-2 px-1.5 mb-1.5 ${collapsed ? 'md:justify-center md:px-0' : ''}`}>
            <div className="w-7 h-7 rounded-full bg-blue-600 flex items-center justify-center font-bold text-xs flex-shrink-0" title={collapsed ? (user?.name ?? 'Usuário') : undefined}>
              {initials}
            </div>
            <div className={`overflow-hidden flex-1 min-w-0 ${collapsed ? 'md:hidden' : ''}`}>
              <p className="text-xs font-bold text-white flex items-center gap-1.5 leading-tight">
                <span className="truncate">{user?.name ?? 'Usuário'}</span>
                {roleInfo && <span className={`text-[10px] font-bold flex-shrink-0 ${roleInfo.cor}`}>● {roleInfo.label}</span>}
              </p>
              <p className="text-[10px] text-gray-400 truncate leading-tight">{user?.email}</p>
            </div>
          </div>
          <div className={`flex gap-1 ${collapsed ? 'md:flex-col' : ''}`}>
            <button
              onClick={() => setTrocarSenhaAberto(true)}
              title={collapsed ? 'Trocar minha senha' : undefined}
              className="flex-1 text-[11px] text-gray-400 hover:text-white hover:bg-gray-700/60 py-1.5 rounded-lg transition-all font-medium"
            >
              <span className={collapsed ? 'md:hidden' : ''}>Trocar senha</span>
              <span className={collapsed ? 'md:inline hidden' : 'hidden'}>🔑</span>
            </button>
            <button
              onClick={handleLogout}
              title={collapsed ? 'Sair da conta' : undefined}
              className="flex-1 text-[11px] text-gray-400 hover:text-red-400 hover:bg-red-500/10 py-1.5 rounded-lg transition-all font-medium"
            >
              <span className={collapsed ? 'md:hidden' : ''}>Sair da conta</span>
              <span className={collapsed ? 'md:inline hidden' : 'hidden'}>⏻</span>
            </button>
          </div>
        </div>
      </aside>

      <TrocarSenhaModal open={trocarSenhaAberto} onClose={() => setTrocarSenhaAberto(false)} email={user?.email ?? ''} />

      {/* Área Principal */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* Topbar */}
        <header className="h-14 bg-[#1f2937] border-b border-gray-700 flex items-center justify-between gap-2 px-3 md:px-8 flex-shrink-0">
          <div className="flex items-center gap-1 md:gap-3 text-sm min-w-0">
            <button
              onClick={() => setMenuOpen(true)}
              className="md:hidden text-gray-300 hover:text-white -ml-1 w-10 h-10 flex items-center justify-center flex-shrink-0"
              aria-label="Abrir menu"
            >
              <Menu className="w-6 h-6" />
            </button>
            <div className="flex items-center gap-2 truncate min-w-0">
              <span className="text-gray-400 hidden sm:inline">ERP</span>
              <span className="text-gray-600 hidden sm:inline">/</span>
              <span className="text-gray-100 font-medium truncate flex items-center gap-1.5">
                {CurrentIcon && <CurrentIcon className="w-4 h-4 text-gray-400" />}
                {getCurrentPageLabel()}
              </span>
            </div>
            {versiculoTopo && (
              <div
                className="hidden lg:flex items-center gap-2 pl-3 ml-1 border-l border-gray-700 min-w-0 text-xs"
                title={`“${versiculoTopo.texto}” — ${versiculoTopo.ref}`}
              >
                {primeiroNome && <span className="text-gray-200 font-semibold whitespace-nowrap">Olá, {primeiroNome}!</span>}
                <span className="text-amber-300/90 italic truncate">“{versiculoTopo.texto}”</span>
                <span className="text-amber-400 font-bold whitespace-nowrap">— {versiculoTopo.ref}</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 md:gap-4 flex-shrink-0">
            <button
              onClick={toggleTheme}
              className="theme-toggle relative text-gray-300 w-10 h-10 md:w-auto md:h-auto flex items-center justify-center hover:text-white transition-colors"
              aria-label={isDark ? 'Ativar tema claro' : 'Ativar tema escuro'}
            >
              {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
            <NotificacoesSino />
          </div>
        </header>

        {versiculoTopo && (
          <div className="lg:hidden bg-[#1f2937] border-b border-gray-700 px-3 md:px-4 py-1.5 text-xs leading-snug">
            {primeiroNome && <span className="text-gray-200 font-semibold">Olá, {primeiroNome}! </span>}
            <span className="text-amber-300/90 italic">“{versiculoTopo.texto}”</span>
            <span className="text-amber-400 font-bold whitespace-nowrap"> — {versiculoTopo.ref}</span>
          </div>
        )}

        {/* Banner de alertas de estoque */}
        <EstoqueAlertBanner />

        {/* Banner de backup manual atrasado (plano Free não tem backup automático) */}
        <BackupAlertBanner />

        {/* Conteúdo */}
        <main id="conteudo-principal" className="flex-1 overflow-y-auto bg-[#111827]">
          <Outlet />
          <ConfirmHost />
        </main>
        {/* Espaço da barra fixa de seleção (ver BarraInferior.tsx) */}
        <div id="barra-inferior" className="flex-shrink-0" />
        <RascunhosRecuperaveis />
      </div>
    </div>
  );
}
