import { createClient } from '@supabase/supabase-js';

// No Vite, usamos import.meta.env
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
/**
 * O Supabase devolve no máximo 1.000 linhas por consulta — acima disso as linhas mais novas somem
 * em silêncio (foi o que congelou o saldo das contas). Esta função lê tudo, em páginas de 1.000.
 * Uso: await selecionarTudo(() => supabase.from('tabela').select('a,b').gte('data', x))
 */
export async function selecionarTudo<T = any>(
  montar: () => { order: (c: string) => { range: (de: number, ate: number) => PromiseLike<{ data: any[] | null; error: any }> } },
): Promise<{ data: T[]; error: any }> {
  const TAM = 1000;
  const todas: T[] = [];
  for (let de = 0; ; de += TAM) {
    const { data, error } = await montar().order('id').range(de, de + TAM - 1);
    if (error) return { data: todas, error };
    todas.push(...((data ?? []) as T[]));
    if (!data || data.length < TAM) break;
  }
  return { data: todas, error: null };
}
