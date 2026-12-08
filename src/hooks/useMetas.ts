import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import toast from 'react-hot-toast';

export interface Socio { nome: string; pct: number }
export interface SociosConfig { tem_socios: boolean; socios: Socio[]; reserva_caixa: number }

export function useMetaLucro() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['metas-config'],
    queryFn: async (): Promise<number> => {
      const { data } = await supabase.from('metas_config').select('meta_lucro_mensal').eq('id', 'default').maybeSingle();
      return Number(data?.meta_lucro_mensal ?? 0);
    },
  });
  const salvar = useMutation({
    mutationFn: async (v: number) => {
      const { error } = await supabase.from('metas_config').upsert({ id: 'default', meta_lucro_mensal: v, updated_at: new Date().toISOString() });
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['metas-config'] }); toast.success('Meta salva'); },
    onError: (e: any) => toast.error(e.message),
  });
  return { meta: q.data ?? 0, isLoading: q.isLoading, salvar: salvar.mutateAsync };
}

export function useSocios(habilitado: boolean) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['socios-config'],
    enabled: habilitado,
    queryFn: async (): Promise<SociosConfig> => {
      const { data } = await supabase.from('socios_config').select('*').eq('id', 'default').maybeSingle();
      return {
        tem_socios: !!data?.tem_socios,
        socios: Array.isArray(data?.socios) ? (data!.socios as Socio[]) : [],
        reserva_caixa: Number(data?.reserva_caixa ?? 0),
      };
    },
  });
  const salvar = useMutation({
    mutationFn: async (c: SociosConfig) => {
      const { error } = await supabase.from('socios_config').upsert({ id: 'default', ...c, updated_at: new Date().toISOString() });
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['socios-config'] }); toast.success('Sócios salvos'); },
    onError: (e: any) => toast.error(e.message),
  });
  return { config: q.data, isLoading: q.isLoading, salvar: salvar.mutateAsync };
}

export interface OrcFunil { id: string; numero: number | null; cliente_nome: string; status: string; total: number; created_at: string; expirado?: boolean }

/** Orçamentos dos últimos 12 meses (pra taxa de conversão e lista de parados). */
export function useOrcamentosFunil() {
  return useQuery({
    queryKey: ['orcamentos-funil'],
    queryFn: async (): Promise<OrcFunil[]> => {
      const desde = new Date(); desde.setMonth(desde.getMonth() - 12);
      const { data, error } = await supabase.from('orcamentos')
        .select('id, numero, cliente_nome, status, total, created_at')
        .gte('created_at', desde.toISOString()).order('created_at', { ascending: false }).limit(5000);
      if (error) throw error;
      // Orçamentos já apagados automaticamente (30+ dias sem resposta) continuam contando como "sem resposta"
      const { data: exp } = await supabase.from('orcamentos_expirados')
        .select('id, numero, cliente_nome, status, total, created_at').gte('created_at', desde.toISOString()).limit(5000);
      const expirados = ((exp ?? []) as OrcFunil[]).map(o => ({ ...o, status: o.status === 'rascunho' ? 'rascunho' : o.status === 'recusado' ? 'recusado' : 'enviado', expirado: true }));
      return [...((data ?? []) as OrcFunil[]), ...expirados];
    },
    staleTime: 1000 * 60,
  });
}
