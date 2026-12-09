// Gestão de Custos → Instalação: parâmetros de hora técnica e deslocamento (usados no item "Instalação externa").
import { useEffect, useState } from 'react';
import { Truck } from 'lucide-react';
import { useConfiguracoes } from '../../hooks/useConfiguracoes';
import { MoneyInput } from '../../components/ui/MoneyInput';
import { PctInput } from '../../components/ui/PctInput';
import { HelpTooltip } from '../../components/ui/HelpTooltip';

const fmtBRL = (v: number) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const IN = 'bg-[#111827] border border-gray-700 rounded-lg px-2.5 py-1.5 text-white text-base md:text-sm text-right focus:outline-none focus:border-blue-500';
const LABEL = 'text-[10px] font-bold text-gray-400 uppercase block mb-0.5';

export function Instalacao() {
  const { data: config, salvar, isSaving } = useConfiguracoes();
  const [f, setF] = useState({
    rem: 2000, dias: 10, horas: 4, margem: 60,
    b2: 10, b4: 15, b7: 20,
    consumo: 10, litro: 7, horaViagem: 0, minimo: 40,
  });
  const set = (k: keyof typeof f) => (v: number) => setF(p => ({ ...p, [k]: v }));

  useEffect(() => {
    if (!config) return;
    const n = (v: any, d: number) => (v == null ? d : Number(v));
    setF({
      rem: n(config.inst_remuneracao_mensal, 2000), dias: n(config.inst_dias_mes, 10), horas: n(config.inst_horas_dia, 4),
      margem: n(config.inst_margem_pct, 60),
      b2: n(config.inst_bike_ate_2km, 10), b4: n(config.inst_bike_ate_4km, 15), b7: n(config.inst_bike_ate_7km, 20),
      consumo: n(config.inst_carro_consumo_kml, 10), litro: n(config.inst_combustivel_litro, 7),
      horaViagem: n(config.inst_valor_hora_viagem, 0), minimo: n(config.inst_minimo_chamado, 40),
    });
  }, [config]);

  const horasMes = f.dias * f.horas;
  const custoHora = horasMes > 0 ? f.rem / horasMes : 0;
  const precoHora = f.margem < 100 ? custoHora / (1 - f.margem / 100) : 0;

  const numIn = (k: 'dias' | 'horas') => (
    <input inputMode="decimal" value={String(f[k]).replace('.', ',')}
      onChange={e => { const v = parseFloat(e.target.value.replace(',', '.')); setF(p => ({ ...p, [k]: isNaN(v) ? 0 : v })); }}
      className={`${IN} w-16`} />
  );

  async function handleSalvar() {
    await salvar({
      inst_remuneracao_mensal: f.rem, inst_dias_mes: f.dias, inst_horas_dia: f.horas, inst_margem_pct: f.margem,
      inst_bike_ate_2km: f.b2, inst_bike_ate_4km: f.b4, inst_bike_ate_7km: f.b7,
      inst_carro_consumo_kml: f.consumo, inst_combustivel_litro: f.litro,
      inst_valor_hora_viagem: f.horaViagem, inst_minimo_chamado: f.minimo,
    } as any);
  }

  const card = 'bg-[#1f2937] border border-gray-700 rounded-xl p-3 space-y-2';
  return (
    <div className="space-y-3 max-w-3xl">
      <div className="flex items-center gap-2 text-white font-bold"><Truck className="w-5 h-5 text-blue-400" /> Instalação e Deslocamento<HelpTooltip texto="Aqui ficam todos os valores usados no item 'Instalação externa' do orçamento e no deslocamento da placa. O local (fachada, vidro, loja...) não muda preço: só as horas e o deslocamento. Tudo que está escrito 'calculado automaticamente' não se edita; muda alterando os campos de origem." /></div>

      <div className={card}>
        <div className="text-xs font-bold text-gray-300 uppercase">Hora técnica</div>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={LABEL}>Remuneração mensal<HelpTooltip texto="Quanto você quer pagar ao técnico por mês (base do custo da hora). Você altera aqui." /></label><MoneyInput value={f.rem} onChange={set('rem')} className={`${IN} w-28`} /></div>
          <div><label className={LABEL}>Dias/mês<HelpTooltip texto="Quantos dias por mês o técnico realmente trabalha em instalação. Você altera aqui." /></label>{numIn('dias')}</div>
          <div><label className={LABEL}>Horas/dia<HelpTooltip texto="Horas de instalação por dia de trabalho. Você altera aqui." /></label>{numIn('horas')}</div>
          <div><label className={LABEL}>Margem s/ preço<HelpTooltip texto="Margem de lucro sobre o PREÇO de venda (não sobre o custo). Preço/hora = custo/hora ÷ (1 − margem). Você altera aqui." /></label><PctInput value={f.margem} onChange={set('margem')} className={`${IN} w-20`} /></div>
          <div><label className={LABEL}>Mínimo por chamado<HelpTooltip texto="Valor mínimo cobrado pela mão de obra de uma instalação, mesmo que dure poucos minutos. Você altera aqui." /></label><MoneyInput value={f.minimo} onChange={set('minimo')} className={`${IN} w-24`} /></div>
        </div>
        <div className="text-xs text-gray-400">
          Custo/hora<HelpTooltip texto="CALCULADO AUTOMATICAMENTE: remuneração mensal ÷ (dias/mês × horas/dia). Não é editado direto; muda alterando os campos acima." /> <b className="text-white">{fmtBRL(custoHora)}</b> · Preço/hora<HelpTooltip texto="CALCULADO AUTOMATICAMENTE: custo/hora ÷ (1 − margem). É o valor cobrado por hora de instalação no orçamento." /> <b className="text-green-400">{fmtBRL(precoHora)}</b>
          <span className="text-gray-500"> (margem sobre o preço de venda: custo ÷ (1 − margem))</span>
        </div>
      </div>

      <div className={card}>
        <div className="text-xs font-bold text-gray-300 uppercase">Deslocamento de bicicleta (valor fixo por faixa)</div>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={LABEL}>Até 2 km<HelpTooltip texto="Valor fixo de deslocamento de bicicleta até 2 km. Você altera aqui." /></label><MoneyInput value={f.b2} onChange={set('b2')} className={`${IN} w-24`} /></div>
          <div><label className={LABEL}>Até 4 km<HelpTooltip texto="Valor fixo de deslocamento de bicicleta de 2 a 4 km. Você altera aqui." /></label><MoneyInput value={f.b4} onChange={set('b4')} className={`${IN} w-24`} /></div>
          <div><label className={LABEL}>Até 7 km<HelpTooltip texto="Valor fixo de deslocamento de bicicleta de 4 a 7 km. Acima disso o valor é digitado no item. Você altera aqui." /></label><MoneyInput value={f.b7} onChange={set('b7')} className={`${IN} w-24`} /></div>
        </div>
        <div className="text-[11px] text-gray-500">Acima de 7 km o valor é avaliado na hora, direto no item.</div>
      </div>

      <div className={card}>
        <div className="text-xs font-bold text-gray-300 uppercase">Deslocamento de carro</div>
        <div className="flex flex-wrap items-end gap-3">
          <div><label className={LABEL}>Consumo (km/L)<HelpTooltip texto="Quantos km o carro faz por litro. Você altera aqui." /></label>
            <input inputMode="decimal" value={String(f.consumo).replace('.', ',')}
              onChange={e => { const v = parseFloat(e.target.value.replace(',', '.')); setF(p => ({ ...p, consumo: isNaN(v) ? 0 : v })); }} className={`${IN} w-20`} /></div>
          <div><label className={LABEL}>Combustível (R$/L)<HelpTooltip texto="Preço do litro do combustível. Atualize aqui quando mudar. Você altera aqui." /></label><MoneyInput value={f.litro} onChange={set('litro')} className={`${IN} w-24`} /></div>
          <div><label className={LABEL}>Valor/hora de viagem<HelpTooltip texto="Quanto vale cada hora dirigindo (ida + volta). Começa em R$ 0. Você altera aqui." /></label><MoneyInput value={f.horaViagem} onChange={set('horaViagem')} className={`${IN} w-24`} /></div>
        </div>
        <div className="text-[11px] text-gray-500">Custo = km total ÷ consumo × combustível + horas de viagem × valor/hora + outros (pedágio etc.). O deslocamento é repassado pelo custo, sem margem.</div>
      </div>

      <button onClick={handleSalvar} disabled={isSaving}
        className="bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white px-4 py-2 rounded-xl font-bold text-sm">
        {isSaving ? 'Salvando...' : 'Salvar parâmetros'}
      </button>
    </div>
  );
}
