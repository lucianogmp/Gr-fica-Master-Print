// src/pages/Impressoras.tsx
import { useEffect, useMemo, useState } from 'react';
import { Printer, Download, KeyRound, Copy, Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import { useImpressoras, recente, Impressora, Suprimento } from '../hooks/useImpressoras';
import { useRole } from '../hooks/useRole';
import { MonthInput } from '../components/ui/MonthInput';
import { useConfirm } from '../components/ui/ConfirmModal';
import { correspondeABuscaEmCampos } from '../lib/buscaFlexivel';

type Aba = 'monitor' | 'fila' | 'historico' | 'stats' | 'config';

const campo = 'bg-[#111827] border border-gray-700 rounded-lg px-2 py-1.5 text-white text-sm';
const cartao = 'bg-[#1f2937] border border-gray-700 rounded-xl';
const num = (n: number) => n.toLocaleString('pt-BR');
const reais = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const quando = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function situacao(i: Impressora) {
  if (!i.ip) return { texto: 'Sem IP cadastrado', cor: 'bg-gray-500' };
  if (!recente(i.ultima_leitura)) return { texto: 'Sem leitura recente', cor: 'bg-gray-500' };
  if (!i.online) return { texto: 'Offline', cor: 'bg-red-500' };
  if (i.status_codigo === 4) return { texto: 'Imprimindo', cor: 'bg-blue-500' };
  if (i.status_codigo === 5) return { texto: 'Aquecendo', cor: 'bg-yellow-500' };
  if (i.status_codigo === 3) return { texto: 'Disponível', cor: 'bg-green-500' };
  return { texto: 'Online', cor: 'bg-green-500' };
}

function Nivel({ s }: { s: Suprimento }) {
  const ok = s.nivel !== null && s.maximo !== null && s.nivel >= 0 && s.maximo > 0;
  const pct = ok ? Math.min(100, Math.round((s.nivel! / s.maximo!) * 100)) : null;
  return (
    <div className="flex items-center gap-2 text-xs">
      <span className="flex-1 truncate text-gray-400" title={s.nome}>{s.nome}</span>
      <div className="w-20 h-1.5 bg-gray-700 rounded-full overflow-hidden">
        {pct !== null && <div className={`h-full ${pct <= 15 ? 'bg-red-500' : 'bg-purple-500'}`} style={{ width: `${pct}%` }} />}
      </div>
      <span className="w-9 text-right text-gray-300">{pct === null ? '—' : `${pct}%`}</span>
    </div>
  );
}

function Tabela({ colunas, linhas, vazio }: { colunas: string[]; linhas: React.ReactNode[][]; vazio: string }) {
  if (!linhas.length) return <div className={`${cartao} p-8 text-center text-gray-400 text-sm`}>{vazio}</div>;
  return (
    <div className={`${cartao} overflow-x-auto`}>
      <table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-gray-500 uppercase">
          {colunas.map(c => <th key={c} className="px-3 py-2 font-bold">{c}</th>)}
        </tr></thead>
        <tbody>{linhas.map((l, i) => (
          <tr key={i} className="border-t border-gray-700 text-gray-200">
            {l.map((v, j) => <td key={j} className="px-3 py-1.5 break-words">{v}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

export function Impressoras() {
  const { isDono } = useRole();
  const [aba, setAba] = useState<Aba>('monitor');
  const [mes, setMes] = useState(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState('');
  const [limite, setLimite] = useState(200);
  const { impressoras, computadores, historico, leituras, custos, salvar, gerarCodigo } = useImpressoras(mes, isDono);
  // força a tela a reavaliar "leitura recente" mesmo sem dado novo
  const [, setTique] = useState(0);
  useEffect(() => { const t = setInterval(() => setTique(n => n + 1), 30_000); return () => clearInterval(t); }, []);

  const lista = impressoras.data ?? [];
  const ativas = lista.filter(i => i.ativo);
  const nomeDe = (id: string | null, padrao: string) => lista.find(i => i.id === id)?.nome ?? padrao;
  const fila = (computadores.data ?? []).filter(c => recente(c.ultima_comunicacao))
    .flatMap(c => c.fila.map(f => ({ ...f, computador: c.computador })));
  const hist = (historico.data ?? []).filter(h =>
    (!filtro || h.impressora_id === filtro) &&
    correspondeABuscaEmCampos([h.documento, h.usuario, h.computador, nomeDe(h.impressora_id, h.impressora_nome)], busca));

  const stats = useMemo(() => ativas.map(i => {
    const h = (historico.data ?? []).filter(x => x.impressora_id === i.id);
    const l = (leituras.data ?? []).filter(x => x.impressora_id === i.id);
    const contador = l.length ? Math.max(...l.map(x => x.contador_fim)) - Math.min(...l.map(x => x.contador_inicio)) : null;
    return { i, trabalhos: h.length, paginas: h.reduce((s, x) => s + (x.paginas ?? 0), 0), contador };
  }), [lista, historico.data, leituras.data]);

  const abas: [Aba, string][] = [['monitor', 'Monitoramento'], ['fila', `Fila (${fila.length})`], ['historico', 'Histórico'], ['stats', 'Estatísticas']];
  if (isDono) abas.push(['config', 'Configurar']);
  const erro = impressoras.error ?? computadores.error ?? historico.error;

  return (
    <div className="p-4 sm:p-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl md:text-2xl font-black text-white flex items-center gap-2"><Printer className="w-6 h-6 text-purple-400" /> Impressoras</h1>
        {(aba === 'historico' || aba === 'stats') && <MonthInput value={mes} onChange={setMes} className={campo} />}
      </div>
      <div className="flex flex-wrap gap-1">
        {abas.map(([k, t]) => (
          <button key={k} onClick={() => setAba(k)} className={`px-3 py-1.5 rounded-lg text-xs font-bold ${aba === k ? 'bg-purple-600 text-white' : 'bg-[#1f2937] text-gray-400'}`}>{t}</button>
        ))}
      </div>
      {erro && <p className="text-red-400 text-sm">Não foi possível carregar: {(erro as Error).message}</p>}

      {aba === 'monitor' && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {ativas.map(i => { const s = situacao(i); return (
              <div key={i.id} className={`${cartao} p-3 space-y-1.5`}>
                <p className="font-bold text-white text-sm">{i.nome}</p>
                <p className="flex items-center gap-1.5 text-xs text-gray-300"><span className={`w-2 h-2 rounded-full ${s.cor}`} />{s.texto}{i.online && i.mensagem ? ` · ${i.mensagem}` : ''}</p>
                <p className="text-xs text-gray-500">
                  {i.contador_total !== null ? `Contador: ${num(i.contador_total)}` : 'Sem contador'}{i.ultima_leitura ? ` · lido ${quando(i.ultima_leitura)}` : ''}
                </p>
                {fila.filter(f => f.impressora_id === i.id).map((f, k) => <p key={k} className="text-xs text-blue-300 break-words">▶ {f.documento} ({f.computador})</p>)}
                {i.suprimentos.map((x, k) => <Nivel key={k} s={x} />)}
              </div>
            ); })}
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {(computadores.data ?? []).length === 0 && <p className="text-gray-500">Nenhum computador conectado ainda.{isDono ? ' Instale o programa pela aba Configurar.' : ''}</p>}
            {(computadores.data ?? []).map(c => (
              <span key={c.computador} className={`${cartao} px-2 py-1 flex items-center gap-1.5 text-gray-300`}>
                <span className={`w-2 h-2 rounded-full ${recente(c.ultima_comunicacao) ? 'bg-green-500' : 'bg-gray-500'}`} />
                {c.computador}{c.consulta_rede ? ' (principal)' : ''}
              </span>
            ))}
          </div>
        </>
      )}

      {aba === 'fila' && <Tabela vazio="Nada na fila agora." colunas={['Arquivo', 'Impressora', 'Computador', 'Páginas', 'Situação']}
        linhas={fila.map(f => [f.documento ?? '—', nomeDe(f.impressora_id, f.impressora), f.computador, f.paginas || '—', f.status || 'Na fila'])} />}

      {aba === 'historico' && (
        <>
          <div className="flex flex-wrap gap-2">
            <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Buscar arquivo, usuário, computador" className={`${campo} w-72 max-w-full`} />
            <select value={filtro} onChange={e => setFiltro(e.target.value)} className={campo}>
              <option value="">Todas as impressoras</option>
              {lista.map(i => <option key={i.id} value={i.id}>{i.nome}</option>)}
            </select>
          </div>
          <Tabela vazio={historico.isLoading ? 'Carregando…' : 'Nenhuma impressão registrada neste mês.'} colunas={['Quando', 'Arquivo', 'Impressora', 'Computador / usuário', 'Páginas']}
            linhas={hist.slice(0, limite).map(h => [quando(h.impresso_em), h.documento ?? '—', nomeDe(h.impressora_id, h.impressora_nome), `${h.computador}${h.usuario ? ` / ${h.usuario}` : ''}`, h.paginas ?? '—'])} />
          {hist.length > limite && <button onClick={() => setLimite(n => n + 200)} className="text-purple-400 text-xs font-bold">Mostrar mais ({hist.length - limite})</button>}
        </>
      )}

      {aba === 'stats' && (
        <>
          <Tabela vazio="Nenhuma impressora ativa." colunas={['Impressora', 'Trabalhos', 'Páginas registradas', 'Pelo contador', ...(isDono ? ['Custo estimado'] : [])]}
            linhas={stats.map(s => {
              const c = custos.data?.[s.i.id] ?? 0;
              return [s.i.nome, num(s.trabalhos), num(s.paginas), s.contador === null ? '—' : num(s.contador),
                ...(isDono ? [c > 0 ? reais(c * (s.contador ?? s.paginas)) : 'Informe o custo'] : [])];
            })} />
          <p className="text-xs text-gray-500">"Registradas" vem dos computadores com o programa. "Pelo contador" vem da própria impressora, desde a primeira leitura do mês, e inclui cópias feitas no painel.{isDono ? ' O custo usa o contador (ou as registradas, se não houver) × custo por página.' : ''}</p>
        </>
      )}

      {aba === 'config' && isDono && (
        <Configurar lista={lista} custos={custos.data} salvar={salvar.mutate} gerarCodigo={gerarCodigo} />
      )}
    </div>
  );
}

function Configurar({ lista, custos, salvar, gerarCodigo }: {
  lista: Impressora[]; custos?: Record<string, number>;
  salvar: (v: { id: string | null; dados: Partial<Impressora>; custo: number }) => void;
  gerarCodigo: () => Promise<string | null>;
}) {
  const [codigo, setCodigo] = useState('');
  const [nova, setNova] = useState(false);
  const { confirmar, ConfirmModal } = useConfirm();

  async function gerar() {
    if (!(await confirmar('Gerar um novo código? Se já houver computadores instalados, eles param de enviar até serem reinstalados com o novo código.'))) return;
    const c = await gerarCodigo();
    if (c) setCodigo(c);
  }

  return (
    <div className="space-y-3">
      <ConfirmModal />
      <div className={`${cartao} p-3 space-y-2 text-sm text-gray-300`}>
        <p className="font-bold text-white">Programa dos computadores (Windows)</p>
        <p className="text-xs text-gray-400">Baixe, extraia e abra "Instalar.bat" em cada computador, usando o mesmo código. Responda "S" para principal só no computador que fica sempre ligado.</p>
        <div className="flex flex-wrap gap-2">
          <a href="/coletor/coletor-impressoras.zip" download className="bg-purple-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5"><Download className="w-4 h-4" /> Baixar programa</a>
          <button onClick={gerar} className="bg-gray-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5"><KeyRound className="w-4 h-4" /> Gerar código</button>
        </div>
        {codigo && (
          <div className="flex flex-wrap items-center gap-2">
            <code className="bg-[#111827] px-2 py-1 rounded text-xs break-all">{codigo}</code>
            <button onClick={() => navigator.clipboard.writeText(codigo).then(() => toast.success('Copiado!'))} className="text-purple-400 text-xs font-bold flex items-center gap-1"><Copy className="w-3.5 h-3.5" /> Copiar</button>
            <span className="text-xs text-yellow-400">Copie agora: ele não é mostrado de novo.</span>
          </div>
        )}
      </div>
      {lista.map(i => <Linha key={`${i.id}-${custos ? 'c' : ''}`} i={i} custo={custos?.[i.id] ?? 0} salvar={salvar} />)}
      {nova
        ? <Linha i={null} custo={0} salvar={v => { salvar(v); setNova(false); }} />
        : <button onClick={() => setNova(true)} className="text-purple-400 text-xs font-bold flex items-center gap-1"><Plus className="w-4 h-4" /> Nova impressora</button>}
    </div>
  );
}

function Linha({ i, custo, salvar }: {
  i: Impressora | null; custo: number;
  salvar: (v: { id: string | null; dados: Partial<Impressora>; custo: number }) => void;
}) {
  const [f, setF] = useState({
    nome: i?.nome ?? '', ip: i?.ip ?? '', tipo: i?.tipo ?? 'jato', ativo: i?.ativo ?? true,
    nomes: (i?.nomes_windows ?? []).join(', '), custo: custo ? String(custo).replace('.', ',') : '',
  });
  const muda = (k: string, v: unknown) => setF(a => ({ ...a, [k]: v }));
  function enviar() {
    const valor = Number((f.custo || '0').replace(',', '.'));
    if (!f.nome.trim()) return toast.error('Informe o nome da impressora.');
    if (f.ip.trim() && !/^(\d{1,3}\.){3}\d{1,3}$/.test(f.ip.trim())) return toast.error('IP no formato 192.168.1.50.');
    if (!Number.isFinite(valor) || valor < 0) return toast.error('Custo por página: use um número, como 0,12.');
    salvar({ id: i?.id ?? null, custo: valor, dados: {
      nome: f.nome.trim(), ip: f.ip.trim() || null, tipo: f.tipo as Impressora['tipo'], ativo: f.ativo,
      nomes_windows: f.nomes.split(',').map(s => s.trim()).filter(Boolean),
    } });
  }
  const rotulo = 'flex flex-col gap-0.5 text-[11px] text-gray-500';
  return (
    <div className={`${cartao} p-3 flex flex-wrap items-end gap-2`}>
      <label className={rotulo}>Nome<input className={`${campo} w-56`} value={f.nome} onChange={e => muda('nome', e.target.value)} /></label>
      <label className={rotulo}>IP<input className={`${campo} w-32`} value={f.ip} onChange={e => muda('ip', e.target.value)} placeholder="192.168.1.50" /></label>
      <label className={rotulo}>Tipo
        <select className={campo} value={f.tipo} onChange={e => muda('tipo', e.target.value)}>
          <option value="jato">Jato de tinta</option><option value="laser">Laser</option><option value="plotter">Plotter</option>
        </select>
      </label>
      <label className={rotulo}>Custo/página (R$)<input className={`${campo} w-24`} inputMode="decimal" value={f.custo} onChange={e => muda('custo', e.target.value)} placeholder="0,00" /></label>
      <label className={`${rotulo} flex-1 min-w-[12rem]`}>Nomes no Windows (separe por vírgula)<input className={campo} value={f.nomes} onChange={e => muda('nomes', e.target.value)} /></label>
      <label className="flex items-center gap-1 text-xs text-gray-400 py-2"><input type="checkbox" className="accent-purple-500" checked={f.ativo} onChange={e => muda('ativo', e.target.checked)} /> Ativa</label>
      <button onClick={enviar} className="bg-purple-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold">Salvar impressora</button>
    </div>
  );
}
