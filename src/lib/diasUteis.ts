// src/lib/diasUteis.ts
//
// Dias úteis BANCÁRIOS do Brasil: não conta sábado, domingo nem feriado nacional.
// É o que decide quando o dinheiro do cartão (débito/crédito/boleto) realmente cai na conta.
// Feriados considerados: nacionais fixos (Confraternização, Tiradentes, Trabalho, Independência,
// N. Sra. Aparecida, Finados, Proclamação da República, Consciência Negra, Natal) e os móveis
// (Carnaval segunda e terça, Sexta-feira Santa e Corpus Christi, dias em que os bancos não compensam).
// Feriado estadual/municipal não entra.

const pad = (n: number) => String(n).padStart(2, '0');
const isoDe = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const somaDias = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher) */
function pascoa(ano: number): Date {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia);
}

const cache = new Map<number, Set<string>>();
export function feriadosNacionais(ano: number): Set<string> {
  const c = cache.get(ano);
  if (c) return c;
  const p = pascoa(ano);
  const s = new Set<string>([
    `${ano}-01-01`, `${ano}-04-21`, `${ano}-05-01`, `${ano}-09-07`, `${ano}-10-12`,
    `${ano}-11-02`, `${ano}-11-15`, `${ano}-12-25`,
    ...(ano >= 2024 ? [`${ano}-11-20`] : []),
    isoDe(somaDias(p, -48)), isoDe(somaDias(p, -47)),   // Carnaval (segunda e terça)
    isoDe(somaDias(p, -2)),                              // Sexta-feira Santa
    isoDe(somaDias(p, 60)),                              // Corpus Christi
  ]);
  cache.set(ano, s);
  return s;
}

export function ehDiaUtil(iso: string): boolean {
  const [y, m, dd] = iso.split('-').map(Number);
  const d = new Date(y, m - 1, dd);
  const dow = d.getDay();
  return dow !== 0 && dow !== 6 && !feriadosNacionais(y).has(iso);
}

/** Soma N dias úteis (pula fim de semana e feriado). 0 dias = a própria data. 'YYYY-MM-DD' → 'YYYY-MM-DD'. */
export function somarDiasUteis(dataBase: string, diasUteis: number): string {
  const [y, m, dd] = dataBase.split('-').map(Number);
  let d = new Date(y, m - 1, dd);
  let restantes = Math.max(0, Math.floor(diasUteis));
  while (restantes > 0) {
    d = somaDias(d, 1);
    if (ehDiaUtil(isoDe(d))) restantes--;
  }
  return isoDe(d);
}
