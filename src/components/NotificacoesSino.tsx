import { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { Bell, Check, CheckCheck, ArrowDownCircle, ArrowUpCircle, CheckCircle2, Package, Truck, HardDrive, CalendarHeart, ShoppingCart } from 'lucide-react';
import { useNotificacoes, TipoNotif } from '../hooks/useNotificacoes';

const ICONE: Record<TipoNotif, any> = { pagar: ArrowDownCircle, receber: ArrowUpCircle, estoque: Package, compra: ShoppingCart, entrega: Truck, backup: HardDrive, campanha: CalendarHeart };
const COR = {
  critico: 'text-red-400 bg-red-500/10 border-red-500/30',
  atencao: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
  info:    'text-blue-400 bg-blue-500/10 border-blue-500/30',
  sugestao: 'text-purple-400 bg-purple-500/10 border-purple-500/30',   // datas comerciais
} as const;

export function NotificacoesSino() {
  const [aberto, setAberto] = useState(false);
  const raiz = useRef<HTMLDivElement>(null);
  const painel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 56, right: 8 });
  const navigate = useNavigate();
  const location = useLocation();
  const { atualizar, notificacoes, naoLidas, marcarLida, marcarTodasLidas } = useNotificacoes();

  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent | TouchEvent) => { const alvo = e.target as Node; if (!raiz.current?.contains(alvo) && !painel.current?.contains(alvo)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('mousedown', fora);
    document.addEventListener('touchstart', fora);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', fora);
      document.removeEventListener('touchstart', fora);
      document.removeEventListener('keydown', esc);
    };
  }, [aberto]);

  return (
    <div ref={raiz} className="relative">
      <button
        onClick={() => {
          const r = raiz.current?.getBoundingClientRect();
          if (r) setPos({ top: r.bottom + 12, right: Math.max(8, window.innerWidth - r.right - 8) });
          atualizar();
          setAberto(a => !a);
        }}
        className="relative text-gray-300 hover:text-white transition-colors w-10 h-10 md:w-auto md:h-auto flex items-center justify-center"
        aria-label={naoLidas > 0 ? `Notificações (${naoLidas} novas)` : 'Notificações'}
        aria-expanded={aberto}
      >
        <Bell className="w-5 h-5" />
        {naoLidas > 0 && (
          <span className="absolute -top-0.5 right-0 md:-top-1.5 md:-right-2 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-black flex items-center justify-center">
            {naoLidas > 99 ? '99+' : naoLidas}
          </span>
        )}
      </button>

      {aberto && createPortal(
        <div ref={painel} style={{ position: 'fixed', top: pos.top, right: pos.right, zIndex: 9999, backdropFilter: 'none' }}
          className="w-[min(24rem,calc(100vw-1rem))] floating-panel flex flex-col max-h-[70vh]">
          <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-b flex-wrap border-gray-700">
            <h3 className="text-sm font-bold text-white">Notificações</h3>
            <div className="flex items-center gap-1">
              <button onClick={marcarTodasLidas} disabled={naoLidas === 0}
                className="flex items-center gap-1 text-[11px] font-bold text-blue-400 hover:text-blue-300 disabled:text-gray-600 disabled:cursor-not-allowed px-2 py-1 rounded-md hover:bg-gray-700/40">
                <CheckCheck className="w-3.5 h-3.5" /> Marcar todas como lidas
              </button>
            </div>
          </div>

          <div className="overflow-y-auto overscroll-contain touch-pan-y p-2 space-y-1.5 max-h-[min(19rem,55vh)]">
            {notificacoes.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-10">
                <CheckCircle2 className="w-8 h-8 text-green-500" />
                <p className="text-xs text-gray-500">Tudo em dia! Sem notificações.</p>
              </div>
            ) : notificacoes.map(n => {
              const Icon = ICONE[n.tipo];
              return (
                <div key={n.key} className={`flex items-stretch gap-1 rounded-lg border transition-colors ${COR[n.nivel]}`}>
                  <button
                    onClick={() => { marcarLida(n.key); setAberto(false); navigate(n.rota, n.tipo === 'estoque' ? { state: { soAlertas: true, voltarPara: location.pathname + location.search } } : undefined); }}
                    className="flex-1 min-w-0 text-left flex items-start gap-2.5 p-2.5 hover:brightness-125">
                    <Icon className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold truncate">{n.titulo}</p>
                      <p className="text-[11px] text-gray-400 truncate">{n.detalhe}</p>
                    </div>
                  </button>
                  <button onClick={() => marcarLida(n.key)} title="Marcar só esta como lida"
                    className="flex-shrink-0 px-3 md:px-2 flex items-center text-gray-400 hover:text-white hover:bg-white/10 rounded-r-lg">
                    <Check className="w-4 h-4" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
