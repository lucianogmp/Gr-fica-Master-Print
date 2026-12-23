// src/components/impressao/imprimirEmIframe.tsx
//
// Imprime um documento SEM abrir janela nova: monta o documento num iframe invisível da própria página
// e chama o print() dele. Funciona em qualquer navegador e nunca cai no bloqueador de pop-ups
// (o window.open antigo era bloqueado em silêncio, principalmente depois de um await ou em impressão em lote).
// O iframe só tem o documento (nada da interface do sistema), então o que sai impresso é só ele.

import type { ReactElement } from 'react';
import { createRoot } from 'react-dom/client';

export function imprimirEmIframe(titulo: string, conteudo: ReactElement) {
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:210mm;height:297mm;border:0;';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    window.alert('Não foi possível preparar a impressão neste navegador. Tente atualizar a página.');
    return;
  }

  doc.open();
  doc.write(`<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <title>${titulo}</title>
    <style>
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; background: #ffffff; }
      @page { size: A4; margin: 10mm; }
      @media print {
        body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      }
    </style>
  </head>
  <body>
    <div id="print-root"></div>
  </body>
</html>`);
  doc.close();

  const container = doc.getElementById('print-root');
  if (!container) { iframe.remove(); return; }
  const root = createRoot(container);
  root.render(conteudo);

  const tituloOriginal = document.title;
  let limpou = false;
  const limpar = () => {
    if (limpou) return;
    limpou = true;
    document.title = tituloOriginal;
    setTimeout(() => { try { root.unmount(); } catch { /* já desmontado */ } iframe.remove(); }, 500);
  };

  // espera o React desenhar e as imagens (logo) carregarem; depois imprime
  setTimeout(async () => {
    const imgs = Array.from(doc.images);
    await Promise.all(imgs.map(im => im.complete ? Promise.resolve() : new Promise<void>(res => {
      im.onload = () => res(); im.onerror = () => res();
      setTimeout(res, 3000);
    })));
    // o nome do PDF sugerido pelo navegador vem do título da página
    document.title = titulo;
    win.addEventListener('afterprint', limpar);
    win.focus();
    win.print();
    // plano B para navegadores que não disparam afterprint
    setTimeout(limpar, 120_000);
  }, 350);
}
