import { createClient } from '@supabase/supabase-js';
import toast from 'react-hot-toast';

// No Vite, usamos import.meta.env
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

/**
 * O Supabase corta qualquer consulta em 1.000 linhas, sem avisar (vale em todos os planos).
 * Este "fetch" resolve isso em TODO o sistema, inclusive em telas futuras: se uma leitura (GET) volta
 * com exatamente 1.000 linhas, ele busca as páginas seguintes sozinho e devolve tudo junto.
 * Se não conseguir (ex.: tabela sem coluna "id"), devolve o que veio e mostra um aviso na tela,
 * para nunca ficar errado em silêncio.
 */
async function fetchSemLimite(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const resp = await fetch(input, init);
  try {
    const req = typeof input === 'object' && 'url' in input ? (input as Request) : null;
    const urlTxt = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
    const url = new URL(urlTxt);
    const metodo = (init?.method ?? req?.method ?? 'GET').toUpperCase();
    if (metodo !== 'GET' || !url.pathname.startsWith('/rest/v1/') || url.pathname.startsWith('/rest/v1/rpc/')) return resp;
    const headers = new Headers(init?.headers ?? req?.headers);
    if (headers.has('Range') || url.searchParams.has('limit') || url.searchParams.has('offset')) return resp;
    if ((headers.get('Accept') ?? '').includes('vnd.pgrst.object')) return resp;
    if (!resp.ok || !(resp.headers.get('content-type') ?? '').includes('json')) return resp;
    const primeira = await resp.clone().json();
    const TAM = 1000;
    if (!Array.isArray(primeira) || primeira.length !== TAM) return resp;

    // ordem estável (a ordem pedida + id) para as páginas não repetirem nem pularem linhas
    const url2 = new URL(url.href);
    const ordem = url2.searchParams.get('order');
    url2.searchParams.set('order', ordem ? `${ordem},id.asc` : 'id.asc');
    const todas: unknown[] = [];
    for (let de = 0; de < 200 * TAM; de += TAM) {
      const h = new Headers(headers);
      h.set('Range-Unit', 'items');
      h.set('Range', `${de}-${de + TAM - 1}`);
      const r = await fetch(url2.href, { method: 'GET', headers: h, signal: init?.signal });
      if (!r.ok) throw new Error(`página ${de}: ${r.status}`);
      const pedaco = await r.json();
      todas.push(...pedaco);
      if (pedaco.length < TAM) break;
    }
    const saida = new Headers();
    saida.set('content-type', resp.headers.get('content-type') ?? 'application/json');
    const total = resp.headers.get('content-range')?.split('/')[1] ?? '*';
    saida.set('content-range', `0-${todas.length - 1}/${total}`);
    return new Response(JSON.stringify(todas), { status: 200, headers: saida });
  } catch (e) {
    console.warn('[supabase] lista com 1.000 linhas e não foi possível buscar o restante:', e);
    toast.error('Atenção: uma lista passou de 1.000 itens e pode estar incompleta. Avise o suporte.', { id: 'limite-1000' });
    return resp;
  }
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey, { global: { fetch: fetchSemLimite } });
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
