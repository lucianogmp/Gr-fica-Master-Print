// src/components/financeiro/MetricasSemanais.tsx
//
// Métricas de vendas por SEMANA DO MÊS, comparando meses entre si.
// Semanas fixas por dia do mês (pra dar pra comparar mês com mês): S1 = dias 1–7, S2 = 8–14,
// S3 = 15–21, S4 = 22–28, S5 = 29 até o fim do mês (só 1 a 3 dias — por isso existe o modo "média por dia").
// Conta o valor das vendas não canceladas, pela data da venda.
import { useMemo, useState } from 'react';
import {
  ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ReferenceLine,
} from 'recharts';
import { CalendarRange } from 'lucide-react';

const fmtBRL = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const fmtK = (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1).replace('.0', '').replace('.', ',')}k` : String(Math.round(v)));
const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const rotuloMes = (ym: string) => `${NOMES_MES[Number(ym.slice(5, 7)) - 1]}/${ym.slice(2, 4)}`;
const CORES = ['#64748b', '#8b5cf6', '#14b8a6', '#f59e0b', '#ec4899', '#3b82f6'];   // do mais antigo ao mês escolhido (azul)
const SEMANAS = ['S1 (1–7)', 'S2 (8–14)', 'S3 (15–21)', 'S4 (22–28)', 'S5 (29+)'];
const semanaDoDia = (dia: number) => Math.min(Math.floor((dia - 1) / 7), 4);
const diasDaSemana = (ano: number, mes: number, s: number) => {
  const ult = new Date(ano, mes, 0).getDate();
  return Math.max(0, Math.min(ult, (s + 1) * 7 + (s === 4 ? 31 : 0)) - s * 7);
};
const CHAVE_META = 'metricas-semanais-meta';

interface VendaMin { status?: string | null; data_venda?: string | null; created_at?: string | null; valor_total?: number | null; total?: number | null }

export function MetricasSemanais({ vendas, mes }: { vendas: VendaMin[]; mes: string }) {
  const [modo, setModo] = useState<'total' | 'dia'>('total');
  const [qtdMeses, setQtdMeses] = useState(6);
  const [metaTxt, setMetaTxt] = useState(() => { try { return localStorage.getItem(CHAVE_META) ?? ''; } catch { return ''; } });
  const meta = parseFloat(metaTxt.replace(/\./g, '').replace(',', '.')) || 0;

  const meses = useMemo(() => {
    const [y, m] = mes.split('-').map(Number);
    return Array.from({ length: qtdMeses }, (_, i) => {
      const d = new Date(y, m - 1 - (qtdMeses - 1 - i), 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    });
  }, [mes, qtdMeses]);

  // dados[ym] = { semanas: [5], dias: [31 valores por dia], total }
  const dados = useMemo(() => {
    const mapa: Record<string, { semanas: number[]; dias: number[]; total: number }> = {};
    meses.forEach(ym => { mapa[ym] = { semanas: [0, 0, 0, 0, 0], dias: Array(31).fill(0), total: 0 }; });
    vendas.forEach(v => {
      if (v.status === 'cancelado') return;
      const dt = (v.data_venda ?? v.created_at ?? '').slice(0, 10);
      const reg = mapa[dt.slice(0, 7)];
      if (!reg) return;
      const dia = Number(dt.slice(8, 10));
      if (!dia) return;
      const val = Number(v.valor_total ?? v.total ?? 0);
      reg.semanas[semanaDoDia(dia)] += val;
      reg.dias[dia - 1] += val;
      reg.total += val;
    });
    return mapa;
  }, [vendas, meses]);

  const valorSemana = (ym: string, s: number) => {
    const v = dados[ym].semanas[s];
    if (modo === 'total') return v;
    const [y, m] = ym.split('-').map(Number);
    const hoje = new Date();
    // mês atual: a semana em andamento só conta os dias que já passaram
    let dias = diasDaSemana(y, m, s);
    if (ym === `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}`) {
      const passados = Math.max(0, Math.min(hoje.getDate() - s * 7, dias));
      dias = passados;
    }
    return dias > 0 ? v / dias : 0;
  };

  const dadosBarras = SEMANAS.map((nome, s) => {
    const linha: Record<string, string | number> = { semana: nome.split(' ')[0] };
    meses.forEach(ym => { linha[ym] = Math.round(valorSemana(ym, s)); });
    return linha;
  });

  // acumulado por dia (mês atual para no dia de hoje)
  const hojeIso = new Date();
  const ymHoje = `${hojeIso.getFullYear()}-${String(hojeIso.getMonth() + 1).padStart(2, '0')}`;
  const dadosLinha = Array.from({ length: 31 }, (_, i) => {
    const linha: Record<string, string | number | null> = { dia: String(i + 1) };
    meses.forEach(ym => {
      const [y, m] = ym.split('-').map(Number);
      if (i + 1 > new Date(y, m, 0).getDate()) { linha[ym] = null; return; }
      if (ym === ymHoje && i + 1 > hojeIso.getDate()) { linha[ym] = null; return; }
      linha[ym] = Math.round(dados[ym].dias.slice(0, i + 1).reduce((s, x) => s + x, 0));
    });
    return linha;
  });

  const diaQueBateuMeta = (ym: string) => {
    if (!meta) return null;
    let acc = 0;
    for (let i = 0; i < 31; i++) { acc += dados[ym].dias[i]; if (acc >= meta) return i + 1; }
    return null;
  };

  // médias por semana (meses fechados + o escolhido; ignora meses sem venda)
  const comVenda = meses.filter(ym => dados[ym].total > 0);
  const partePorSemana = SEMANAS.map((_, s) => {
    if (!comVenda.length) return 0;
    return comVenda.reduce((acc, ym) => acc + dados[ym].semanas[s] / dados[ym].total, 0) / comVenda.length;
  });
  const melhorSemanaMedia = partePorSemana.indexOf(Math.max(...partePorSemana));
  const anterior = meses[meses.length - 2];
  const atual = meses[meses.length - 1];

  const th = 'px-2 py-1.5 text-center font-bold';
  const tdb = 'px-2 py-1.5 text-center whitespace-nowrap';
  const BTN = (ativo: boolean) => `px-2 py-0.5 rounded-md text-[10px] font-bold border ${ativo ? 'bg-blue-600 border-blue-500 text-white' : 'bg-[#111827] border-gray-700 text-gray-400 hover:text-white'}`;

  return (
    <div className="bg-[#1f2937] border border-gray-700 rounded-xl p-3 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-[10px] font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5">
          <CalendarRange className="w-3.5 h-3.5" /> Vendas por semana do mês — comparando meses
        </h3>
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex gap-1">
            <button className={BTN(modo === 'total')} onClick={() => setModo('total')}>Total da semana</button>
            <button className={BTN(modo === 'dia')} onClick={() => setModo('dia')} title="Divide pelo nº de dias da semana (a S5 tem só 1 a 3 dias)">Média por dia</button>
          </div>
          <div className="flex gap-1">
            {[3, 4, 6].map(n => <button key={n} className={BTN(qtdMeses === n)} onClick={() => setQtdMeses(n)}>{n} meses</button>)}
          </div>
          <label className="text-[10px] text-gray-500 flex items-center gap-1">Meta do mês R$
            <input value={metaTxt} inputMode="decimal" placeholder="opcional"
              onChange={e => { setMetaTxt(e.target.value); try { localStorage.setItem(CHAVE_META, e.target.value); } catch { /* sem storage */ } }}
              className="w-24 bg-[#111827] border border-gray-700 rounded-md px-1.5 py-0.5 text-white text-base md:text-[11px] text-center focus:outline-none focus:border-blue-500" />
          </label>
        </div>
      </div>

      {comVenda.length === 0 ? <p className="text-gray-600 text-xs py-3">Sem vendas nesse período.</p> : (
        <>
          {/* Leituras rápidas */}
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-400">
            <span>Semana que mais vende, em média: <b className="text-white">{SEMANAS[melhorSemanaMedia].split(' ')[0]}</b> <span className="text-gray-500">({Math.round(partePorSemana[melhorSemanaMedia] * 100)}% do mês)</span></span>
            {anterior && dados[anterior].total > 0 && (
              <span>{rotuloMes(atual)} vs {rotuloMes(anterior)}: <b className={dados[atual].total >= dados[anterior].total ? 'text-green-400' : 'text-red-400'}>
                {dados[atual].total >= dados[anterior].total ? '+' : ''}{Math.round(((dados[atual].total - dados[anterior].total) / dados[anterior].total) * 100)}%</b> no mês todo
                <span className="text-gray-500"> (o mês atual ainda está em andamento)</span></span>
            )}
          </div>

          {/* Gráfico 1: semana a semana, uma cor por mês */}
          <div>
            <p className="text-[10px] text-gray-500 mb-1">{modo === 'total' ? 'Vendido em cada semana' : 'Vendido por dia, em média, em cada semana'} — cada cor é um mês (azul = {rotuloMes(atual)})</p>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dadosBarras} margin={{ top: 4, right: 4, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#374151" vertical={false} />
                  <XAxis dataKey="semana" tick={{ fill: '#9ca3af', fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: '#6b7280', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={fmtK} />
                  <Tooltip cursor={{ fill: 'rgba(255,255,255,0.04)' }} contentStyle={{ background: '#111827', border: '1px solid #374151', borderRadius: 8, fontSize: 12 }}
                    formatter={(v, n) => [fmtBRL(Number(v)), rotuloMes(String(n))]} />
                  <Legend formatter={v => rotuloMes(String(v))} wrapperStyle={{ fontSize: 11 }} />
                  {meses.map((ym, i) => (
                    <Bar key={ym} dataKey={ym} fill={CORES[(CORES.length - meses.length + i + CORES.length * 2) % CORES.length] ?? CORES[0]} radius={[3, 3, 0, 0]} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Tabela mês × semana, com a melhor semana de cada mês em verde */}
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-gray-400 border-b border-gray-700">
                  <th className={th + ' text-left'}>Mês</th>
                  {SEMANAS.map(s => <th key={s} className={th}>{s}</th>)}
                  <th className={th}>Total</th>
                  {meta > 0 && <th className={th} title="Dia do mês em que as vendas acumuladas passaram a meta">Bateu a meta</th>}
                </tr>
              </thead>
              <tbody>
                {[...meses].reverse().map(ym => {
                  const sem = dados[ym].semanas;
                  const melhor = Math.max(...sem);
                  const bateu = diaQueBateuMeta(ym);
                  return (
                    <tr key={ym} className={`border-b border-gray-800 last:border-0 ${ym === atual ? 'bg-blue-900/15' : ''}`}>
                      <td className={tdb + ' text-left font-bold text-white'}>{rotuloMes(ym)}</td>
                      {sem.map((v, s) => (
                        <td key={s} className={tdb + (v > 0 && v === melhor ? ' text-green-400 font-black' : ' text-gray-300')}>
                          {v > 0 ? fmtBRL(v) : '—'}
                          {v > 0 && dados[ym].total > 0 && <span className="block text-[9px] text-gray-500 font-normal">{Math.round((v / dados[ym].total) * 100)}%</span>}
                        </td>
                      ))}
                      <td className={tdb + ' font-bold text-white'}>{fmtBRL(dados[ym].total)}</td>
                      {meta > 0 && <td className={tdb + (bateu ? ' text-green-400 font-bold' : ' text-gray-500')}>{bateu ? `dia ${bateu}` : dados[ym].total > 0 ? 'não bateu' : '—'}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Gráfico 2: ritmo do mês (acumulado dia a dia) */}
          <div>
            <p className="text-[10px] text-gray-500 mb-1">Ritmo do mês — quanto já tinha vendido até cada dia (quem sobe mais rápido bate a meta antes){meta > 0 ? '. Linha tracejada = sua meta.' : '. Informe a meta lá em cima para ver a linha dela.'}</p>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={dadosLinha} margin={{ top: 4, right: 8, left: -10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#374151" vertical={false} />
                  <XAxis dataKey="dia" tick={{ fill: '#9ca3af', fontSize: 10 }} axisLine={false} tickLine={false} interval={2} />
                  <YAxis tick={{ fill: '#6b7280', fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={fmtK} />
                  <Tooltip contentStyle={{ background: '#111827', border: '1px solid #374151', borderRadius: 8, fontSize: 12 }}
                    labelFormatter={d => `Até o dia ${d}`} formatter={(v, n) => [fmtBRL(Number(v)), rotuloMes(String(n))]} />
                  <Legend formatter={v => rotuloMes(String(v))} wrapperStyle={{ fontSize: 11 }} />
                  {meta > 0 && <ReferenceLine y={meta} stroke="#22c55e" strokeDasharray="6 4" label={{ value: 'meta', fill: '#22c55e', fontSize: 10, position: 'insideTopLeft' }} />}
                  {[7, 14, 21, 28].map(d => <ReferenceLine key={d} x={String(d)} stroke="#374151" />)}
                  {meses.map((ym, i) => (
                    <Line key={ym} type="monotone" dataKey={ym} connectNulls={false} dot={false}
                      stroke={CORES[(CORES.length - meses.length + i + CORES.length * 2) % CORES.length]}
                      strokeWidth={ym === atual ? 3 : 1.5} strokeOpacity={ym === atual ? 1 : 0.8} />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
