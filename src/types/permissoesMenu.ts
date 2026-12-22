// src/types/permissoesMenu.ts
// Agrupamento legível das rotas de ROUTE_PERMISSIONS (src/types/roles.ts),
// só pra exibição na tela de permissões por usuário. Se uma rota nova for
// adicionada em ROUTE_PERMISSIONS, adicione ela aqui também pra aparecer
// na tela de Configurações > Usuários > Permissões.

export interface ItemPermissao { rota: string; label: string; }
export interface GrupoPermissao { grupo: string; itens: ItemPermissao[]; }

export const PERMISSOES_MENU: GrupoPermissao[] = [
  { grupo: 'Geral', itens: [
    { rota: '/', label: 'Dashboard' },
  ]},
  { grupo: 'Produção', itens: [
    { rota: '/producao', label: 'Produção (Kanban)' },
  ]},
  { grupo: 'Orçamentos', itens: [
    { rota: '/orcamentos',        label: 'Orçamentos' },
    { rota: '/orcamentos/custos', label: 'Ver custos e gerar PDF de custos' },
  ]},
  { grupo: 'Vendas', itens: [
    { rota: '/vendas',           label: 'Vendas (geral)' },
    { rota: '/vendas/nova',      label: 'Nova Venda' },
    { rota: '/vendas/pedidos',   label: 'Pedidos' },
    { rota: '/vendas/historico', label: 'Histórico' },
    { rota: '/vendas/producao',  label: 'Vendas em Produção' },
    { rota: '/vendas/entregues', label: 'Entregues' },
  ]},
  { grupo: 'Loja virtual', itens: [
    { rota: '/loja-virtual', label: 'Pedidos e relatórios do site' },
    { rota: '/loja-virtual/shopee', label: 'Shopee (pedidos, gráficos e vínculos)' },
  ]},
  { grupo: 'CRM', itens: [
    { rota: '/crm',                       label: 'CRM (geral)' },
    { rota: '/crm/clientes',              label: 'Clientes' },
    { rota: '/crm/contatos',              label: 'Contatos' },
    { rota: '/crm/aniversariantes',       label: 'Aniversariantes' },
    { rota: '/crm/historico-atendimento', label: 'Histórico de Clientes' },
  ]},
  { grupo: 'Financeiro', itens: [
    { rota: '/financeiro',              label: 'Financeiro (geral)' },
    { rota: '/financeiro/lancamentos',  label: 'Lançamentos' },
    { rota: '/financeiro/receber',      label: 'Contas a Receber' },
    { rota: '/financeiro/pagar',        label: 'Contas a Pagar' },
    { rota: '/financeiro/fluxo-caixa',  label: 'Fluxo de Caixa' },
    { rota: '/financeiro/simulador-impostos', label: 'Simulador de Impostos (teste)' },
    { rota: '/financeiro/fornecedores-fechamento', label: 'Fechar Fornecedor' },
    { rota: '/financeiro/resumo',       label: 'Resumo Financeiro' },
    { rota: '/financeiro/metas',        label: 'Metas e Funil' },
  ]},
  { grupo: 'Produtos', itens: [
    { rota: '/produtos',            label: 'Produtos (geral)' },
    { rota: '/produtos/catalogo',   label: 'Catálogo' },
    { rota: '/produtos/categorias', label: 'Categorias' },
    { rota: '/produtos/precos',     label: 'Tabela de Preços' },
    { rota: '/produtos/servicos',   label: 'Terceirizados' },
    { rota: '/produtos/datas-comerciais', label: 'Datas Comerciais' },
  ]},
  { grupo: 'Estoque', itens: [
    { rota: '/estoque',           label: 'Estoque (geral)' },
    { rota: '/estoque/atual',     label: 'Estoque Atual' },
    { rota: '/estoque/gerenciar', label: 'Gerenciar' },
    { rota: '/estoque/historico', label: 'Histórico' },
    { rota: '/estoque/lista-compras', label: 'Lista de Compras' },
    { rota: '/fornecedores',      label: 'Fornecedores' },
  ]},
  { grupo: 'Impressoras', itens: [
    { rota: '/monitoramento-impressoras', label: 'Monitoramento de impressoras' },
  ]},
  { grupo: 'Gestão de Custos', itens: [
    { rota: '/custos',             label: 'Custos (geral)' },
    { rota: '/custos/fixos',       label: 'Custos Fixos' },
    { rota: '/custos/variaveis',   label: 'Custos Variáveis' },
    { rota: '/custos/depreciacao', label: 'Equipamentos' },
    { rota: '/custos/resumo',      label: 'Resumo' },
    { rota: '/custos/serralheria', label: 'Serralheria' },
    { rota: '/custos/instalacao', label: 'Instalação' },
  ]},
  { grupo: 'Relatórios', itens: [
    { rota: '/relatorios',            label: 'Relatórios (geral)' },
    { rota: '/relatorios/vendas',     label: 'Vendas' },
    { rota: '/relatorios/financeiro', label: 'Financeiro' },
    { rota: '/relatorios/producao',   label: 'Produção' },
    { rota: '/relatorios/clientes',   label: 'Clientes' },
    { rota: '/relatorios/produtos',   label: 'Produtos' },
  ]},
  { grupo: 'Administração', itens: [
    { rota: '/audit-log',                       label: 'Audit Log' },
    { rota: '/configuracoes',                   label: 'Configurações (geral)' },
    { rota: '/configuracoes/empresa',            label: 'Empresa' },
    { rota: '/configuracoes/usuarios',           label: 'Usuários' },
    { rota: '/configuracoes/formas-pagamento',   label: 'Formas de Pagamento' },
    { rota: '/configuracoes/impressao',          label: 'Impressão' },
    { rota: '/configuracoes/integracoes',        label: 'Integrações' },
    { rota: '/configuracoes/backup',             label: 'Backup' },
    { rota: '/configuracoes/sistema',            label: 'Sistema' },
  ]},
];
