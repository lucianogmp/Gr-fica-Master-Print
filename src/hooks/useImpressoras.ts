// src/hooks/useImpressoras.ts — Monitoramento de impressoras (dados enviados pelo coletor)
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { supabase } from '../lib/supabase';

export interface Suprimento { nome: string; nivel: number | null; maximo: number | null; }
export interface Impressora {
  id: string; nome: string; ip: string | null; tipo: 'jato' | 'laser' | 'plotter'; nomes_windows: string[];
  ativo: boolean; online: boolean | null; status_codigo: number | null; mensagem: string | null;
  contador_total: number | null; suprimentos: Suprimento[]; ultima_leitura: string | null;
}
export interface ItemFila { impressora: string; impressora_id: string | null; documento: string | null; usuario: string | null; paginas: number | null; status: string | null; }
export interface Computador { computador: string; consulta_rede: boolean; fila: ItemFila[]; ultima_comunicacao: string; }
export interface Impressao {
  id: number; impressora_id: string | null; impressora_nome: string; computador: string; usuario: string | null;
  documento: string | null; paginas: number | null; impresso_em: string;
}
export interface Leitura { impressora_id: string; dia: string; contador_inicio: number; contador_fim: number; }

const ATUALIZA = 15_000;

/** Sem notícia há mais de 3 minutos = dado velho */
export const recente = (iso: string | null) => !!iso && Date.now() - new Date(iso).getTime() < 3 * 60_000;

function limitesDoMes(mes: string) {
  const [a, m] = mes.split('-').map(Number);
  const ini = new Date(a, m - 1, 1), fim = new Date(a, m, 1);
  const dia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  return { ini: ini.toISOString(), fim: fim.toISOString(), diaIni: dia(ini), diaFim: dia(fim) };
}

export function useImpressoras(mes: string, isDono: boolean) {
  const qc = useQueryClient();
  const refazer = () => qc.invalidateQueries({ queryKey: ['impressoras'] });
  const { ini, fim, diaIni, diaFim } = limitesDoMes(mes);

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
    queryKey: ['impressoras', 'historico', mes], refetchInterval: 60_000,
    queryFn: async () => {
      const todos: Impressao[] = [];
      for (let de = 0; ; de += 1000) {
        const { data, error } = await supabase.from('impressoes').select('*')
          .gte('impresso_em', ini).lt('impresso_em', fim)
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
  const custos = useQuery({
    queryKey: ['impressoras', 'custos'], enabled: isDono,
    queryFn: async () => {
      const { data, error } = await supabase.from('impressora_custos').select('*');
      if (error) throw error;
      return Object.fromEntries((data ?? []).map((c: any) => [c.impressora_id, Number(c.custo_pagina)])) as Record<string, number>;
    },
  });

  const salvar = useMutation({
    mutationFn: async ({ id, dados, custo }: { id: string | null; dados: Partial<Impressora>; custo: number }) => {
      const q = id
        ? supabase.from('impressoras').update(dados).eq('id', id)
        : supabase.from('impressoras').insert(dados);
      const { data, error } = await q.select('id').single();
      if (error) throw error;
      const r = await supabase.from('impressora_custos').upsert({ impressora_id: data.id, custo_pagina: custo });
      if (r.error) throw r.error;
    },
    onSuccess: () => { refazer(); toast.success('Impressora salva!'); },
    onError: (e: any) => toast.error(e.message),
  });

  async function gerarCodigo(): Promise<string | null> {
    const { data, error } = await supabase.rpc('gerar_token_coletor');
    if (error) { toast.error(error.message); return null; }
    return data as string;
  }

  return { impressoras, computadores, historico, leituras, custos, salvar, gerarCodigo };
}
