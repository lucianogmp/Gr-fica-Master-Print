// Gráficos no estilo "Central do Vendedor": vendas, pedidos, ticket médio, cancelamentos, produtos, dias e horários.
// Tudo calculado dos pedidos já espelhados da Shopee (visitas e conversão não vêm nos dados de pedido).
import { useMemo, useState } from 'react';
import {
  ResponsiveContainer, ComposedChart, Area, Bar, BarChart, XAxis, YAxis, CartesianGrid, Tooltip, Cell,
} from 'recharts';
import { moeda, useOcultarValores, MASCARA } from '../../lib/privacidade';
import { useContainerReady } from '../../hooks/useContainerReady';
import { resumo, porDia, porStatus, porDiaSemana, porHora, topProdutos, type ItemShopee, type PedidoShopee } from './shopeeBase';

type Per = '7d' | '30d' | 'mes' | 'mes_anterior' | '90d' | 'ano';
const PERS: { id: Per; rotulo: string }[] = [
  { id: '7d', rotulo: '7 dias' }, { id: '30d', rotulo: '30 dias' }, { id: 'mes', rotulo: 'Este mês' },
  { id: 'mes_anterior', rotulo: 'Mês passado' }, { id: '90d', rotulo: '90 dias' }, { id: 'ano', rotulo: 'Este ano' },
];
const inicioDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

function janela(p: Per, hoje = new Date()): { de: Date; ate: Date } {
  const h = inicioDia(hoje);
  const volta = (n: number) => new Date(h.getFullYear(), h.getMonth(), h.getDate() - (n - 1));
  if (p === '7d') return { de: volta(7), ate: h };
  if (p === '30d') return { de: volta(30), ate: h };
  if (p === '90d') return { de: volta(90), ate: h };
  if (p === 'mes') return { de: new Date(h.getFullYear(), h.getMonth(), 1), ate: h };
  if (p === 'mes_anterior') return { de: new Date(h.getFullYear(), h.getMonth() - 1, 1), ate: new Date(h.getFullYear(), h.getMonth(), 0) };
  return { de: new Date(h.getFullYear(), 0, 1), ate: h };
}
const dentro = (iso: string, de: Date, ate: Date) => { const t = new Date(iso).getTime(); return t >= de.getTime() && t < ate.getTime() + 86400000; };

const COR = { linha: '#f97316', barra: '#3b82f6', grade: '#374151', texto: '#9ca3af' };
const TT = { backgroundColor: '#111827', border: '1px solid #374151', borderRadius: 8, fontSize: 12 };

function Card({ titulo, children, className = '' }: { titulo: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`bg-[#1f2937] border border-gray-700 rounded-xl p-3 ${className}`}>
      <h3 className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2">{titulo}</h3>
      {children}
    </div>
  );
}
function Area_({ altura = 220, children }: { altura?: number; children: (pronto: boolean) => React.ReactNode }) {
  const { ref, pronto } = useContainerReady<HTMLDivElement>();
  return <div ref={ref} style={{ height: altura }} className="w-full min-w-0">{pronto ? children(true) : null}</div>;
}
function Vazio() { return <p className="text-xs text-gray-600 py-10 text-center">Sem dados neste período</p>; }

function Kpi({ rotulo, valor, atual, anterior, formato }: { rotulo: string; valor: string; atual: number; anterior: number; formato?: 'pp' }) {
  let delta: string | null = null; let cor = 'text-gray-500';
  if (formato === 'pp') {
    const d = (atual - anterior) * 100;
    if (Math.abs(d) >= 0.05) { delta = `${d > 0 ? '+' : ''}${d.toFixed(1).replace('.', ',')} p.p.`; cor = d > 0 ? 'text-red-400' : 'text-green-400'; }
  } else if (anterior > 0) {
    const d = ((atual - anterior) / anterior) * 100;
    delta = `${d > 0 ? '+' : ''}${d.toFixed(1).replace('.', ',')}%`; cor = d >= 0 ? 'text-green-400' : 'text-red-400';
  } else if (atual > 0) { delta = 'novo'; cor = 'text-green-400'; }
  return (
    <div className="bg-[#1f2937] border border-gray-700 rounded-xl px-3 py-2.5 min-w-0">
      <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider truncate">{rotulo}</p>
      <p className="text-lg font-black text-white tabular-nums truncate">{valor}</p>
      <p className={`text-[11px] ${cor}`}>{delta ? `${delta} vs. período anterior` : 'igual ao período anterior'}</p>
    </div>
  );
}

export function ShopeeGraficos({ pedidos, itens }: { pedidos: PedidoShopee[]; itens: ItemShopee[] }) {
  const [per, setPer] = useState<Per>('30d');
  const oculto = useOcultarValores();
  const m = (v: number) => (oculto ? MASCARA : moeda(v));

  const d = useMemo(() => {
    const { de, ate } = janela(per);
    const dias = Math.round((ate.getTime() - de.getTime()) / 86400000) + 1;
    const deAnt = new Date(de.getFullYear(), de.getMonth(), de.getDate() - dias);
    const ateAnt = new Date(de.getFullYear(), de.getMonth(), de.getDate() - 1);
    const atual = pedidos.filter(p => dentro(p.criado_em, de, ate));
    const ant = pedidos.filter(p => dentro(p.criado_em, deAnt, ateAnt));
    const sns = (l: PedidoShopee[]) => new Set(l.map(p => p.order_sn));
    const sa = sns(atual), sp = sns(ant);
    return {
      r: resumo(atual, itens.filter(i => sa.has(i.order_sn))),
      rAnt: resumo(ant, itens.filter(i => sp.has(i.order_sn))),
      dia: porDia(atual, de, ate), status: porStatus(atual), semana: porDiaSemana(atual), hora: porHora(atual),
      top: topProdutos(atual, itens),
    };
  }, [pedidos, itens, per]);

  const tem = d.r.pedidos > 0 || d.status.length > 0;
  const eixo = { stroke: COR.texto, fontSize: 11, tickLine: false, axisLine: false } as const;

  return (
    <div className="space-y-3">
      <div className="flex gap-1 bg-[#1f2937] border border-gray-700 rounded-xl p-1 flex-wrap w-fit max-w-full">
        {PERS.map(p => (
          <button key={p.id} onClick={() => setPer(p.id)}
            className={`px-3 py-1.5 max-md:min-h-9 rounded-lg text-xs font-bold transition-all ${per === p.id ? 'bg-blue-600 text-white' : 'text-gray-400 hover:text-white'}`}>{p.rotulo}</button>
        ))}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
        <Kpi rotulo="Vendas" valor={m(d.r.vendas)} atual={d.r.vendas} anterior={d.rAnt.vendas} />
        <Kpi rotulo="Pedidos" valor={oculto ? MASCARA : String(d.r.pedidos)} atual={d.r.pedidos} anterior={d.rAnt.pedidos} />
        <Kpi rotulo="Ticket médio" valor={m(d.r.ticket)} atual={d.r.ticket} anterior={d.rAnt.ticket} />
        <Kpi rotulo="Unidades vendidas" valor={oculto ? MASCARA : String(d.r.unidades)} atual={d.r.unidades} anterior={d.rAnt.unidades} />
        <Kpi rotulo="Taxa de cancelamento" valor={`${(d.r.taxaCancel * 100).toFixed(1).replace('.', ',')}%`} atual={d.r.taxaCancel} anterior={d.rAnt.taxaCancel} formato="pp" />
      </div>

      {!tem ? <Card titulo="Vendas por dia"><Vazio /></Card> : (<>
        <Card titulo="Vendas e pedidos por dia">
          <Area_>{() => (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={d.dia} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid stroke={COR.grade} strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="rotulo" {...eixo} interval="preserveStartEnd" minTickGap={24} />
                <YAxis yAxisId="v" {...eixo} width={52} tickFormatter={v => (oculto ? '' : `R$${Number(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : v}`)} />
                <YAxis yAxisId="p" orientation="right" {...eixo} width={28} allowDecimals={false} />
                <Tooltip contentStyle={TT} formatter={(v, n) => (n === 'Vendas' ? m(Number(v)) : v)} />
                <Bar yAxisId="p" dataKey="pedidos" name="Pedidos" fill={COR.barra} opacity={0.55} radius={[3, 3, 0, 0]} />
                <Area yAxisId="v" type="monotone" dataKey="vendas" name="Vendas" stroke={COR.linha} fill={COR.linha} fillOpacity={0.15} strokeWidth={2} />
              </ComposedChart>
            </ResponsiveContainer>
          )}</Area_>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          <Card titulo="Produtos mais vendidos (por valor)">
            {d.top.length === 0 ? <Vazio /> : (
              <Area_ altura={Math.max(180, d.top.length * 34)}>{() => (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={d.top} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={COR.grade} strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="nome" {...eixo} width={150} tickFormatter={(t: string) => (t.length > 24 ? `${t.slice(0, 23)}…` : t)} />
                    <Tooltip contentStyle={TT} formatter={(v, n) => (n === 'Valor' ? m(Number(v)) : v)} />
                    <Bar dataKey="receita" name="Valor" fill={COR.linha} radius={[0, 3, 3, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}</Area_>
            )}
          </Card>

          <Card titulo="Pedidos por situação">
            {d.status.length === 0 ? <Vazio /> : (
              <Area_ altura={Math.max(180, d.status.length * 34)}>{() => (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={d.status} layout="vertical" margin={{ top: 0, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid stroke={COR.grade} strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" hide />
                    <YAxis type="category" dataKey="texto" {...eixo} width={150} />
                    <Tooltip contentStyle={TT} />
                    <Bar dataKey="qtd" name="Pedidos" radius={[0, 3, 3, 0]}>
                      {d.status.map(s => <Cell key={s.status} fill={s.status === 'CANCELLED' || s.status === 'TO_RETURN' || s.status === 'IN_CANCEL' ? '#ef4444' : s.status === 'COMPLETED' ? '#22c55e' : COR.barra} />)}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              )}</Area_>
            )}
          </Card>

          <Card titulo="Pedidos por dia da semana">
            <Area_ altura={180}>{() => (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.semana} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={COR.grade} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="dia" {...eixo} /><YAxis {...eixo} width={28} allowDecimals={false} />
                  <Tooltip contentStyle={TT} />
                  <Bar dataKey="pedidos" name="Pedidos" fill={COR.barra} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}</Area_>
          </Card>

          <Card titulo="Pedidos por horário">
            <Area_ altura={180}>{() => (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={d.hora} margin={{ top: 5, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke={COR.grade} strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="hora" {...eixo} interval={2} /><YAxis {...eixo} width={28} allowDecimals={false} />
                  <Tooltip contentStyle={TT} />
                  <Bar dataKey="pedidos" name="Pedidos" fill={COR.linha} radius={[3, 3, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}</Area_>
          </Card>
        </div>
      </>)}
    </div>
  );
}
