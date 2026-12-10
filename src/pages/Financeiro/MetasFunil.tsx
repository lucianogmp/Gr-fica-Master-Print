// src/pages/Financeiro/MetasFunil.tsx
// Metas (lucro e faturamento), ritmo diário, funil de orçamentos e divisão de lucro entre sócios.
import { useMemo, useState, useEffect } from 'react';
import { Target, Filter, Users, Plus, Trash2, Save, AlertTriangle } from 'lucide-react';
import { useDashboardData } from '../../hooks/useDashboardData';
import { useSaldoContas } from '../../hooks/useContasBancarias';
import { useMetaLucro, useSocios, useOrcamentosFunil, Socio } from '../../hooks/useMetas';
import { useRole } from '../../hooks/useRole';
import { MoneyInput } from '../../components/ui/MoneyInput';
import { PctInput } from '../../components/ui/PctInput';
import { MonthInput } from '../../components/ui/MonthInput';
import { HelpTooltip } from '../../components/ui/HelpTooltip';
import { ehDiaUtil } from '../../lib/diasUteis';

const fmtBRL = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtN = (v: number, d = 1) => v.toLocaleString('pt-BR', { maximumFractionDigits: d });
const IN = 'bg-[#1f2937] border border-gray-700 rounded-lg px-2 py-1.5 text-white text-base md:text-xs focus:outline-none focus:border-blue-500';
const CARD = 'bg-[#1a2332] border border-gray-800 rounded-xl p-3';
const DIAS_SEM_RESPOSTA = 30; // orçamento enviado há mais que isso sem resposta conta como perdido

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Dias úteis (seg–sex, sem feriado nacional) entre duas datas ISO, inclusive. */
function diasUteisEntre(de: string, ate: string): number {
  let n = 0;
  const d = new Date(de + 'T12:00:00'); const fim = new Date(ate + 'T12:00:00');
  while (d <= fim) { if (ehDiaUtil(iso(d))) n++; d.setDate(d.getDate() + 1); }
  return n;
}

function Barra({ pct, cor = 'bg-green-500' }: { pct: number; cor?: string }) {
  return (
    <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
      <div className={`h-full ${cor} transition-all`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
}
function Kpi({ label, valor, sub, cor = 'text-white', ajuda, centro = false }: { label: string; valor: string; sub?: string; cor?: string; ajuda?: string; centro?: boolean }) {
  return (
    <div className={`bg-[#111827] border border-gray-800 rounded-lg px-2.5 py-1.5 ${centro ? 'text-center' : ''}`}>
      <div className={`text-[10px] font-bold text-gray-500 uppercase flex items-center gap-1 ${centro ? 'justify-center' : ''}`}>{label}{ajuda && <HelpTooltip texto={ajuda} />}</div>
      <div className={`text-base font-black ${cor}`}>{valor}</div>
      {sub && <div className="text-[10px] text-gray-500">{sub}</div>}
    </div>
  );
}
function CampoRS({ label, ajuda, children }: { label: string; ajuda?: string; children: React.ReactNode }) {
  return (
    <div>
      <span className="text-[10px] font-bold text-gray-500 uppercase mb-1 flex items-center gap-1">{label}{ajuda && <HelpTooltip texto={ajuda} />}</span>
      <div className="flex items-center gap-1"><span className="text-xs font-bold text-gray-400">R$</span>{children}</div>
    </div>
  );
}

export function MetasFunil() {
  const { isDono } = useRole();
  const [mes, setMes] = useState(() => new Date().toISOString().slice(0, 7));
  const { data: dash } = useDashboardData(mes);
  const { totalGeral } = useSaldoContas();
  const { meta: metaLucro, pct: minhaPct, salvar: salvarMeta } = useMetaLucro();
  const p = minhaPct / 100; // minha participação nos lucros (a meta de lucro é a MINHA parte)
  const { data: orcs = [] } = useOrcamentosFunil();

  const fixos = dash?.custoFixoTotal ?? 0;
  const margem = (dash?.margemContrib ?? 0) / 100;       // margem de contribuição
  const receita = dash?.receitaMes ?? 0;
  const ticket = dash?.ticketMedio ?? 0;
  const pontoEq = dash?.pontoEq ?? 0;

  // ── metas: lucro e faturamento andam juntos (fat = (lucro + fixos) ÷ margem) ──
  const [lucroIn, setLucroIn] = useState(0);
  const [fatIn, setFatIn] = useState(0);
  useEffect(() => { setLucroIn(metaLucro); }, [metaLucro]);
  // lucro da empresa necessário = minha meta ÷ minha participação; faturamento = (lucro da empresa + fixos) ÷ margem
  const fatDe = (l: number) => (margem > 0 ? (l / p + fixos) / margem : 0);
  const lucroDe = (f: number) => (f * margem - fixos) * p;
  useEffect(() => { setFatIn(Math.round(fatDe(lucroIn) * 100) / 100); /* eslint-disable-next-line */ }, [lucroIn, margem, fixos]);
  const sujo = Math.abs(lucroIn - metaLucro) > 0.004;

  const metaFat = fatDe(lucroIn);
  const lucroEmpresaReal = dash?.lucroMes ?? 0;
  const lucroReal = lucroEmpresaReal * p; // minha parte do lucro do mês

  // ── ritmo: dias úteis que faltam no mês ──
  const hoje = iso(new Date());
  const [ano, m] = mes.split('-').map(Number);
  const ini = `${mes}-01`;
  const fimMes = iso(new Date(ano, m, 0));
  const ehMesAtual = mes === hoje.slice(0, 7);
  const mesFuturo = mes > hoje.slice(0, 7);
  const diasTotal = diasUteisEntre(ini, fimMes);
  const diasRest = mesFuturo ? diasTotal : ehMesAtual ? diasUteisEntre(hoje, fimMes) : 0;
  const faltaFat = Math.max(0, metaFat - receita);

  // ── funil ──
  const funil = useMemo(() => {
    const agora = Date.now();
    const calc = (lista: typeof orcs) => {
      const env = lista.filter(o => o.status !== 'rascunho');
      const conv = env.filter(o => o.status === 'convertido');
      const rec = env.filter(o => o.status === 'recusado');
      const idade = (o: { created_at: string }) => (agora - new Date(o.created_at).getTime()) / 86400000;
      const semResp = env.filter(o => o.status === 'enviado' && idade(o) > DIAS_SEM_RESPOSTA);
      const aberto = env.filter(o => o.status === 'enviado' && idade(o) <= DIAS_SEM_RESPOSTA);
      const decididos = conv.length + rec.length + semResp.length;
      return {
        criados: lista.length, enviados: env.length, conv: conv.length, rec: rec.length,
        semResp: semResp.length, aberto: aberto.length,
        taxa: decididos > 0 ? conv.length / decididos : 0,
        valorConv: conv.reduce((s, o) => s + Number(o.total || 0), 0),
      };
    };
    const noMes = orcs.filter(o => o.created_at.slice(0, 7) === mes);
    const corte = (meses: number) => { const d = new Date(`${mes}-01T12:00:00`); d.setMonth(d.getMonth() - (meses - 1)); return iso(d).slice(0, 7); };
    const ult = (meses: number) => orcs.filter(o => o.created_at.slice(0, 7) >= corte(meses) && o.created_at.slice(0, 7) <= mes);
    const parados = orcs
      .filter(o => o.status === 'enviado' && !o.expirado)
      .map(o => ({ ...o, dias: Math.floor((agora - new Date(o.created_at).getTime()) / 86400000) }))
      .filter(o => o.dias >= 3 && o.dias <= DIAS_SEM_RESPOSTA)
      .sort((a, b) => b.dias - a.dias);
    return { mes: calc(noMes), m3: calc(ult(3)), m6: calc(ult(6)), parados };
  }, [orcs, mes]);

  const conv = funil.m3.taxa > 0 ? funil.m3.taxa : funil.m6.taxa;
  const pedidosNec = ticket > 0 ? faltaFat / ticket : 0;
  const orcNec = conv > 0 ? pedidosNec / conv : 0;
  const porDia = (x: number) => (diasRest > 0 ? x / diasRest : 0);

  return (
    <div className="p-4 md:p-6 space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-xl md:text-2xl font-black text-white flex items-center gap-2"><Target className="w-5 h-5 md:w-6 md:h-6 text-green-400" /> Metas e Funil</h1>
        <MonthInput value={mes} onChange={setMes} />
      </div>

      {/* ── Metas ── */}
      <div className={CARD}>
        <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">Meta do mês</h2>
        <div className="flex items-end gap-3 flex-wrap mb-2">
          <CampoRS label={`Meta de lucro (minha parte${minhaPct < 100 ? ` · ${fmtN(minhaPct, 0)}%` : ''})`}
            ajuda={`Quanto você quer ficar de LUCRO no mês, na sua parte${minhaPct < 100 ? ` (${fmtN(minhaPct, 0)}% da sociedade)` : ''}. A empresa precisa lucrar ${fmtBRL(p > 0 ? lucroIn / p : 0)} no total para você chegar nisso (sua meta ÷ sua porcentagem). Esse lucro da empresa mais os custos fixos, dividido pela margem de contribuição, dá a meta de faturamento. Quanto você de fato recebe depende da divisão de caixa lá embaixo (saldo − reserva, vezes a sua %).`}>
            <MoneyInput value={lucroIn} onChange={setLucroIn} className={`${IN} text-center`} style={{ width: 110 }} />
          </CampoRS>
          <CampoRS label="Meta de faturamento"
            ajuda={`Calculada junto com a meta de lucro (os dois campos andam juntos; mexer em um muda o outro). Faturamento = (lucro da empresa + custos fixos ${fmtBRL(fixos)}) ÷ margem de contribuição ${fmtN(margem * 100)}%. Os custos fixos vêm de Gestão de Custos → Custos Fixos e Equipamentos; a margem vem dos últimos 6 meses fechados.`}>
            <MoneyInput value={fatIn} onChange={v => { setFatIn(v); setLucroIn(Math.round(lucroDe(v) * 100) / 100); }} className={`${IN} text-center`} style={{ width: 110 }} />
          </CampoRS>
          {isDono && sujo && (
            <button onClick={() => salvarMeta(lucroIn)} className="flex items-center gap-1 text-xs font-bold px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg">
              <Save className="w-3.5 h-3.5" /> Salvar meta
            </button>
          )}
        </div>
        {margem <= 0 && (
          <div className="flex items-center gap-2 text-xs text-yellow-400 mb-3"><AlertTriangle className="w-3.5 h-3.5" /> Sem margem de contribuição calculada ainda — a meta de faturamento não pode ser derivada.</div>
        )}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-2">
          <Kpi centro label="Ponto de equilíbrio" valor={fmtBRL(pontoEq)} sub="faturamento p/ cobrir os custos"
            ajuda="Quanto a empresa precisa faturar no mês só para pagar os custos. = custos fixos (Gestão de Custos) ÷ margem de contribuição. Abaixo disso o mês dá prejuízo." />
          <Kpi centro label="Meta de faturamento" valor={fmtBRL(metaFat)} sub={`lucro de ${fmtBRL(lucroIn)}`} cor="text-green-400"
            ajuda="Quanto precisa faturar para bater a meta de lucro (veja a explicação nos campos de cima)." />
          <Kpi centro label="Faturado no mês" valor={fmtBRL(receita)} sub={metaFat > 0 ? `${fmtN((receita / metaFat) * 100, 0)}% da meta` : undefined}
            ajuda="Tudo que entrou no mês: pagamentos recebidos de vendas, receitas lançadas à mão e entradas no Fluxo de Caixa." />
          <Kpi centro label={minhaPct < 100 ? `Meu lucro do mês (${fmtN(minhaPct, 0)}%)` : 'Lucro do mês'} valor={fmtBRL(lucroReal)} sub={minhaPct < 100 ? `empresa: ${fmtBRL(lucroEmpresaReal)}${lucroIn > 0 ? ` · ${fmtN((lucroReal / lucroIn) * 100, 0)}% da meta` : ''}` : (lucroIn > 0 ? `${fmtN((lucroReal / lucroIn) * 100, 0)}% da meta` : undefined)} cor={lucroReal >= 0 ? 'text-green-400' : 'text-red-400'}
            ajuda={`Lucro da empresa no mês = tudo que entrou − todas as despesas do mês (contas lançadas no mês + saídas do Fluxo de Caixa). ${minhaPct < 100 ? `Aqui aparece a SUA parte: lucro da empresa × ${fmtN(minhaPct, 0)}%, que é o que se compara com a sua meta de lucro.` : ''}`} />
        </div>
        <div className="space-y-2">
          <div><div className="flex justify-between text-[10px] text-gray-500 mb-1"><span>Faturamento</span><span>{fmtBRL(receita)} / {fmtBRL(metaFat)}</span></div><Barra pct={metaFat > 0 ? (receita / metaFat) * 100 : 0} /></div>
          <div><div className="flex justify-between text-[10px] text-gray-500 mb-1"><span>Ponto de equilíbrio</span><span>{fmtBRL(receita)} / {fmtBRL(pontoEq)}</span></div><Barra pct={pontoEq > 0 ? (receita / pontoEq) * 100 : 0} cor="bg-yellow-500" /></div>
        </div>
      </div>

      {/* ── Ritmo ── */}
      <div className={CARD}>
        <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3">O que falta para bater a meta</h2>
        {diasRest === 0 ? (
          <p className="text-xs text-gray-500">{faltaFat > 0 ? `Faltaram ${fmtBRL(faltaFat)} para a meta de faturamento.` : 'Meta de faturamento batida. 🎉'} (mês sem dias úteis restantes)</p>
        ) : faltaFat <= 0 ? (
          <p className="text-xs text-green-400 font-bold">Meta de faturamento já batida neste mês. 🎉</p>
        ) : (
          <>
            <p className="text-[10px] text-gray-500 mb-2">Faltam {fmtBRL(faltaFat)} em {diasRest} dia(s) útil(eis), com ticket médio de {fmtBRL(ticket)} e conversão de {fmtN(conv * 100, 0)}% (últimos 3 meses).</p>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              <Kpi label="Faturar por dia útil" valor={fmtBRL(porDia(faltaFat))} />
              <Kpi label="Pedidos que faltam" valor={fmtN(pedidosNec, 0)} sub={`${fmtN(porDia(pedidosNec))} por dia útil`} />
              <Kpi label="Orçamentos que faltam" valor={conv > 0 ? fmtN(orcNec, 0) : '—'} sub={conv > 0 ? `${fmtN(porDia(orcNec))} por dia útil` : 'sem conversão calculada'} />
              <Kpi label="Orçamentos por venda" valor={conv > 0 ? fmtN(1 / conv) : '—'} sub="em média" />
            </div>
          </>
        )}
      </div>

      {/* ── Funil ── */}
      <div className={CARD}>
        <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider mb-3 flex items-center gap-1.5"><Filter className="w-3.5 h-3.5" /> Funil de orçamentos</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-[10px] text-gray-500 uppercase">
              <th className="text-left py-1 pr-3">Período</th><th className="text-right px-2">Criados</th><th className="text-right px-2">Enviados</th>
              <th className="text-right px-2">Aprovados</th><th className="text-right px-2">Recusados</th><th className="text-right px-2">Sem resposta</th>
              <th className="text-right px-2">Em aberto</th><th className="text-right px-2">Conversão</th><th className="text-right pl-2">Valor aprovado</th>
            </tr></thead>
            <tbody>
              {([['Mês', funil.mes], ['Últimos 3 meses', funil.m3], ['Últimos 6 meses', funil.m6]] as const).map(([nome, f]) => (
                <tr key={nome} className="border-t border-gray-800 text-gray-200">
                  <td className="py-1.5 pr-3 font-bold">{nome}</td><td className="text-right px-2">{f.criados}</td><td className="text-right px-2">{f.enviados}</td>
                  <td className="text-right px-2 text-green-400">{f.conv}</td><td className="text-right px-2 text-red-400">{f.rec}</td>
                  <td className="text-right px-2 text-yellow-400">{f.semResp}</td><td className="text-right px-2">{f.aberto}</td>
                  <td className="text-right px-2 font-black">{f.conv + f.rec + f.semResp > 0 ? `${fmtN(f.taxa * 100, 0)}%` : '—'}</td>
                  <td className="text-right pl-2">{fmtBRL(f.valorConv)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-[10px] text-gray-500 mt-2">
          Conversão = aprovados ÷ (aprovados + recusados + sem resposta). "Sem resposta" = enviado há mais de {DIAS_SEM_RESPOSTA} dias sem virar venda (conta como perdido). Rascunhos não entram. Orçamentos não aprovados são apagados do sistema depois de {DIAS_SEM_RESPOSTA} dias sem alteração, mas continuam contando aqui.
        </p>

        {funil.parados.length > 0 && (
          <div className="mt-3">
            <h3 className="text-[10px] font-bold text-yellow-400 uppercase mb-1.5">Para cobrar o cliente ({funil.parados.length} enviados há 3+ dias)</h3>
            <div className="max-h-72 overflow-y-auto grid grid-cols-1 lg:grid-cols-2 gap-x-8">
              {[funil.parados.slice(0, Math.ceil(funil.parados.length / 2)), funil.parados.slice(Math.ceil(funil.parados.length / 2))].map((col, ci) => (
                (ci === 0 || col.length > 0) && (
                  <div key={ci}>
                    <div className="grid grid-cols-[3.5rem_minmax(0,1fr)_4rem_6.5rem] gap-x-3 text-[10px] font-bold text-gray-500 uppercase pb-1 border-b border-gray-800">
                      <span>Nº</span><span>Cliente</span><span className="text-center">Dias</span><span className="text-right">Valor</span>
                    </div>
                    {col.map(o => (
                      <div key={o.id} className="grid grid-cols-[3.5rem_minmax(0,1fr)_4rem_6.5rem] gap-x-3 py-1 text-xs border-b border-gray-800/60 items-center">
                        <span className="text-gray-500">#{o.numero ?? '—'}</span>
                        <span className="text-gray-300 truncate" title={o.cliente_nome}>{o.cliente_nome}</span>
                        <span className="text-center text-gray-400">{o.dias} dias</span>
                        <span className="text-right text-gray-200 font-bold">{fmtBRL(Number(o.total || 0))}</span>
                      </div>
                    ))}
                  </div>
                )
              ))}
            </div>
          </div>
        )}
      </div>

      {isDono && <SociosCard lucroMes={lucroEmpresaReal} caixaTotal={totalGeral} />}
    </div>
  );
}

function Mini({ label, valor, cor = 'text-white', ajuda }: { label: string; valor: string; cor?: string; ajuda?: string }) {
  return (
    <div className="bg-[#111827] border border-gray-800 rounded-lg px-2.5 py-1 text-center">
      <div className="text-[9px] font-bold text-gray-500 uppercase flex items-center justify-center gap-1">{label}{ajuda && <HelpTooltip texto={ajuda} />}</div>
      <div className={`text-sm font-black ${cor}`}>{valor}</div>
    </div>
  );
}

function SociosCard({ lucroMes, caixaTotal }: { lucroMes: number; caixaTotal: number }) {
  const { config, salvar, isLoading } = useSocios(true);
  const [tem, setTem] = useState(false);
  const [socios, setSocios] = useState<Socio[]>([]);
  const [reserva, setReserva] = useState(0);
  useEffect(() => {
    if (!config) return;
    setTem(config.tem_socios); setSocios(config.socios); setReserva(config.reserva_caixa);
  }, [config]);

  const soma = socios.reduce((s, x) => s + Number(x.pct || 0), 0);
  const somaOk = Math.abs(soma - 100) < 0.01;
  const disponivel = Math.max(0, caixaTotal - reserva);
  const sujo = !!config && (tem !== config.tem_socios || reserva !== config.reserva_caixa || JSON.stringify(socios) !== JSON.stringify(config.socios));
  const setSocio = (i: number, p: Partial<Socio>) => setSocios(l => l.map((s, j) => (j === i ? { ...s, ...p } : s)));

  if (isLoading) return null;
  const setEu = (i: number) => setSocios(l => l.map((s, j) => ({ ...s, eu: j === i })));
  return (
    <div className={CARD}>
      <div className="flex items-center gap-3 flex-wrap mb-2">
        <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider flex items-center gap-1.5"><Users className="w-3.5 h-3.5" /> Sócios e divisão de lucro <span className="text-[9px] normal-case text-gray-600">(só o dono vê)</span></h2>
        <label className="flex items-center gap-1.5 text-xs font-bold text-gray-300 cursor-pointer">
          <input type="checkbox" checked={tem} onChange={e => { setTem(e.target.checked); if (e.target.checked && socios.length === 0) setSocios([{ nome: 'Eu', pct: 100, eu: true }]); }} />
          Tem sócios
        </label>
        {tem && (
          <>
            <button onClick={() => setSocios(l => [...l, { nome: '', pct: 0 }])} className="flex items-center gap-1 text-[10px] font-bold px-2 py-1 bg-gray-700 hover:bg-gray-600 text-gray-200 rounded-lg"><Plus className="w-3 h-3" /> Sócio</button>
            <span className={`text-[10px] font-bold ${somaOk ? 'text-green-400' : 'text-red-400'}`}>Soma {fmtN(soma, 2)}% {somaOk ? '✓' : '— precisa fechar 100%'}</span>
            <label className="flex items-center gap-1.5 text-[10px] font-bold text-gray-500 uppercase ml-auto">
              Reserva do caixa <span className="text-gray-400">R$</span>
              <MoneyInput value={reserva} onChange={setReserva} className={`${IN} text-center`} style={{ width: 100 }} />
            </label>
          </>
        )}
      </div>

      {!tem ? (
        <p className="text-xs text-gray-500">Marque "Tem sócios" se existe divisão de lucro. Você define quantos sócios e o percentual de cada um.</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {socios.map((s, i) => {
            const parte = somaOk ? Math.round(disponivel * Number(s.pct)) / 100 : null;
            return (
              <div key={i} className="flex items-center gap-1 bg-[#111827] border border-gray-800 rounded-lg px-2 py-1">
                <input value={s.nome} onChange={e => setSocio(i, { nome: e.target.value })} placeholder="Nome" className={`${IN} w-24`} />
                <PctInput value={s.pct} onChange={v => setSocio(i, { pct: v })} className={`${IN} text-center`} style={{ width: 58 }} />
                <span className="text-[10px] font-bold text-gray-500">%</span>
                <label className="flex items-center gap-1 text-[10px] text-gray-400 cursor-pointer" title="Marque quem é você: a meta de lucro é a sua parte">
                  <input type="radio" name="socio-eu" checked={!!s.eu} onChange={() => setEu(i)} /> eu
                </label>
                {parte != null && <span className="text-sm font-black text-white pl-1">{fmtBRL(parte)}</span>}
                <button onClick={() => setSocios(l => l.filter((_, j) => j !== i))} className="text-gray-500 hover:text-red-400" title="Remover sócio"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            );
          })}
          <Mini label="Lucro do mês" valor={fmtBRL(lucroMes)} cor={lucroMes >= 0 ? 'text-green-400' : 'text-red-400'}
            ajuda="Lucro da EMPRESA no mês: tudo que entrou − todas as despesas do mês (contas lançadas no mês + saídas do Fluxo de Caixa). É informativo: a divisão ao lado usa o caixa, não este número." />
          <Mini label="Saldo das contas" valor={fmtBRL(caixaTotal)} ajuda="Soma do saldo de todas as contas bancárias cadastradas (Financeiro → Contas)." />
          <Mini label="Reserva" valor={fmtBRL(reserva)} ajuda="Valor que fica na empresa e não entra na divisão. Você altera no campo 'Reserva do caixa' ao lado do título." />
          <Mini label="Disponível" valor={fmtBRL(disponivel)} cor="text-blue-400" ajuda="Saldo das contas − reserva. É esse valor que é dividido entre os sócios, cada um pela sua porcentagem." />
        </div>
      )}

      {sujo && (
        <button disabled={tem && (!somaOk || !socios.some(s => s.eu))} onClick={() => salvar({ tem_socios: tem, socios: tem ? socios.filter(s => s.nome.trim()) : socios, reserva_caixa: reserva })}
          className="mt-2 flex items-center gap-1 text-xs font-bold px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg">
          <Save className="w-3.5 h-3.5" /> Salvar sócios{tem && !socios.some(s => s.eu) ? ' (marque qual sócio é você)' : ''}
        </button>
      )}
    </div>
  );
}
