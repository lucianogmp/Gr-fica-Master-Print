import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MonthInput } from './MonthInput';

/** Seletor de mês com setas (mesmo visual do Lançamentos). value/onChange no formato 'YYYY-MM'. */
export function SeletorMes({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  function deslocar(delta: number) {
    const [y, m] = value.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    onChange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return (
    <div className="flex items-center gap-1 bg-[#1f2937] border border-gray-700 rounded-xl px-1.5 py-1.5">
      <button onClick={() => deslocar(-1)} title="Mês anterior" className="p-1 rounded-md text-gray-400 hover:text-white hover:bg-gray-700 transition-colors">
        <ChevronLeft className="w-4 h-4" />
      </button>
      <MonthInput value={value} onChange={v => v && onChange(v)}
        className="bg-[#111827] border border-gray-700 rounded-lg px-3 py-1.5 text-white text-sm font-bold capitalize min-w-[150px]" />
      <button onClick={() => deslocar(1)} title="Próximo mês" className="p-1 rounded-md text-gray-400 hover:text-white hover:bg-gray-700 transition-colors">
        <ChevronRight className="w-4 h-4" />
      </button>
    </div>
  );
}
