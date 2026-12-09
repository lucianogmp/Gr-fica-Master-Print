// Item "Instalação externa": mão de obra por hora + deslocamento (bicicleta por faixa de km, ou carro por km/consumo).
// Os valores vêm de Gestão de Custos → Instalação; aqui só se informa horas, meio e km.
import { useState } from 'react';
import { Truck, Check, X } from 'lucide-react';
import { useConfiguracoes } from '../../hooks/useConfiguracoes';
import { useRole } from '../../hooks/useRole';
import { MoneyInput } from '../ui/MoneyInput';
import { OrcamentoItem } from '../../types/orcamento';
import {
  paramsDaConfig, calcInstalacao, descricaoInstalacao, LOCAIS_INSTALACAO, MeioDeslocamento, DetalheInstalacao,
} from '../../lib/instalacaoCalc';

const fmtBRL = (v: number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const IN = 'bg-[#111827] border border-gray-700 rounded-lg px-1.5 py-1.5 text-white text-base md:text-sm text-center focus:outline-none focus:border-blue-500';
const LABEL = 'text-[10px] font-bold text-gray-400 uppercase block mb-0.5';
const num = (s: string) => { const v = parseFloat(String(s).replace(',', '.')); return isNaN(v) ? 0 : v; };

interface Props {
  /** Dentro da aba do editor de itens: sem cartão nem título próprios */
  embutido?: boolean;
  editando: OrcamentoItem | null;
  onAdicionar: (item: OrcamentoItem) => void;
  onCancelar: () => void;
  mostrarCusto?: boolean;
}

export function InstalacaoOrcEditor({ embutido = false, editando, onAdicionar, onCancelar, mostrarCusto = false }: Props) {
  const { data: config } = useConfiguracoes();
  const { podeVerCustos } = useRole();
  const p = paramsDaConfig(config);
  const snap = editando?.detalhe_instalacao ?? null;

  const [local, setLocal] = useState<string>(snap?.local ?? LOCAIS_INSTALACAO[0]);
  const [horas, setHoras] = useState<string>(snap ? String(snap.horas).replace('.', ',') : '1');
  const [meio, setMeio] = useState<MeioDeslocamento>(snap?.meio ?? 'nenhum');
  const [km, setKm] = useState<string>(snap?.km ? String(snap.km).replace('.', ',') : '');
  const [horasViagem, setHorasViagem] = useState<string>(snap?.horasViagem ? String(snap.horasViagem).replace('.', ',') : '');
  const [outros, setOutros] = useState<number>(snap?.outros ?? 0);
  const [valorManual, setValorManual] = useState<number>(snap?.valorManual ?? 0);

  const entrada = { horas: num(horas), meio, km: num(km), horasViagem: num(horasViagem), outros, valorManual };
  const r = calcInstalacao(entrada, p);
  const verCusto = podeVerCustos && mostrarCusto && r.custo != null;

  function adicionar() {
    if (entrada.horas <= 0) return;
    const detalhe: DetalheInstalacao = {
      ...entrada, local, preco_hora: p.precoHora, mao_obra: r.maoObra, minimo_aplicado: r.minimoAplicado,
      deslocamento: r.deslocamento, total: r.total, custo: r.custo,
    };
    onAdicionar({
      ...(editando ?? {}),
      produto_id: null,
      descricao: descricaoInstalacao(detalhe),
      tipo_calculo: 'instalacao',
      quantidade: 1,
      preco_unitario: r.total,
      total: r.total,
      custo_unitario: r.custo,
      detalhe_instalacao: detalhe,
    } as OrcamentoItem);
  }

  const btnMeio = (id: MeioDeslocamento, nome: string) => (
    <button key={id} type="button" onClick={() => setMeio(id)}
      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all ${meio === id ? 'border-blue-500 bg-blue-500/10 text-blue-300' : 'border-gray-700 bg-[#111827] text-gray-400'}`}>
      {nome}
    </button>
  );

  return (
    <div className={embutido ? "space-y-2" : "bg-[#1f2937] border border-gray-700 rounded-xl p-3 space-y-2"}>
      {!embutido && <div className="flex items-center gap-2 text-white font-bold text-sm"><Truck className="w-4 h-4 text-blue-400" /> Instalação externa</div>}

      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label className={LABEL}>Local</label>
          <select value={local} onChange={e => setLocal(e.target.value)} className={IN}>
            {LOCAIS_INSTALACAO.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className={LABEL}>Horas</label>
          <input inputMode="decimal" value={horas} onChange={e => setHoras(e.target.value)} className={`${IN} w-16 `} />
        </div>
        <div>
          <label className={LABEL}>Deslocamento</label>
          <div className="flex gap-1.5">{btnMeio('nenhum', 'Sem')}{btnMeio('bike', 'Bicicleta')}{btnMeio('carro', 'Carro')}</div>
        </div>
        {meio !== 'nenhum' && (
          <div>
            <label className={LABEL}>{meio === 'carro' ? 'Km total (ida+volta)' : 'Km'}</label>
            <input inputMode="decimal" value={km} onChange={e => setKm(e.target.value)} className={`${IN} w-20 `} />
          </div>
        )}
        {meio === 'carro' && (<>
          <div>
            <label className={LABEL}>Horas viagem</label>
            <input inputMode="decimal" value={horasViagem} onChange={e => setHorasViagem(e.target.value)} className={`${IN} w-16 `} />
          </div>
          <div>
            <label className={LABEL}>Outros (pedágio...)</label>
            <MoneyInput value={outros} onChange={setOutros} className={`${IN} w-24 `} />
          </div>
        </>)}
        {meio === 'bike' && r.avaliar && (
          <div>
            <label className={LABEL}>Acima de 7 km — valor</label>
            <MoneyInput value={valorManual} onChange={setValorManual} className={`${IN} w-24 `} />
          </div>
        )}
      </div>

      <div className="text-xs text-gray-400 space-y-0.5">
        <div className="flex justify-between"><span>Mão de obra ({entrada.horas || 0} h × {fmtBRL(p.precoHora)}){r.minimoAplicado ? ' — mínimo do chamado' : ''}</span><span className="text-white">{fmtBRL(r.maoObra)}</span></div>
        {meio !== 'nenhum' && <div className="flex justify-between"><span>Deslocamento</span><span className="text-white">{fmtBRL(r.deslocamento)}</span></div>}
        {verCusto && <div className="flex justify-between text-amber-400/90"><span>Custo real</span><span>{fmtBRL(r.custo!)}</span></div>}
        <div className="flex justify-between text-sm font-bold text-white pt-1 border-t border-gray-700"><span>Total (aparece em 1 linha para o cliente)</span><span className="text-green-400">{fmtBRL(r.total)}</span></div>
      </div>

      <div className="flex gap-2 justify-end">
        {!embutido && <button onClick={onCancelar} className="px-3 py-1.5 rounded-lg text-xs font-bold text-gray-300 bg-gray-700 hover:bg-gray-600 flex items-center gap-1"><X className="w-3.5 h-3.5" /> Cancelar</button>}
        <button onClick={adicionar} disabled={entrada.horas <= 0}
          className="px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 flex items-center gap-1"><Check className="w-3.5 h-3.5" /> {editando ? 'Salvar item' : 'Adicionar item'}</button>
      </div>
    </div>
  );
}
