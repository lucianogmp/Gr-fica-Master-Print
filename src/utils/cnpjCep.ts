// src/utils/cnpjCep.ts
// Consulta pública de CNPJ (BrasilAPI) e CEP (ViaCEP) para preenchimento automático de cadastro.

export function apenasNumeros(valor: string): string {
  return (valor || '').replace(/\D/g, '');
}

export function formatarCNPJ(valor: string): string {
  const v = apenasNumeros(valor).slice(0, 14);
  return v
    .replace(/^(\d{2})(\d)/, '$1.$2')
    .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1/$2')
    .replace(/(\d{4})(\d)/, '$1-$2');
}

export function formatarCEP(valor: string): string {
  const v = apenasNumeros(valor).slice(0, 8);
  return v.replace(/^(\d{5})(\d)/, '$1-$2');
}

function formatarTelefone(dddTelefone?: string | null): string {
  const v = apenasNumeros(dddTelefone ?? '');
  if (v.length === 11) return `(${v.slice(0, 2)}) ${v.slice(2, 7)}-${v.slice(7)}`;
  if (v.length === 10) return `(${v.slice(0, 2)}) ${v.slice(2, 6)}-${v.slice(6)}`;
  return '';
}

export interface CNPJResultado {
  cnpj: string;
  razaoSocial: string;
  nomeFantasia: string;
  situacaoCadastral: string;
  cep: string;
  logradouro: string;
  numero: string;
  bairro: string;
  cidade: string;
  estado: string;
  email: string;
  telefone: string;
  cnaePrincipal: string;
}

type RespostaFonte = { status: number; json: any } | { erroRede: true };

async function pedir(url: string): Promise<RespostaFonte> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(url, { signal: ctrl.signal });
    let json: any = null;
    try { json = await r.json(); } catch { /* corpo vazio/erro */ }
    return { status: r.status, json };
  } catch {
    return { erroRede: true };
  } finally {
    clearTimeout(t);
  }
}

function montarResultado(cnpj: string, d: any): CNPJResultado {
  const cnaeDescricao = d.cnae_fiscal_descricao
    ? `${d.cnae_fiscal ?? ''} - ${d.cnae_fiscal_descricao}`.trim()
    : (d.cnae_fiscal ? String(d.cnae_fiscal) : '');
  return {
    cnpj: formatarCNPJ(cnpj),
    razaoSocial: d.razao_social ?? '',
    nomeFantasia: d.nome_fantasia ?? '',
    situacaoCadastral: d.descricao_situacao_cadastral ?? '',
    cep: d.cep ? formatarCEP(d.cep) : '',
    logradouro: [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(' ').trim(),
    numero: d.numero ?? '',
    bairro: d.bairro ?? '',
    cidade: d.municipio ?? '',
    estado: d.uf ?? '',
    email: (d.email ?? '').toLowerCase(),
    telefone: formatarTelefone(d.ddd_telefone_1),
    cnaePrincipal: cnaeDescricao,
  };
}

// Formato da API pública do CNPJ.ws (usada como reserva).
function montarDeCnpjWs(cnpj: string, d: any): CNPJResultado {
  const e = d.estabelecimento ?? {};
  const ativ = e.atividade_principal;
  return {
    cnpj: formatarCNPJ(cnpj),
    razaoSocial: d.razao_social ?? '',
    nomeFantasia: e.nome_fantasia ?? '',
    situacaoCadastral: e.situacao_cadastral ?? '',
    cep: e.cep ? formatarCEP(e.cep) : '',
    logradouro: [e.tipo_logradouro, e.logradouro].filter(Boolean).join(' ').trim(),
    numero: e.numero ?? '',
    bairro: e.bairro ?? '',
    cidade: e.cidade?.nome ?? '',
    estado: e.estado?.sigla ?? '',
    email: (e.email ?? '').toLowerCase(),
    telefone: formatarTelefone(`${e.ddd1 ?? ''}${e.telefone1 ?? ''}`),
    cnaePrincipal: ativ ? `${ativ.subclasse ?? ativ.id ?? ''} - ${ativ.descricao ?? ''}`.trim() : '',
  };
}

/**
 * Busca dados públicos de uma empresa pelo CNPJ. Tenta BrasilAPI e, se ela não responder
 * (fora do ar, bloqueada pelo navegador/antivírus/rede), tenta Minha Receita e CNPJ.ws.
 * Só diz "sem conexão" quando o aparelho realmente está sem internet.
 */
export async function buscarCNPJ(cnpjDigitado: string): Promise<CNPJResultado> {
  const cnpj = apenasNumeros(cnpjDigitado);
  if (cnpj.length !== 14) {
    throw new Error('CNPJ inválido. Digite os 14 números do CNPJ.');
  }

  const fontes: { url: string; montar: (c: string, d: any) => CNPJResultado }[] = [
    { url: `https://brasilapi.com.br/api/cnpj/v1/${cnpj}`, montar: montarResultado },
    { url: `https://minhareceita.org/${cnpj}`, montar: montarResultado },
    { url: `https://publica.cnpj.ws/cnpj/${cnpj}`, montar: montarDeCnpjWs },
  ];

  let algumaRespondeu = false;
  for (const f of fontes) {
    const r = await pedir(f.url);
    if ('erroRede' in r) continue;
    algumaRespondeu = true;
    if (r.status === 404) throw new Error('CNPJ não encontrado na Receita Federal.');
    if (r.status >= 200 && r.status < 300 && r.json) return f.montar(cnpj, r.json);
    // 429/5xx etc.: tenta a próxima fonte
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Sem internet no aparelho. Verifique a conexão e tente novamente.');
  }
  throw new Error(algumaRespondeu
    ? 'Os serviços de consulta de CNPJ estão instáveis agora. Tente novamente em instantes ou preencha à mão.'
    : 'Seu navegador não conseguiu acessar os serviços de consulta de CNPJ (a internet está ok). Pode ser bloqueio de antivírus, extensão/bloqueador de anúncios ou da rede. Tente em outra rede/aba anônima ou preencha à mão.');
}

export interface CEPResultado {
  cep: string;
  logradouro: string;
  bairro: string;
  cidade: string;
  estado: string;
}

/** Busca endereço pelo CEP (ViaCEP). Lança erro com mensagem amigável em caso de falha. */
export async function buscarCEP(cepDigitado: string): Promise<CEPResultado> {
  const cep = apenasNumeros(cepDigitado);
  if (cep.length !== 8) {
    throw new Error('CEP inválido. Digite os 8 números do CEP.');
  }

  let resp: Response;
  try {
    resp = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
  } catch {
    throw new Error('Sem conexão para consultar o CEP. Verifique sua internet e tente novamente.');
  }
  if (!resp.ok) {
    throw new Error('Não foi possível consultar o CEP agora. Tente novamente em instantes.');
  }

  const d = await resp.json();
  if (d.erro) {
    throw new Error('CEP não encontrado.');
  }

  return {
    cep: formatarCEP(cep),
    logradouro: d.logradouro ?? '',
    bairro: d.bairro ?? '',
    cidade: d.localidade ?? '',
    estado: d.uf ?? '',
  };
}
