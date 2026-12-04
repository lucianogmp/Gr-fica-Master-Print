// Recebe os dados do coletor instalado nos computadores da gráfica.
// Autenticação própria: cabeçalho x-coletor-token (hash guardado no banco).
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const txt = (v: unknown, max = 300) => (v == null ? null : String(v).slice(0, max));
const num = (v: unknown) => (v === null || v === '' || !Number.isFinite(Number(v)) ? null : Math.trunc(Number(v)));
const lista = (v: unknown, max: number): any[] => (Array.isArray(v) ? v : v ? [v] : []).slice(0, max);
const norm = (s: string) => s.trim().toLowerCase();

async function sha256(s: string) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ erro: 'Método não permitido' }, 405);
  const token = req.headers.get('x-coletor-token') ?? '';
  const { data: t } = await db.from('impressora_coletor_token').select('token_hash').eq('id', 1).maybeSingle();
  if (!token || !t || (await sha256(token)) !== t.token_hash) return json({ erro: 'Código inválido' }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ erro: 'JSON inválido' }, 400); }
  const computador = txt(body.computador, 80);
  if (!computador) return json({ erro: 'computador obrigatório' }, 400);
  const consultaRede = body.consulta_rede === true;

  const { data: imps, error: eImp } = await db.from('impressoras').select('id, ip, nome, nomes_windows').eq('ativo', true);
  if (eImp) return json({ erro: eImp.message }, 500);
  const achar = (nome: string, ip?: string | null) =>
    imps!.find(i => ip && i.ip === ip) ??
    imps!.find(i => [i.nome, ...(i.nomes_windows ?? [])].some((n: string) => norm(n) === norm(nome)));

  const fila = lista(body.fila, 50).map(f => ({
    impressora: txt(f.impressora, 120), documento: txt(f.documento), usuario: txt(f.usuario, 80),
    paginas: num(f.paginas), status: txt(f.status, 120),
    impressora_id: achar(String(f.impressora ?? ''), f.ip)?.id ?? null,
  }));
  const { error: eComp } = await db.from('impressora_computadores').upsert({
    computador, consulta_rede: consultaRede, fila, versao: txt(body.versao, 20),
    ultima_comunicacao: new Date().toISOString(),
  });
  if (eComp) return json({ erro: eComp.message }, 500);

  const trabalhos = lista(body.trabalhos, 200)
    .filter(j => num(j.registro_id) !== null && !Number.isNaN(Date.parse(j.impresso_em)))
    .map(j => ({
      impressora_id: achar(String(j.impressora ?? ''), j.ip)?.id ?? null,
      impressora_nome: txt(j.impressora, 120) ?? '?', computador,
      usuario: txt(j.usuario, 80), documento: txt(j.documento),
      paginas: num(j.paginas), tamanho_bytes: num(j.tamanho_bytes),
      registro_id: num(j.registro_id), impresso_em: new Date(j.impresso_em).toISOString(),
    }));
  if (trabalhos.length) {
    const { error } = await db.from('impressoes')
      .upsert(trabalhos, { onConflict: 'computador,registro_id,impresso_em', ignoreDuplicates: true });
    if (error) return json({ erro: error.message }, 500);
  }

  if (consultaRede) {
    const dia = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
    for (const l of lista(body.leituras, 30)) {
      if (!imps!.some(i => i.id === l.id)) continue;
      const online = l.online === true;
      const contador = num(l.contador_total);
      const dados: Record<string, unknown> = {
        online, status_codigo: num(l.status_codigo), mensagem: txt(l.mensagem, 200),
        ultima_leitura: new Date().toISOString(),
      };
      if (online) {
        dados.modelo = txt(l.modelo, 120);
        if (contador !== null) dados.contador_total = contador;
        dados.suprimentos = lista(l.suprimentos, 20).map(s => ({ nome: txt(s.nome, 120), nivel: num(s.nivel), maximo: num(s.maximo) }));
      }
      const { error } = await db.from('impressoras').update(dados).eq('id', l.id);
      if (error) return json({ erro: error.message }, 500);
      if (online && contador !== null) {
        const { data: lt } = await db.from('impressora_leituras').select('contador_inicio').eq('impressora_id', l.id).eq('dia', dia).maybeSingle();
        await db.from('impressora_leituras').upsert({ impressora_id: l.id, dia, contador_inicio: lt?.contador_inicio ?? contador, contador_fim: contador });
      }
    }
  }

  return json({ ok: true, impressoras: consultaRede ? imps!.filter(i => i.ip).map(i => ({ id: i.id, ip: i.ip })) : [] });
});
