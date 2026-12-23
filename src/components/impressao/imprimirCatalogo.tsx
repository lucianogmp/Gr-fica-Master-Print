// src/components/impressao/imprimirCatalogo.tsx
//
// Imprime o Catálogo de Produtos num iframe invisível — mesmo padrão de imprimirDocumento.tsx.

import { DocumentoCatalogo, DocumentoCatalogoData } from './DocumentoCatalogo';
import { LayoutCatalogoConfig } from '../../types/layoutImpressao';
import type { Configuracoes } from '../../types/configuracoes';
import { imprimirEmIframe } from './imprimirEmIframe';

export function imprimirCatalogo(
  layout: LayoutCatalogoConfig,
  empresa: Partial<Configuracoes>,
  documento: DocumentoCatalogoData,
) {
  imprimirEmIframe('Catalogo_de_Produtos', <DocumentoCatalogo layout={layout} empresa={empresa} documento={documento} />);
}
