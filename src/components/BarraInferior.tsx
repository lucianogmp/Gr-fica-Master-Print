// Barra fixa no rodapé da ÁREA DE CONTEÚDO (ao lado do menu lateral, nunca por cima dele).
// O conteúdo vai para o espaço reservado em Layout.tsx (#barra-inferior), embaixo da rolagem da tela,
// então a barra fica sempre colada embaixo, mesmo com a lista curta ou rolando.
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function BarraInferior({ children }: { children: ReactNode }) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setSlot(document.getElementById('barra-inferior')); }, []);
  return slot ? createPortal(children, slot) : null;
}
