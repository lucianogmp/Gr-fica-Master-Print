// Consumíveis de impressoras por página (laser / jato): só o registro das COMPRAS.
// O custo por página sai do gasto real ÷ páginas do contador da impressora (ver lib/custoRealConsumivel.ts).
import { Modal } from '../../../components/ui/Modal';
import { useState } from 'react';
import { Plus, Pencil, X, Info } from 'lucide-react';
import { useConsumiveis } from '../../../hooks/useEquipamentos';
import { CustoEquipamento } from '../../../lib/custoEquipamento';
import { Consumivel, Equipamento } from '../../../types/equipamento';
import { useConfirm } from '../../../components/ui/ConfirmModal';
import { MoneyInput } from '../../../components/ui/MoneyInput';
import { QtdInput } from '../../../components/ui/QtdInput';
import { InteiroInput } from '../../../components/ui/InteiroInput';
import { DarkSelect } from '../../../components/ui/DarkSelect';
import { HelpTooltip } from '../../../components/ui/HelpTooltip';
import { tecnologiaDe } from '../../../lib/tecnologias';
import { IN, LABEL, BTN_SALVAR, BTN_CANCELAR, fmtBRL } from './ui';

const hoje = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const UNID = ['unidade', 'kg', 'g', 'litro', 'ml'];
const fmtData = (d?: string | null) => (d ? d.split('-').reverse().join('/') : '—');
const fmtPag = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 4 });
const COR_STATUS: Record<string, string> = { ok: 'text-green-400', estimada: 'text-blue-300', parcial: 'text-yellow-400', medindo: 'text-gray-400', sem_data: 'text-yellow-400', sem_leitura: 'text-yellow-400' };

const AJUDA_GERAL = 'Registre cada compra (data, preço pago e peso/quantidade). Você não precisa saber o rendimento: o sistema mede sozinho. Custo por página = o que foi gasto nas compras anteriores à última ÷ páginas que o contador da impressora marcou entre a primeira e a última compra. A cobertura (de 1% a 100%) já entra na conta porque o gasto é real. Com uma compra só, o valor aparece como "parcial" depois de 500 páginas. Precisa da impressora vinculada em Impressoras → Configurar.';

export function ComprasConsumiveis({ equipamento, custo }: { equipamento: Equipamento; custo: CustoEquipamento }) {
  const { data: todos = [], criar, atualizar, deletar, isSaving } = useConsumiveis();
  const { confirmar, ConfirmModal } = useConfirm();
  const tec = tecnologiaDe(equipamento.tecnologia);
  const doEq = todos.filter(c => c.equipamento_id === equipamento.id);
  const ehFicha = (c: Consumivel) => !c.data_compra && Number(c.preco_compra) <= 0;
  const fichas = doEq.filter(ehFicha);
  const itens = doEq.filter(c => !ehFicha(c))
    .sort((a, b) => a.nome.localeCompare(b.nome) || (b.data_compra ?? '').localeCompare(a.data_compra ?? ''));
  const calc = (id: string) => custo.consumiveis.find(x => x.id === id);

  const [aberto, setAberto] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const VAZIO = { nome: '', data: hoje(), preco: 0, qtd: '', unidade: 'unidade', obs: '' };
  const [f, setF] = useState(VAZIO);
  const set = <K extends keyof typeof VAZIO>(k: K, v: (typeof VAZIO)[K]) => setF(p => ({ ...p, [k]: v }));

  function novo(nome = '') { setEditId(null); setF({ ...VAZIO, data: hoje(), nome }); setAberto(true); }
  function editar(c: Consumivel) {
    setEditId(c.id);
    setF({ nome: c.nome, data: c.data_compra ?? '', preco: Number(c.preco_compra), qtd: String(c.quantidade_adquirida ?? ''),
      unidade: UNID.includes(c.unidade) ? c.unidade : 'unidade', obs: c.observacoes ?? '' });
    setAberto(true);
  }
  function fechar() { setAberto(false); setEditId(null); }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!f.nome.trim()) return;
    const dados: Partial<Consumivel> = {
      equipamento_id: equipamento.id, nome: f.nome.trim(), unidade: f.unidade, preco_compra: f.preco,
      quantidade_adquirida: parseFloat(String(f.qtd).replace(',', '.')) || 1, rendimento: null,
      base_calculo: 'por_unidade', data_compra: f.data || null, observacoes: f.obs.trim() || null,
    };
    if (editId) await atualizar({ id: editId, dados }); else await criar({ ...dados, ativo: true });
    fechar();
  }

  const nomes = Array.from(new Set([...(tec?.sugeridos ?? []).map(s => s.nome), ...doEq.map(i => i.nome)]));
  const [novoItem, setNovoItem] = useState('');
  const fichaDe = (nome: string) => fichas.find(c => c.nome.trim().toLowerCase() === nome.trim().toLowerCase());
  const realDe = (nome: string) => doEq.filter(c => c.nome.trim().toLowerCase() === nome.trim().toLowerCase())
    .map(c => calc(c.id)).find(x => x?.real)?.real;
  async function salvarFicha2(nome: string, preco: number, rend: number) {
    const fi = fichaDe(nome);
    const dados = { preco_atual: preco || null, rendimento: rend || null };
    if (fi) { await atualizar({ id: fi.id, dados: dados as any }); return; }
    if (!preco && !rend) return;
    await criar({ equipamento_id: equipamento.id, nome, unidade: 'unidade', preco_compra: 0, quantidade_adquirida: 1,
      base_calculo: 'por_unidade', ativo: true, ...dados } as any);
  }

  return (
    <>
      <ConfirmModal />
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <p className="text-[11px] text-gray-500 max-w-2xl flex items-start gap-1.5">
            <Info className="w-3.5 h-3.5 text-blue-400 flex-shrink-0 mt-0.5" />
            <span>Só registre as <strong className="text-gray-300">compras</strong> (data, preço e peso). O custo por página é calculado sozinho com o contador da impressora.<HelpTooltip texto={AJUDA_GERAL} /></span>
          </p>
          {!aberto && (
            <button onClick={() => novo()} className="bg-blue-600 hover:bg-blue-500 text-white px-3 py-1.5 rounded-lg font-bold text-xs flex items-center gap-1.5">
              <Plus className="w-3.5 h-3.5" /> Registrar compra
            </button>
          )}
        </div>

        <Modal open={aberto} onClose={fechar} title={editId ? 'Editar compra' : 'Nova compra'} maxWidth="720px">
          <form onSubmit={salvar} className="space-y-2">
            <p className="text-[10px] font-bold text-blue-400 uppercase">{editId ? 'Editando compra' : 'Nova compra'}</p>
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[160px]">
                <label className={LABEL}>Item *</label>
                <input required list="nomes-consumiveis" value={f.nome} onChange={e => set('nome', e.target.value)} className={IN + ' w-full'} placeholder="Ex: Toner preto" />
                <datalist id="nomes-consumiveis">{nomes.map(n => <option key={n} value={n} />)}</datalist>
              </div>
              <div>
                <label className={LABEL}>Data da compra</label>
                <input type="date" value={f.data} onChange={e => set('data', e.target.value)} className={IN + ' text-center'} style={{ width: 140 }} />
              </div>
              <div>
                <label className={LABEL}>Preço pago</label>
                <MoneyInput value={f.preco} onChange={v => set('preco', v)} className={IN + ' text-center'} style={{ width: 100 }} placeholder="0,00" />
              </div>
              <div>
                <label className={LABEL + ' flex items-center gap-1'}>Peso / qtd.<HelpTooltip texto="Só para registro (ex: 0,4 kg). Não muda o cálculo: o custo por página usa o preço pago e as páginas do contador." /></label>
                <QtdInput value={f.qtd} onChange={v => set('qtd', v)} className={IN + ' text-center'} style={{ width: 70 }} />
              </div>
              <div style={{ width: 90 }}>
                <label className={LABEL}>Unidade</label>
                <DarkSelect size="sm" value={f.unidade} onChange={v => set('unidade', v)} allowEmpty={false} options={UNID} />
              </div>
              <div className="flex-1 min-w-[140px]">
                <label className={LABEL}>Observação</label>
                <input value={f.obs} onChange={e => set('obs', e.target.value)} className={IN + ' w-full'} />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={fechar} className={BTN_CANCELAR}>Cancelar</button>
              <button type="submit" disabled={isSaving || !f.nome.trim()} className={BTN_SALVAR}>{editId ? 'Salvar' : 'Registrar'}</button>
            </div>
          </form>
        </Modal>

        <div className="bg-[#111827] border border-gray-700 rounded-xl p-3 space-y-2">
          <p className="text-[10px] font-bold text-blue-400 uppercase flex items-center gap-1">
            Preço atual e rendimento da caixa
            <HelpTooltip texto="Para o sistema já usar preços reais mesmo sem compra registrada: informe o preço de hoje do item e o rendimento que vem na embalagem (páginas). Enquanto não houver 2 compras registradas, o custo por página é estimado = preço atual ÷ rendimento. Com 2 compras, passa a ser medido pelo contador (usando o preço atual, então reage a aumento de preço). O rendimento da caixa é a 5% de cobertura: se você imprime mais carregado, o real será maior que a estimativa — a medição corrige isso." />
          </p>
          <div className="space-y-1">
            {nomes.map(n => (
              <FichaLinha key={`${n}-${fichaDe(n)?.preco_atual ?? 0}-${fichaDe(n)?.rendimento ?? 0}`} nome={n}
                precoInicial={Number(fichaDe(n)?.preco_atual ?? 0)} rendInicial={Number(fichaDe(n)?.rendimento ?? 0)}
                real={realDe(n)} onSalvar={(pr, rd) => salvarFicha2(n, pr, rd)} />
            ))}
          </div>
          <div className="flex items-center gap-2">
            <input value={novoItem} onChange={e => setNovoItem(e.target.value)} placeholder="Outro item (ex: Tinta preta)" className={IN} style={{ width: 200 }} />
            <button type="button" disabled={!novoItem.trim()} onClick={async () => { await criar({ equipamento_id: equipamento.id, nome: novoItem.trim(), unidade: 'unidade', preco_compra: 0, quantidade_adquirida: 1, base_calculo: 'por_unidade', ativo: true } as any); setNovoItem(''); }}
              className="text-xs font-bold text-blue-400 disabled:opacity-40">+ Adicionar item</button>
          </div>
        </div>

        <div className="border border-gray-700 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-gray-400 text-[10px] font-bold uppercase border-b border-gray-700 bg-gray-800/40">
                  <th className="px-3 py-2 text-left">Item</th>
                  <th className="px-3 py-2 text-center">Data</th>
                  <th className="px-3 py-2 text-right">Preço</th>
                  <th className="px-3 py-2 text-center">Peso / qtd.</th>
                  <th className="px-3 py-2 text-left">Custo por página<HelpTooltip texto={AJUDA_GERAL} /></th>
                  <th className="px-3 py-2 text-center">Ações</th>
                </tr>
              </thead>
              <tbody>
                {itens.length === 0 && (
                  <tr><td colSpan={6} className="px-3 py-8 text-center text-gray-600">Nenhuma compra registrada. Clique em "Registrar compra" (ex: Toner preto).</td></tr>
                )}
                {itens.map(c => {
                  const cc = calc(c.id);
                  const semCompra = Number(c.preco_compra) <= 0 && !c.data_compra;
                  return (
                    <tr key={c.id} className={`border-b border-gray-800 ${semCompra ? 'opacity-60' : ''}`}>
                      <td className="px-3 py-2 font-medium text-white">{c.nome}</td>
                      <td className="px-3 py-2 text-center text-gray-300">{fmtData(c.data_compra)}</td>
                      <td className="px-3 py-2 text-right text-gray-300">{semCompra ? '—' : fmtBRL(Number(c.preco_compra))}</td>
                      <td className="px-3 py-2 text-center text-gray-400">{semCompra ? '—' : `${String(c.quantidade_adquirida).replace('.', ',')} ${c.unidade}`}</td>
                      <td className="px-3 py-2">
                        {semCompra ? <span className="text-[10px] text-gray-600">sem compra registrada — edite ou remova</span>
                          : cc?.historico ? <span className="text-[10px] text-gray-600">compra anterior (entra no cálculo do item)</span>
                          : cc?.real ? (
                            <div>
                              <span className={`font-black ${COR_STATUS[cc.real.status]}`}>{cc.real.valor != null ? fmtPag(cc.real.valor) : '—'}</span>
                              <p className="text-[10px] text-gray-500 max-w-[320px]">{cc.real.obs}</p>
                            </div>
                          ) : <span className="text-[10px] text-yellow-400">informe a data da compra</span>}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex gap-1.5 justify-center">
                          <button onClick={() => editar(c)} title="Editar" className="w-6 h-6 flex items-center justify-center rounded-md bg-blue-500/15 text-blue-400 hover:bg-blue-500/25 border border-blue-500/30"><Pencil className="w-3 h-3" /></button>
                          <button onClick={async () => { if (await confirmar(`Remover "${c.nome}"?`, 'Remover compra')) deletar(c.id); }} title="Excluir" className="w-6 h-6 flex items-center justify-center rounded-md bg-red-500/15 text-red-400 hover:bg-red-500/25 border border-red-500/30"><X className="w-3 h-3" /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}

function FichaLinha({ nome, precoInicial, rendInicial, real, onSalvar }: {
  nome: string; precoInicial: number; rendInicial: number;
  real?: import('../../../lib/custoRealConsumivel').CustoReal;
  onSalvar: (preco: number, rend: number) => void;
}) {
  const [preco, setPreco] = useState(precoInicial);
  const [rend, setRend] = useState(rendInicial);
  const sujo = preco !== precoInicial || rend !== rendInicial;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="w-40 text-gray-200 font-medium truncate" title={nome}>{nome}</span>
      <span className="text-[10px] text-gray-500">R$</span>
      <MoneyInput value={preco} onChange={setPreco} className={IN + ' text-center'} style={{ width: 90 }} placeholder="preço hoje" />
      <InteiroInput value={rend} onChange={setRend} className={IN + ' text-center'} style={{ width: 80 }} />
      <span className="text-[10px] text-gray-500">págs. na caixa</span>
      {sujo && <button type="button" onClick={() => onSalvar(preco, rend)} className="text-[10px] font-bold px-2 py-1 rounded-md bg-green-600 hover:bg-green-500 text-white">Salvar</button>}
      <span className={`text-xs font-black ${real ? COR_STATUS[real.status] : 'text-gray-600'}`}>{real?.valor != null ? `${fmtPag(real.valor)}/pág.` : '—'}</span>
      {real && <span className="text-[10px] text-gray-500 flex-1 min-w-[160px]">{real.obs}</span>}
    </div>
  );
}
