// src/hooks/useImpressoras.ts — Monitoramento de impressoras (dados enviados pelo coletor)
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';

export interface Suprimento { nome: string; nivel: number | null; maximo: number | null; }
export interface Impressora {
  id: string; nome: string; ip: string | null; tipo: 'jato' | 'laser' | 'plotter'; nomes_windows: string[];
  equipamento_id: string | null; ativo: boolean; online: boolean | null; status_codigo: number | null; mensagem: string | null;
  contador_total: number | null; suprimentos: Suprimento[]; ultima_leitura: string | null;
  /** Contadores detalhados: OIDs escolhidos (mapa) e últimos valores lidos */
  mapa_contadores?: { pb?: string; cor?: string } | null;
  contadores?: { pb?: number; cor?: number } | null;
  snmp_dump?: Record<string, string> | null; snmp_dump_ant?: Record<string, string> | null; snmp_dump_em?: string | null;
}
export interface ItemFila { impressora: string; impressora_id: string | null; documento: string | null; usuario: string | null; paginas: number | null; status: string | null; }
export interface Computador { computador: string; consulta_rede: boolean; fila: ItemFila[]; ultima_comunicacao: string; }
export interface Impressao {
  id: number; impressora_id: string | null; impressora_nome: string; computador: string; usuario: string | null;
  documento: string | null; paginas: number | null; impresso_em: string;
}
export interface Leitura {
  impressora_id: string; dia: string; contador_inicio: number; contador_fim: number;
  det_inicio?: Record<string, number> | null; det_fim?: Record<string, number> | null;
}

const ATUALIZA = 15_000;

/** Sem notícia há mais de 3 minutos = dado velho */
export const recente = (iso: string | null) => !!iso && Date.now() - new Date(iso).getTime() < 3 * 60_000;

function limitesDoMes(mes: string) {
  const [a, m] = mes.split('-').map(Number);
  const ini = new Date(a, m - 1, 1), fim = new Date(a, m, 1);
  const dia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  return { diaIni: dia(ini), diaFim: dia(fim) };
}

/** O histórico de arquivos é apagado do banco depois deste prazo (rotina diária). */
export const DIAS_HISTORICO = 7;

export function useImpressoras(mes: string) {
  const qc = useQueryClient();
  const refazer = () => qc.invalidateQueries({ queryKey: ['impressoras'] });
  const { diaIni, diaFim } = limitesDoMes(mes);

  const impressoras = useQuery({
    queryKey: ['impressoras', 'lista'], refetchInterval: ATUALIZA,
    queryFn: async () => {
      const { data, error } = await supabase.from('impressoras').select('*').order('nome');
      if (error) throw error;
      return (data ?? []) as Impressora[];
    },
  });
  const computadores = useQuery({
    queryKey: ['impressoras', 'computadores'], refetchInterval: ATUALIZA,
    queryFn: async () => {
      const { data, error } = await supabase.from('impressora_computadores').select('*').order('computador');
      if (error) throw error;
      return (data ?? []) as Computador[];
    },
  });
  const historico = useQuery({
    queryKey: ['impressoras', 'historico'], refetchInterval: 60_000,
    queryFn: async () => {
      const desde = new Date(Date.now() - DIAS_HISTORICO * 86_400_000).toISOString();
      const todos: Impressao[] = [];
      for (let de = 0; ; de += 1000) {
        const { data, error } = await supabase.from('impressoes').select('*')
          .gte('impresso_em', desde)
          .order('impresso_em', { ascending: false }).range(de, de + 999);
        if (error) throw error;
        todos.push(...((data ?? []) as Impressao[]));
        if (!data || data.length < 1000) return todos;
      }
    },
  });
  const leituras = useQuery({
    queryKey: ['impressoras', 'leituras', mes],
    queryFn: async () => {
      const { data, error } = await supabase.from('impressora_leituras').select('*').gte('dia', diaIni).lt('dia', diaFim);
      if (error) throw error;
      return (data ?? []) as Leitura[];
    },
  });
  const salvar = useMutation({
    mutationFn: async ({ id, dados }: { id: string | null; dados: Partial<Impressora> }) => {
      const { error } = id
        ? await supabase.from('impressoras').update(dados).eq('id', id)
        : await supabase.from('impressoras').insert(dados);
      if (error) throw error;
    },
    onSuccess: () => { refazer(); toast.success('Impressora salva!'); },
    onError: (e: any) => toast.error(e.message),
  });

  async function gerarCodigo(): Promise<string | null> {
    const { data, error } = await supabase.rpc('gerar_token_coletor');
    if (error) { toast.error(error.message); return null; }
    return data as string;
  }

  return { impressoras, computadores, historico, leituras, salvar, gerarCodigo };
}
