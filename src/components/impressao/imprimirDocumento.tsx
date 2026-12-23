// src/components/impressao/imprimirDocumento.tsx
//
// Imprime o documento (Venda ou Orçamento) num iframe invisível, contendo SÓ o documento —
// nada da interface do sistema, e sem janela nova (não depende de liberar pop-ups).

import { DocumentoImpressao, DocumentoImpressaoData } from './DocumentoImpressao';
import { LayoutImpressaoConfig } from '../../types/layoutImpressao';
import type { Configuracoes } from '../../types/configuracoes';
import { imprimirEmIframe } from './imprimirEmIframe';

export function imprimirDocumento(
  layout: LayoutImpressaoConfig,
  empresa: Partial<Configuracoes>,
  documento: DocumentoImpressaoData,
) {
  const titulo = `${documento.tipo === 'venda' ? 'Venda' : 'Orcamento'}${documento.numero ? `_${documento.numero}` : ''}`;
  imprimirEmIframe(titulo, <DocumentoImpressao layout={layout} empresa={empresa} documento={documento} />);
}
