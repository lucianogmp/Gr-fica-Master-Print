// src/lib/planilhaFechamento.ts
//
// Planilha do Fechamento de fornecedor, no mesmo layout da planilha antiga da gráfica:
// DATA | MATERIAL | NOME | QUANT | LARG. | ALT. | V. METRO | VALOR TOTAL
// O valor total é FÓRMULA (quant × larg × alt × valor do metro), então dá para editar na planilha
// antes de fechar e o total se recalcula sozinho.
import type { LinhaFechamento } from '../hooks/useFechamentoFornecedor';

const AZUL = 'FF2F6EBA';
const AZUL_CLARO = 'FFEAF1FB';
const BORDA = { style: 'thin' as const, color: { argb: 'FFB7C4D6' } };
const MOEDA = '"R$" #,##0.00';

function materialDe(nome: string) {
  const n = nome.toLowerCase();
  if (n.includes('lona')) return 'LONA';
  if (n.includes('banner')) return 'BANNER';
  if (n.includes('adesivo')) return 'ADESIVO';
  return nome.toUpperCase();
}

export async function gerarPlanilhaFechamento(nomeArquivo: string, linhas: LinhaFechamento[]) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Fechamento', { views: [{ state: 'frozen', ySplit: 1 }] });

  ws.columns = [
    { header: 'DATA', key: 'data', width: 9 },
    { header: 'MATERIAL', key: 'material', width: 13 },
    { header: 'NOME', key: 'nome', width: 34 },
    { header: 'QUANT', key: 'qtd', width: 8 },
    { header: 'LARG.', key: 'larg', width: 8 },
    { header: 'ALT.', key: 'alt', width: 8 },
    { header: 'V. METRO', key: 'vm', width: 12 },
    { header: 'VALOR TOTAL', key: 'total', width: 14 },
  ];

  const cab = ws.getRow(1);
  cab.height = 20;
  cab.eachCell(c => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.border = { top: BORDA, bottom: BORDA, left: BORDA, right: BORDA };
  });

  const ordenadas = [...linhas].sort((a, b) => a.data.localeCompare(b.data));
  ordenadas.forEach((l, i) => {
    const r = i + 2;
    const temMedidas = !!(l.largura && l.altura);
    const data = l.data ? new Date(l.data + 'T12:00:00') : null;
    const row = ws.addRow({
      data, material: materialDe(l.tipo), nome: (l.nome_arquivo || l.cliente || '').toUpperCase(),
      qtd: l.quantidade,
      larg: temMedidas ? l.largura : null, alt: temMedidas ? l.altura : null,
      vm: l.preco_m2 != null ? Number(l.preco_m2.toFixed(2)) : null,
      total: temMedidas && l.preco_m2 != null
        ? { formula: `D${r}*E${r}*F${r}*G${r}`, result: l.total }
        : l.total,
    });
    row.eachCell({ includeEmpty: true }, (c, col) => {
      c.border = { top: BORDA, bottom: BORDA, left: BORDA, right: BORDA };
      c.alignment = { horizontal: col === 3 ? 'left' : 'center', vertical: 'middle' };
      if (i % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL_CLARO } };
    });
    row.getCell(1).numFmt = 'dd/mmm';
    row.getCell(5).numFmt = 'General';
    row.getCell(6).numFmt = 'General';
    row.getCell(7).numFmt = MOEDA;
    row.getCell(8).numFmt = MOEDA;
  });

  // Linha de total (soma o que estiver na coluna, inclusive após edições)
  const ultima = ordenadas.length + 1;
  const tot = ws.addRow({ nome: 'TOTAL', total: { formula: `SUM(H2:H${ultima})`, result: ordenadas.reduce((s, l) => s + l.total, 0) } });
  tot.eachCell({ includeEmpty: true }, (c, col) => {
    c.font = { bold: true };
    c.border = { top: { style: 'medium', color: { argb: AZUL } }, bottom: BORDA, left: BORDA, right: BORDA };
    c.alignment = { horizontal: col === 3 ? 'right' : 'center', vertical: 'middle' };
  });
  tot.getCell(8).numFmt = MOEDA;

  ws.autoFilter = { from: 'A1', to: `H${ultima}` };

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `fechamento-${nomeArquivo.replace(/\W+/g, '-').toLowerCase()}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
