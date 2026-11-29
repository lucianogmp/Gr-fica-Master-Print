import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  children: React.ReactNode;
  actions?: React.ReactNode;
  maxWidth?: string;
}

export function Modal({ open, onClose, title, children, actions, maxWidth = '480px' }: ModalProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  // Só fecha se o clique COMEÇOU e TERMINOU no fundo escuro (overlay), não só
  // onde ele terminou. Sem isso, selecionar texto num campo (Ctrl+A, duplo
  // clique, ou arrastar pra selecionar) às vezes "solta" o clique fora do
  // campo — o navegador então dispara um click que teria o overlay como alvo,
  // fechando o popup sem querer no meio da edição.
  const mouseDownNoOverlay = useRef(false);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    if (open) document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  const rodapeRef = useRef<HTMLDivElement>(null);

  // Enter num campo de texto/número/data do popup = clicar no botão principal (o último do rodapé,
  // normalmente "Salvar"). Não vale pra textarea (Enter = nova linha), nem pra campos de busca com
  // lista (combobox) ou marcados com data-no-enter-save, nem se o próprio campo já tratou o Enter.
  function enterSalva(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'Enter' || e.defaultPrevented || e.shiftKey || e.nativeEvent.isComposing) return;
    const alvo = e.target as HTMLInputElement;
    if (alvo.tagName !== 'INPUT' || alvo.readOnly || alvo.disabled) return;
    if (['checkbox', 'radio', 'button', 'submit', 'file', 'search'].includes(alvo.type)) return;
    if (alvo.getAttribute('role') === 'combobox' || alvo.hasAttribute('aria-autocomplete') || alvo.closest('[data-no-enter-save]')) return;
    const botoes = rodapeRef.current?.querySelectorAll<HTMLButtonElement>('button');
    const principal = botoes && botoes[botoes.length - 1];
    if (!principal || principal.disabled) return;
    e.preventDefault();
    principal.click();
  }

  if (!open) return null;

  return (
    <div
      ref={overlayRef}
      onMouseDown={e => { mouseDownNoOverlay.current = e.target === overlayRef.current; }}
      onMouseUp={e => {
        if (mouseDownNoOverlay.current && e.target === overlayRef.current) onClose();
        mouseDownNoOverlay.current = false;
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-2 sm:p-4"
    >
      <div
        className="bg-[#1f2937] border border-gray-700 rounded-2xl shadow-2xl w-full flex flex-col max-h-[92dvh] md:max-h-[90vh] min-w-0"
        style={{ maxWidth }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 md:px-6 py-3 md:py-4 gap-2 border-b border-gray-700 flex-shrink-0">
          <div className="font-bold text-white text-base min-w-0">{title}</div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-white w-9 h-9 md:w-8 md:h-8 flex-shrink-0 flex items-center justify-center rounded-lg hover:bg-gray-700 transition-all"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 md:px-6 py-4 md:py-5" onKeyDown={enterSalva}>
          {children}
        </div>

        {/* Footer */}
        {actions && (
          <div ref={rodapeRef} className="flex justify-end flex-wrap gap-2 md:gap-3 px-4 md:px-6 py-3 md:py-4 border-t border-gray-700 flex-shrink-0">
            {actions}
          </div>
        )}
      </div>
    </div>
  );
}
