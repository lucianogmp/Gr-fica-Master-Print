// Item "Instalação externa": mão de obra por hora + deslocamento (bicicleta por faixa de km, ou carro por km/consumo).
// Os valores vêm de Gestão de Custos → Instalação; aqui só se informa horas, meio e km.
import { useState } from 'react';
import { Truck, Check, X } from 'lucide-react';
import { useConfiguracoes } from '../../hooks/useConfiguracoes';
import { useRole } from '../../hooks/useRole';
import { MoneyInput } from '../ui/MoneyInput';
import { HelpTooltip } from '../ui/HelpTooltip';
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
          <label className={LABEL}>Local<HelpTooltip texto="Só identifica onde será a instalação (aparece no nome do item para o cliente). NÃO muda o preço: o valor depende só das horas e do deslocamento." /></label>
          <select value={local} onChange={e => setLocal(e.target.value)} className={IN}>
            {LOCAIS_INSTALACAO.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
        </div>
        <div>
          <label className={LABEL}>Horas<HelpTooltip texto="Tempo estimado de trabalho no local. Preço = horas × preço/hora (hoje R$ 125/h, calculado automaticamente a partir da remuneração e da margem). Existe um valor mínimo por chamado. Para alterar: Gestão de Custos → Instalação." /></label>
          <input inputMode="decimal" value={horas} onChange={e => setHoras(e.target.value)} className={`${IN} w-16 `} />
        </div>
        <div>
          <label className={LABEL}>Deslocamento<HelpTooltip texto="Sem: o técnico já está no local. Bicicleta: valor fixo por faixa de km (até 2, 4 e 7 km). Carro: km total ÷ consumo × preço do combustível + horas de viagem × valor/hora + outros. O deslocamento é repassado pelo custo, sem margem. Valores em Gestão de Custos → Instalação." /></label>
          <div className="flex gap-1.5">{btnMeio('nenhum', 'Sem')}{btnMeio('bike', 'Bicicleta')}{btnMeio('carro', 'Carro')}</div>
        </div>
        {meio !== 'nenhum' && (
          <div>
            <label className={LABEL}>{meio === 'carro' ? 'Km total (ida+volta)' : 'Km'}<HelpTooltip texto="Distância até o cliente. Na bicicleta define a faixa de preço; acima de 7 km você informa o valor na hora. No carro, informe a distância total (ida + volta)." /></label>
            <input inputMode="decimal" value={km} onChange={e => setKm(e.target.value)} className={`${IN} w-20 `} />
          </div>
        )}
        {meio === 'carro' && (<>
          <div>
            <label className={LABEL}>Horas viagem<HelpTooltip texto="Só carro: tempo dirigindo (ida + volta). Multiplica pelo 'valor/hora de viagem' de Gestão de Custos → Instalação (começa em R$ 0)." /></label>
            <input inputMode="decimal" value={horasViagem} onChange={e => setHorasViagem(e.target.value)} className={`${IN} w-16 `} />
          </div>
          <div>
            <label className={LABEL}>Outros (pedágio...)<HelpTooltip texto="Só carro: gastos extras como pedágio ou estacionamento. Entram somados no deslocamento, sem margem." /></label>
            <MoneyInput value={outros} onChange={setOutros} className={`${IN} w-24 `} />
          </div>
        </>)}
        {meio === 'bike' && r.avaliar && (
          <div>
            <label className={LABEL}>Acima de 7 km — valor<HelpTooltip texto="Distância fora das faixas da bicicleta: o valor é avaliado por você na hora." /></label>
            <MoneyInput value={valorManual} onChange={setValorManual} className={`${IN} w-24 `} />
          </div>
        )}
      </div>

      <div className="text-xs text-gray-400 space-y-0.5">
        <div className="flex justify-between"><span className="flex items-center gap-1">Mão de obra<HelpTooltip texto="Horas × preço/hora (calculado automaticamente: remuneração ÷ horas do mês, com a margem sobre o preço de venda). Respeita o mínimo por chamado. Para mudar: Gestão de Custos → Instalação." /> ({entrada.horas || 0} h × {fmtBRL(p.precoHora)}){r.minimoAplicado ? ' — mínimo do chamado' : ''}</span><span className="text-white">{fmtBRL(r.maoObra)}</span></div>
        {meio !== 'nenhum' && <div className="flex justify-between"><span>Deslocamento (repassado pelo custo, sem margem)</span><span className="text-white">{fmtBRL(r.deslocamento)}</span></div>}
        {verCusto && <div className="flex justify-between text-amber-400/90"><span className="flex items-center gap-1">Custo real<HelpTooltip texto="Só dono/admin veem. Horas × custo/hora (sem margem) + deslocamento. O lucro é a diferença entre o total e este valor." /></span><span>{fmtBRL(r.custo!)}</span></div>}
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
