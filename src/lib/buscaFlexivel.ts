// src/lib/buscaFlexivel.ts
//
// Busca flexível usada em todas as caixas de pesquisa do sistema.
//
// Problema que resolve: buscar "lona placa" não achava "Placa Fachada —
// Lona 440g", porque o texto tinha que aparecer EXATAMENTE na ordem
// digitada. Também não achava "ilhos" quando o cadastro tinha "ilhós"
// (acento).
//
// Regra: TODAS as palavras digitadas precisam aparecer em algum lugar do
// texto-alvo, em QUALQUER ordem, ignorando acento e maiúscula/minúscula.

/** Remove acentos pra comparação mais tolerante (ex: "ilhós" casa com "ilhos"). */
function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    // pontuação e símbolos não contam (ponto, hífen, parênteses, barra...): viram espaço
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pontua o quanto `campos` combinam com o que foi digitado (para ORDENAR resultados). -1 = não combina.
 * Ignora acento, maiúscula e pontuação; todas as palavras digitadas precisam aparecer (em qualquer ordem).
 * Quanto melhor: nome que COMEÇA com o texto > palavra do nome que começa com o texto > texto em qualquer
 * parte. Se o texto foi digitado COM acento e bate exatamente com o acento do cadastro, ganha um bônus.
 * Telefone/CPF: também compara só os dígitos (ex.: "996166651" acha "(27) 99616-6651").
 */
export function pontuarBusca(campos: (string | number | null | undefined)[], termoBusca: string): number {
  const termo = termoBusca.trim();
  if (!termo) return 0;
  const lista = campos.filter(c => c !== null && c !== undefined && String(c) !== '').map(String);
  if (lista.length === 0) return -1;
  const alvo = normalizar(lista.join(' '));
  const digitosAlvo = lista.join(' ').replace(/\D/g, '');
  const palavras = normalizar(termo).split(' ').filter(Boolean);
  const soDigitos = termo.replace(/\D/g, '');
  const achouPorDigitos = soDigitos.length >= 4 && /^[\d\s.\-()/]+$/.test(termo) && digitosAlvo.includes(soDigitos);
  if (!achouPorDigitos && !palavras.every(p => alvo.includes(p))) return -1;
  const nome = normalizar(lista[0]);
  const frase = palavras.join(' ');
  let pontos = 1;
  if (nome.startsWith(frase)) pontos = 4;
  else if (nome.split(' ').some(w => w.startsWith(palavras[0]))) pontos = 3;
  else if (nome.includes(palavras[0])) pontos = 2;
  if (termo.toLowerCase() !== normalizar(termo) && lista[0].toLowerCase().includes(termo.toLowerCase())) pontos += 0.5;
  return pontos;
}

/**
 * true se TODAS as palavras de `termoBusca` aparecem em `textoAlvo`, em
 * qualquer ordem. Termo vazio sempre casa (não filtra nada).
 *
 * Ex: correspondeABusca("Placa Fachada — Lona 440g", "lona placa") → true
 */
export function correspondeABusca(textoAlvo: string | null | undefined, termoBusca: string): boolean {
  const termo = termoBusca.trim();
  if (!termo) return true;
  if (!textoAlvo) return false;
  const alvoNormalizado = normalizar(textoAlvo);
  const palavras = normalizar(termo).split(/\s+/).filter(Boolean);
  return palavras.every(p => alvoNormalizado.includes(p));
}

/**
 * Mesma lógica, combinando vários campos de uma vez (ex: nome + categoria
 * + telefone) — útil quando a busca deve achar por qualquer um desses
 * campos, mesmo que as palavras digitadas estejam espalhadas entre eles.
 *
 * Ex: correspondeABuscaEmCampos(["João Silva", "11999998888"], "silva 9999")
 */
export function correspondeABuscaEmCampos(campos: (string | number | null | undefined)[], termoBusca: string): boolean {
  const termo = termoBusca.trim();
  if (!termo) return true;
  const alvoNormalizado = normalizar(campos.filter(c => c !== null && c !== undefined).map(String).join(' '));
  const palavras = normalizar(termo).split(/\s+/).filter(Boolean);
  return palavras.every(p => alvoNormalizado.includes(p));
}
