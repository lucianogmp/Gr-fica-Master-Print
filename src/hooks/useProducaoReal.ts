// Produção mensal de cada equipamento medida pelo contador da impressora vinculada.
// O contador só informa o total da vida da máquina; a produção sai da diferença entre as
// leituras diárias dos últimos 30 dias (com 7+ dias, projetada para um mês).
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';

const DIAS_MINIMOS = 7;
const diaLocal = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(d);

export function useProducaoReal() {
  const { data = {} } = useQuery({
    queryKey: ['impressoras', 'producao-real'],
    queryFn: async () => {
      const desde = diaLocal(new Date(Date.now() - 29 * 86_400_000));
      const [imps, leit] = await Promise.all([
        // plotter fica de fora: a unidade do contador dela ainda não foi confirmada
        supabase.from('impressoras').select('id, equipamento_id').neq('tipo', 'plotter').not('equipamento_id', 'is', null),
        supabase.from('impressora_leituras').select('*').gte('dia', desde),
      ]);
      if (imps.error) throw imps.error;
      if (leit.error) throw leit.error;
      const mapa: Record<string, number> = {};
      for (const i of imps.data ?? []) {
        const l = (leit.data ?? []).filter((x: any) => x.impressora_id === i.id);
        if (!l.length) continue;
        const primeiro = l.map((x: any) => x.dia as string).sort()[0];
        const dias = Math.round((Date.parse(diaLocal(new Date())) - Date.parse(primeiro)) / 86_400_000) + 1;
        const paginas = Math.max(...l.map((x: any) => Number(x.contador_fim))) - Math.min(...l.map((x: any) => Number(x.contador_inicio)));
        if (dias >= DIAS_MINIMOS && paginas > 0) mapa[i.equipamento_id as string] = Math.round(paginas / Math.min(dias, 30) * 30);
      }
      return mapa;
    },
  });

  /** Troca a produção digitada pela medida, quando já há leituras suficientes. */
  return function comProducaoReal<T extends { id: string; producao_mes?: number | null }>(eq: T): T {
    return data[eq.id] ? { ...eq, producao_mes: data[eq.id] } : eq;
  };
}
