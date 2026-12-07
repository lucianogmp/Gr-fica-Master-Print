export type StatusEstoque = 'ok' | 'baixo' | 'zerado' | 'sem_controle';

export interface MateriaPrima {
  id: string;
  nome: string;
  categoria?: string | null;
  unidade: string;
  saldo: number;
  estoque_minimo: number;
  custo_unitario: number;
  /** Preço de venda de referência (informativo) — não entra em nenhum
   * cálculo automático, é só consulta rápida ao lado do custo. */
  preco_venda?: number | null;
  /** false = item comprado sob medida/encomenda, sem saldo rastreado — não
   * entra em alertas de estoque baixo/zerado nem exige quantidade. Padrão
   * true pra manter o comportamento de sempre em itens já cadastrados. */
  controla_estoque: boolean;
  /** Matéria-prima comprada pronta de fornecedor (ex.: vinil impresso). Não controla estoque; entra no Fechamento de fornecedor. */
  terceirizado?: boolean;
  /** Fornecedor padrão (opcional) — pode ser trocado no fechamento. */
  fornecedor_id?: string | null;
  /** Largura fixa do rolo/bobina em cm (ex: 61, 70, 100, 127) — só relevante
   * pra unidade 'rolo' ou 'm2'. Evita redigitar a largura toda vez que
   * registra um movimento; a calculadora de m² já vem preenchida com isso. */
  largura_padrao_cm?: number | null;
  empresa_id?: string;
  created_at?: string;
}

export interface MovimentoEstoque {
  id: string;
  materia_prima_id: string;        // coluna real no banco
  tipo: 'entrada' | 'saida';
  quantidade: number;
  motivo?: string | null;
  origem?: string | null;
  referencia_id?: string | null;
  created_at: string;
  materias_primas?: {              // join
    nome: string;
    unidade: string;
  };
}

// `cor` fica em hex fixo porque também monta o fundo/borda translúcidos do
// selo (`cor + '15'`/`cor + '40'`) — concatenar um alfa num var() não
// funciona. `corTexto` usa a variável de tema (ver index.css) só pro texto,
// que senão fica claro/pastel demais pra ler no tema claro.
export function statusEstoque(mp: MateriaPrima): { key: StatusEstoque; label: string; cor: string; corTexto: string } {
  if (mp.controla_estoque === false) {
    return { key: 'sem_controle', label: 'Sem controle', cor: '#6b7280', corTexto: 'var(--chart-slate)' };
  }
  const saldo = Number(mp.saldo);
  const min   = Number(mp.estoque_minimo || 0);
  if (saldo <= 0)              return { key: 'zerado', label: 'Zerado', cor: '#ef4444', corTexto: 'var(--chart-red)' };
  if (min > 0 && saldo <= min) return { key: 'baixo',  label: 'Baixo',  cor: '#f59e0b', corTexto: 'var(--chart-amber)' };
  return                               { key: 'ok',     label: 'OK',     cor: '#10b981', corTexto: 'var(--chart-emerald)' };
}
