// Instalação externa + deslocamento. Parâmetros em Gestão de Custos → Instalação (tabela configuracoes, inst_*).
// Regras: preço/hora = custo/hora ÷ (1 − margem) (margem sobre o preço de venda); deslocamento é repassado
// pelo custo (sem margem); mínimo por chamado vale para a mão de obra; instalação entra direto no preço.

export type MeioDeslocamento = 'nenhum' | 'bike' | 'carro';

export interface ParamsInstalacao {
  precoHora: number;
  custoHora: number | null;      // vendedor não recebe (null)
  bikeAte2: number; bikeAte4: number; bikeAte7: number;
  consumoKmL: number; combustivelLitro: number; valorHoraViagem: number;
  minimoChamado: number;
}

export interface EntradaInstalacao {
  horas: number;
  meio: MeioDeslocamento;
  km: number;              // bike: distância; carro: km total (ida + volta)
  horasViagem: number;     // só carro
  outros: number;          // pedágio, estacionamento...
  valorManual?: number | null; // bike acima de 7 km: valor avaliado na mão
}

export interface DetalheInstalacao extends EntradaInstalacao {
  local: string;
  preco_hora: number;
  mao_obra: number;
  minimo_aplicado: boolean;
  deslocamento: number;
  total: number;
  custo: number | null;
}

export const LOCAIS_INSTALACAO = ['Fachada', 'Vidro', 'Loja (interna)', 'Veículo', 'Outro'] as const;

const n = (v: any, d = 0) => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? d : Number(v));
const r2 = (v: number) => Math.round(v * 100) / 100;

export function paramsDaConfig(c: any): ParamsInstalacao {
  return {
    precoHora: n(c?.inst_preco_hora, 125),
    custoHora: c?.inst_custo_hora == null ? null : n(c.inst_custo_hora),
    bikeAte2: n(c?.inst_bike_ate_2km, 10), bikeAte4: n(c?.inst_bike_ate_4km, 15), bikeAte7: n(c?.inst_bike_ate_7km, 20),
    consumoKmL: n(c?.inst_carro_consumo_kml, 10), combustivelLitro: n(c?.inst_combustivel_litro, 7),
    valorHoraViagem: n(c?.inst_valor_hora_viagem, 0), minimoChamado: n(c?.inst_minimo_chamado, 40),
  };
}

export function calcDeslocamento(e: EntradaInstalacao, p: ParamsInstalacao): { valor: number; avaliar: boolean } {
  if (e.meio === 'bike') {
    if (e.km <= 0) return { valor: 0, avaliar: false };
    if (e.km <= 2) return { valor: p.bikeAte2, avaliar: false };
    if (e.km <= 4) return { valor: p.bikeAte4, avaliar: false };
    if (e.km <= 7) return { valor: p.bikeAte7, avaliar: false };
    return { valor: n(e.valorManual), avaliar: true };
  }
  if (e.meio === 'carro') {
    const combustivel = p.consumoKmL > 0 ? (e.km / p.consumoKmL) * p.combustivelLitro : 0;
    return { valor: r2(combustivel + e.horasViagem * p.valorHoraViagem + e.outros), avaliar: false };
  }
  return { valor: 0, avaliar: false };
}

export function calcInstalacao(e: EntradaInstalacao, p: ParamsInstalacao) {
  const bruta = e.horas * p.precoHora;
  const maoObra = e.horas > 0 ? r2(Math.max(bruta, p.minimoChamado)) : 0;
  const { valor: deslocamento, avaliar } = calcDeslocamento(e, p);
  const total = r2(maoObra + deslocamento);
  const custo = p.custoHora == null ? null : r2(e.horas * p.custoHora + deslocamento);
  return { maoObra, minimoAplicado: e.horas > 0 && bruta < p.minimoChamado, deslocamento, avaliar, total, custo };
}

export function descricaoInstalacao(d: Pick<DetalheInstalacao, 'local' | 'horas' | 'meio' | 'km'>) {
  const h = String(d.horas).replace('.', ',');
  const desloc = d.meio === 'nenhum' ? '' : ` + deslocamento (${d.meio === 'bike' ? 'bicicleta' : 'carro'}, ${String(d.km).replace('.', ',')} km)`;
  return `Instalação externa${d.local ? ' — ' + d.local : ''} (${h} h${desloc})`;
}
