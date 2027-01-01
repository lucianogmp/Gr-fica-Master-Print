// Gera as datas/valores de um lançamento repetido ou parcelado (salário, aluguel, boleto parcelado...).
export type Frequencia = 'semanal' | 'quinzenal' | 'mensal' | 'bimestral' | 'trimestral' | 'semestral' | 'anual';

export const FREQUENCIAS: { value: Frequencia; label: string }[] = [
  { value: 'semanal', label: 'Semanal' },
  { value: 'quinzenal', label: 'Quinzenal' },
  { value: 'mensal', label: 'Mensal' },
  { value: 'bimestral', label: 'Bimestral' },
  { value: 'trimestral', label: 'Trimestral' },
  { value: 'semestral', label: 'Semestral' },
  { value: 'anual', label: 'Anual' },
];

const MESES: Record<string, number> = { mensal: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 };
const pad = (n: number) => String(n).padStart(2, '0');

/** Soma "passos" à data inicial (AAAA-MM-DD). Mensal em diante mantém o dia do mês original
 *  (dia 31 vira o último dia dos meses menores), sem acumular o erro de um mês pro outro. */
export function somarPeriodo(inicioISO: string, freq: Frequencia, passos: number): string {
  const [a, m, d] = inicioISO.split('-').map(Number);
  if (freq === 'semanal' || freq === 'quinzenal') {
    const dt = new Date(Date.UTC(a, m - 1, d + passos * (freq === 'semanal' ? 7 : 15)));
    return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
  }
  const total = (m - 1) + passos * MESES[freq];
  const ano = a + Math.floor(total / 12);
  const mes = ((total % 12) + 12) % 12;
  const ultimo = new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();
  return `${ano}-${pad(mes + 1)}-${pad(Math.min(d, ultimo))}`;
}

/** valorEhTotal: o valor digitado é o total a dividir (a última parcela absorve os centavos que sobram). */
export function gerarParcelas(inicioISO: string, n: number, freq: Frequencia, valor: number, valorEhTotal: boolean) {
  const cent = Math.round(valor * 100);
  const base = valorEhTotal ? Math.floor(cent / n) : cent;
  return Array.from({ length: n }, (_, i) => {
    const c = valorEhTotal && i === n - 1 ? cent - base * (n - 1) : base;
    return { num: i + 1, data: somarPeriodo(inicioISO, freq, i), valor: c / 100 };
  });
}
