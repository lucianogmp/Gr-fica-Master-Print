// src/pages/CRM/Empresas.tsx
//
// Aba "Empresas" do CRM. Empresa = cliente marcado como `eh_empresa`. A lista é por empresa e, ao abrir,
// uma janela sobreposta mostra tudo dela: dados, clientes (pessoas) vinculados, contatos e pedidos.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Building2, Plus, X, AlertCircle, Pencil, Phone, Mail, UserPlus, ExternalLink } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useClientes } from '../../hooks/useClientes';
import { useContatosTodos, useContatos } from '../../hooks/useContatos';
import { usePersistente } from '../../hooks/usePersistente';
import { useConfirm } from '../../components/ui/ConfirmModal';
import { Modal } from '../../components/ui/Modal';
import { TableSkeleton } from '../../components/ui/Skeleton';
import { BarraLista } from '../../components/ui/BarraLista';
import { aplicarOrdenacao, Ordenacao } from '../../components/ui/OrdenarMenu';
import { correspondeABuscaEmCampos } from '../../lib/buscaFlexivel';
import { formatarCNPJ, apenasNumeros } from '../../utils/cnpjCep';
import type { Cliente } from '../../types/cliente';

const IN = 'w-full bg-[#111827] border border-gray-700 rounded-lg px-2.5 py-1.5 text-white text-base md:text-sm placeholder-gray-600 focus:outline-none focus:border-blue-500 transition-colors';
const LABEL = 'text-[10px] font-bold text-gray-400 uppercase block mb-0.5';
const brl = (v?: number | null) => (v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtData = (d?: string | null) => (d ? new Date(d.slice(0, 10) + 'T00:00:00').toLocaleDateString('pt-BR') : '—');

export function Empresas() {
  const { data: clientes = [], isLoading, error } = useClientes();
  const { data: contatos = [] } = useContatosTodos();
  const [busca, setBusca] = usePersistente('busca', '');
  const [ordenacao, setOrdenacao] = useState<Ordenacao | null>(null);
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const [novaAberta, setNovaAberta] = useState(false);

  const empresas = useMemo(() => clientes.filter(c => c.eh_empresa), [clientes]);
  const membrosDe = useMemo(() => {
    const m = new Map<string, Cliente[]>();
    clientes.forEach(c => { if (c.empresa_id) m.set(c.empresa_id, [...(m.get(c.empresa_id) ?? []), c]); });
    return m;
  }, [clientes]);
  const contatosDe = useMemo(() => {
    const m = new Map<string, typeof contatos>();
    contatos.forEach(c => m.set(c.cliente_id, [...(m.get(c.cliente_id) ?? []), c]));
    return m;
  }, [contatos]);

  const filtradas = useMemo(() => {
    const l = empresas.filter(e => correspondeABuscaEmCampos([
      e.nome, e.nome_fantasia, e.razao_social, e.cpf_cnpj, e.telefone, e.email,
      ...(membrosDe.get(e.id) ?? []).map(p => p.nome),
      ...(contatosDe.get(e.id) ?? []).map(p => p.nome),
    ], busca));
    return aplicarOrdenacao(l, ordenacao, {
      nome: e => e.nome,
      pessoas: e => (membrosDe.get(e.id)?.length ?? 0) + (contatosDe.get(e.id)?.length ?? 0),
      cadastro: e => e.created_at,
    });
  }, [empresas, busca, ordenacao, membrosDe, contatosDe]);

  if (isLoading) return <div className="p-3 md:p-6"><TableSkeleton rows={6} cols={5} /></div>;
  if (error) return <div className="p-8 text-red-400 font-bold flex items-center gap-2"><AlertCircle className="w-5 h-5" /> Erro ao carregar empresas.</div>;

  return (
    <div className="p-3 md:p-6 space-y-3">
      <div className="flex justify-between items-center gap-2 flex-wrap">
        <div>
          <h1 className="text-xl md:text-2xl font-black text-white flex items-center gap-2"><Building2 className="w-6 h-6 text-blue-400" /> Empresas</h1>
          <p className="text-gray-500 text-sm">{empresas.length} empresa(s)</p>
        </div>
        <button onClick={() => setNovaAberta(true)}
          className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 rounded-xl font-bold text-sm flex items-center gap-2">
          <Plus className="w-4 h-4" /> Nova Empresa
        </button>
      </div>

      <div className="bg-[#1f2937] border border-gray-700 rounded-xl overflow-hidden">
        <div className="p-3 border-b border-gray-700">
          <BarraLista busca={busca} onBusca={setBusca} placeholder="Buscar empresa, CNPJ, telefone ou pessoa..."
            camposOrdem={[
              { key: 'nome', label: 'Empresa', labelAsc: 'A → Z', labelDesc: 'Z → A' },
              { key: 'pessoas', label: 'Pessoas', labelAsc: 'Menos primeiro', labelDesc: 'Mais primeiro' },
              { key: 'cadastro', label: 'Cadastro', labelAsc: 'Mais antiga primeiro', labelDesc: 'Mais recente primeiro' },
            ]}
            ordenacao={ordenacao} onOrdenar={setOrdenacao} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-gray-400 text-xs font-bold uppercase border-b border-gray-700">
                <th className="px-3 py-2 text-left">Empresa</th>
                <th className="px-3 py-2 text-left">CNPJ</th>
                <th className="px-3 py-2 text-left">Telefone / E-mail</th>
                <th className="px-3 py-2 text-left">Pessoas</th>
              </tr>
            </thead>
            <tbody>
              {filtradas.length === 0 && <tr><td colSpan={4} className="px-5 py-10 text-center text-gray-600">Nenhuma empresa encontrada.</td></tr>}
              {filtradas.map(e => {
                const pessoas = [...(membrosDe.get(e.id) ?? []).map(p => p.nome), ...(contatosDe.get(e.id) ?? []).map(p => p.nome)];
                const unicas = Array.from(new Set(pessoas));
                return (
                  <tr key={e.id} onClick={() => setAbertaId(e.id)} className="border-b border-gray-800 hover:bg-gray-800/40 cursor-pointer transition-colors">
                    <td className="px-3 py-2 font-bold text-white">{e.nome}</td>
                    <td className="px-3 py-2 text-gray-400 text-xs whitespace-nowrap">{e.cpf_cnpj || '—'}</td>
                    <td className="px-3 py-2 text-gray-400 text-xs">
                      {e.telefone && <div className="flex items-center gap-1"><Phone className="w-3 h-3" /> {e.telefone}</div>}
                      {e.email && <div className="flex items-center gap-1"><Mail className="w-3 h-3" /> {e.email}</div>}
                      {!e.telefone && !e.email && '—'}
                    </td>
                    <td className="px-3 py-2 text-gray-400 text-xs">
                      {unicas.length === 0 ? '—' : <>{unicas.slice(0, 3).join(', ')}{unicas.length > 3 && <span className="text-gray-500"> +{unicas.length - 3}</span>}</>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {novaAberta && <NovaEmpresaModal onClose={() => setNovaAberta(false)} onCriada={id => { setNovaAberta(false); setAbertaId(id); }} />}
      {abertaId && <EmpresaModal empresaId={abertaId} onClose={() => setAbertaId(null)} />}
    </div>
  );
}

// ───────────────────────── Nova empresa (só o essencial; o resto na janela da empresa)
function NovaEmpresaModal({ onClose, onCriada }: { onClose: () => void; onCriada: (id: string) => void }) {
  const qc = useQueryClient();
  const [nome, setNome] = useState('');
  const [cnpj, setCnpj] = useState('');
  const [salvando, setSalvando] = useState(false);
  async function salvar() {
    if (!nome.trim()) return toast.error('Informe o nome da empresa.');
    setSalvando(true);
    const { data, error } = await supabase.from('clientes').insert({ nome: nome.trim(), cpf_cnpj: cnpj || null, eh_empresa: true }).select('id').single();
    setSalvando(false);
    if (error || !data) return toast.error('Erro ao cadastrar empresa.');
    qc.invalidateQueries({ queryKey: ['clientes'] });
    onCriada(data.id);
  }
  return (
    <Modal open onClose={onClose} title="Nova empresa" maxWidth="460px"
      actions={<>
        <button onClick={onClose} className="bg-gray-700 hover:bg-gray-600 text-gray-300 px-4 py-2 rounded-xl font-bold text-sm">Cancelar</button>
        <button onClick={salvar} disabled={salvando} className="bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white px-4 py-2 rounded-xl font-bold text-sm">{salvando ? 'Salvando...' : 'Cadastrar'}</button>
      </>}>
      <div className="flex flex-wrap gap-2">
        <div className="flex-1 min-w-[180px]"><label className={LABEL}>Nome *</label><input autoFocus value={nome} onChange={e => setNome(e.target.value)} className={IN} /></div>
        <div className="w-40"><label className={LABEL}>CNPJ</label><input value={cnpj} onChange={e => setCnpj(apenasNumeros(e.target.value).length > 11 ? formatarCNPJ(e.target.value) : e.target.value)} className={IN} /></div>
      </div>
    </Modal>
  );
}

// ───────────────────────── Janela da empresa: tudo relacionado
function EmpresaModal({ empresaId, onClose }: { empresaId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { confirmar, ConfirmModal } = useConfirm();
  const { data: clientes = [] } = useClientes();
  const empresa = clientes.find(c => c.id === empresaId);
  const membros = useMemo(() => clientes.filter(c => c.empresa_id === empresaId), [clientes, empresaId]);
  const { data: contatos = [], criar, atualizar, deletar } = useContatos(empresaId) as any;

  const [form, setForm] = useState(() => ({
    nome: empresa?.nome ?? '', cpf_cnpj: empresa?.cpf_cnpj ?? '', telefone: empresa?.telefone ?? '', email: empresa?.email ?? '', observacoes: empresa?.observacoes ?? '',
  }));
  const [salvando, setSalvando] = useState(false);
  const [buscaPessoa, setBuscaPessoa] = useState('');
  const [idxCand, setIdxCand] = useState(0);
  const [focarCargoId, setFocarCargoId] = useState<string | null>(null);
  const [novoContato, setNovoContato] = useState<{ id?: string; nome: string; cargo: string; telefone: string; email: string } | null>(null);

  const ids = useMemo(() => [empresaId, ...membros.map(m => m.id)], [empresaId, membros]);
  const { data: vendas = [] } = useQuery({
    queryKey: ['empresa-vendas', ids.join(',')],
    queryFn: async () => {
      const { data, error } = await supabase.from('vendas')
        .select('id, numero, cliente_nome, status, total, data_venda, created_at')
        .in('cliente_id', ids).order('created_at', { ascending: false }).limit(50);
      if (error) throw error;
      return data ?? [];
    },
  });

  const candidatos = useMemo(() => {
    if (!buscaPessoa.trim()) return [];
    return clientes
      .filter(c => c.id !== empresaId && c.empresa_id !== empresaId && !c.eh_empresa)
      .filter(c => correspondeABuscaEmCampos([c.nome, c.telefone, c.email, c.cpf_cnpj], buscaPessoa))
      .slice(0, 6);
  }, [clientes, buscaPessoa, empresaId]);

  async function salvarDados() {
    if (!form.nome.trim()) return toast.error('Informe o nome da empresa.');
    setSalvando(true);
    const { error } = await supabase.from('clientes').update({
      nome: form.nome.trim(), cpf_cnpj: form.cpf_cnpj || null, telefone: form.telefone || null, email: form.email || null,
      observacoes: form.observacoes || null, updated_at: new Date().toISOString(),
    }).eq('id', empresaId);
    setSalvando(false);
    if (error) return toast.error('Erro ao salvar a empresa.');
    qc.invalidateQueries({ queryKey: ['clientes'] });
    toast.success('Empresa salva!');
    onClose();
  }

  async function vincular(pessoaId: string, empId: string | null) {
    const { error } = await supabase.from('clientes').update(empId ? { empresa_id: empId } : { empresa_id: null, cargo_empresa: null }).eq('id', pessoaId);
    if (error) return toast.error('Não foi possível alterar o vínculo.');
    await qc.invalidateQueries({ queryKey: ['clientes'] });
    setBuscaPessoa(''); setIdxCand(0);
    if (empId) setFocarCargoId(pessoaId);
  }

  async function salvarCargo(pessoaId: string, cargo: string, atual?: string | null) {
    if ((atual ?? '') === cargo.trim()) return;
    const { error } = await supabase.from('clientes').update({ cargo_empresa: cargo.trim() || null }).eq('id', pessoaId);
    if (error) return toast.error('Não foi possível salvar o cargo.');
    qc.invalidateQueries({ queryKey: ['clientes'] });
  }

  async function salvarContato() {
    if (!novoContato || !novoContato.nome.trim()) return toast.error('Informe o nome do contato.');
    const payload = { nome: novoContato.nome.trim(), cargo: novoContato.cargo, telefone: novoContato.telefone, email: novoContato.email };
    if (novoContato.id) await atualizar({ id: novoContato.id, payload });
    else await criar({ cliente_id: empresaId, ...payload });
    setNovoContato(null);
  }

  if (!empresa) return null;
  const SEC = 'text-xs font-black text-gray-300 uppercase flex items-center gap-1.5 mb-1.5';
  return (
    <>
      <ConfirmModal />
      <Modal open onClose={onClose} title={<span className="flex items-center gap-2"><Building2 className="w-4 h-4 text-blue-400" /> {empresa.nome}</span>} maxWidth="780px"
        actions={<>
          <button onClick={onClose} className="bg-gray-700 hover:bg-gray-600 text-gray-300 px-4 py-2 rounded-xl font-bold text-sm">Fechar</button>
          <button onClick={salvarDados} disabled={salvando} className="bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white px-4 py-2 rounded-xl font-bold text-sm">{salvando ? 'Salvando...' : 'Salvar empresa'}</button>
        </>}>
        <div className="space-y-4">
          {/* Dados */}
          <div className="flex flex-wrap gap-2">
            <div className="flex-1 min-w-[200px]"><label className={LABEL}>Empresa *</label><input value={form.nome} onChange={e => setForm(f => ({ ...f, nome: e.target.value }))} className={IN} /></div>
            <div className="w-40"><label className={LABEL}>CNPJ</label><input value={form.cpf_cnpj} onChange={e => setForm(f => ({ ...f, cpf_cnpj: apenasNumeros(e.target.value).length > 11 ? formatarCNPJ(e.target.value) : e.target.value }))} className={IN} /></div>
            <div className="w-36"><label className={LABEL}>Telefone</label><input value={form.telefone} onChange={e => setForm(f => ({ ...f, telefone: e.target.value }))} className={IN} /></div>
            <div className="flex-1 min-w-[180px]"><label className={LABEL}>E-mail</label><input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} className={IN} /></div>
          </div>

          {/* Clientes vinculados */}
          <div>
            <p className={SEC}><UserPlus className="w-3.5 h-3.5" /> Clientes da empresa ({membros.length})</p>
            <div className="space-y-1 mb-2">
              {membros.length === 0 && <span className="text-xs text-gray-600">Nenhum cliente vinculado.</span>}
              {membros.map(m => (
                <div key={m.id} className="flex items-center gap-2 bg-blue-500/10 border border-blue-500/30 rounded-lg pl-2.5 pr-1.5 py-1">
                  <span className="text-sm text-blue-200 font-medium truncate">{m.nome}</span>
                  {m.telefone && <span className="text-xs text-gray-500 hidden sm:inline">{m.telefone}</span>}
                  <input
                    ref={el => { if (el && focarCargoId === m.id) { el.focus(); setFocarCargoId(null); } }}
                    defaultValue={m.cargo_empresa ?? ''} placeholder="Cargo / o que faz na empresa"
                    onBlur={e => salvarCargo(m.id, e.target.value, m.cargo_empresa)}
                    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); (e.target as HTMLInputElement).blur(); } }}
                    className="ml-auto w-48 bg-[#111827] border border-gray-700 rounded-md px-2 py-0.5 text-white text-base md:text-xs placeholder-gray-600 focus:outline-none focus:border-blue-500" />
                  <button title="Remover da empresa" onClick={() => vincular(m.id, null)} className="p-0.5 text-gray-500 hover:text-red-400"><X className="w-3.5 h-3.5" /></button>
                </div>
              ))}
            </div>
            <div className="max-w-sm relative">
              <input value={buscaPessoa} onChange={e => { setBuscaPessoa(e.target.value); setIdxCand(0); }} placeholder="Buscar cliente para adicionar..." className={IN} role="combobox" aria-expanded={candidatos.length > 0}
                onKeyDown={e => {
                  if (!candidatos.length) return;
                  if (e.key === 'ArrowDown') { e.preventDefault(); setIdxCand(i => Math.min(i + 1, candidatos.length - 1)); }
                  else if (e.key === 'ArrowUp') { e.preventDefault(); setIdxCand(i => Math.max(i - 1, 0)); }
                  else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); vincular(candidatos[idxCand].id, empresaId); }
                  else if (e.key === 'Escape') { e.stopPropagation(); setBuscaPessoa(''); }
                }} />
              {candidatos.length > 0 && (
                <div className="mt-1 bg-[#0b1220] border border-gray-700 rounded-lg overflow-hidden">
                  {candidatos.map((c, i) => (
                    <button key={c.id} onMouseEnter={() => setIdxCand(i)} onClick={() => vincular(c.id, empresaId)} className={'w-full text-left px-3 py-1.5 text-sm text-white flex justify-between gap-2 ' + (i === idxCand ? 'bg-blue-600/40' : 'hover:bg-gray-800')}>
                      <span className="truncate">{c.nome}</span>
                      <span className="text-xs text-gray-500 shrink-0">{c.empresa_id ? 'outra empresa' : c.telefone ?? ''}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Contatos */}
          <div>
            <div className="flex items-center justify-between">
              <p className={SEC}>Contatos ({contatos.length})</p>
              {!novoContato && <button onClick={() => setNovoContato({ nome: '', cargo: '', telefone: '', email: '' })} className="text-xs text-blue-400 hover:text-blue-300 font-bold flex items-center gap-1 mb-1.5"><Plus className="w-3 h-3" /> Adicionar</button>}
            </div>
            {novoContato && (
              <div className="flex flex-wrap gap-2 items-end bg-[#111827]/60 border border-gray-700 rounded-lg p-2 mb-2">
                <div className="flex-1 min-w-[140px]"><label className={LABEL}>Nome *</label><input autoFocus value={novoContato.nome} onChange={e => setNovoContato({ ...novoContato, nome: e.target.value })} className={IN} /></div>
                <div className="w-28"><label className={LABEL}>Cargo</label><input value={novoContato.cargo} onChange={e => setNovoContato({ ...novoContato, cargo: e.target.value })} className={IN} /></div>
                <div className="w-32"><label className={LABEL}>Telefone</label><input value={novoContato.telefone} onChange={e => setNovoContato({ ...novoContato, telefone: e.target.value })} className={IN} /></div>
                <div className="flex-1 min-w-[140px]"><label className={LABEL}>E-mail</label><input value={novoContato.email} onChange={e => setNovoContato({ ...novoContato, email: e.target.value })} className={IN} /></div>
                <button onClick={salvarContato} className="bg-green-600 hover:bg-green-500 text-white px-3 py-1.5 rounded-lg font-bold text-sm">Salvar</button>
                <button onClick={() => setNovoContato(null)} className="bg-gray-700 hover:bg-gray-600 text-gray-300 px-3 py-1.5 rounded-lg font-bold text-sm">Cancelar</button>
              </div>
            )}
            {contatos.length === 0 && !novoContato && <p className="text-xs text-gray-600">Nenhum contato.</p>}
            <div className="space-y-1">
              {contatos.map((c: any) => (
                <div key={c.id} className="flex items-center gap-2 text-sm bg-[#111827]/40 rounded-lg px-2.5 py-1">
                  <span className="font-medium text-white">{c.nome}</span>
                  {c.cargo && <span className="text-xs text-gray-500">{c.cargo}</span>}
                  <span className="text-xs text-gray-400 ml-auto flex gap-3 flex-wrap justify-end">
                    {(c.telefone || c.whatsapp) && <span className="flex items-center gap-1"><Phone className="w-3 h-3" />{c.telefone || c.whatsapp}</span>}
                    {c.email && <span className="flex items-center gap-1"><Mail className="w-3 h-3" />{c.email}</span>}
                  </span>
                  <button title="Editar" onClick={() => setNovoContato({ id: c.id, nome: c.nome, cargo: c.cargo ?? '', telefone: c.telefone || c.whatsapp || '', email: c.email ?? '' })} className="text-blue-400 hover:text-blue-300"><Pencil className="w-3.5 h-3.5" /></button>
                  <button title="Remover" onClick={async () => { if (await confirmar(`Remover o contato "${c.nome}"?`, 'Remover Contato')) deletar(c.id); }} className="text-red-400 hover:text-red-300"><X className="w-3.5 h-3.5" /></button>
                </div>
              ))}
            </div>
          </div>

          {/* Pedidos */}
          <div>
            <p className={SEC}>Pedidos ({vendas.length}){vendas.length > 0 && <span className="text-gray-500 font-normal normal-case"> · total {brl(vendas.filter((v: any) => v.status !== 'cancelado').reduce((s: number, v: any) => s + (v.total ?? 0), 0))}</span>}</p>
            {vendas.length === 0 ? <p className="text-xs text-gray-600">Nenhum pedido da empresa ou de seus clientes.</p> : (
              <div className="max-h-48 overflow-y-auto space-y-0.5">
                {vendas.map((v: any) => (
                  <button key={v.id} onClick={() => navigate(`/vendas/nova/${v.id}`, { state: { from: '/crm/contatos' } })}
                    className="w-full flex items-center gap-3 text-xs bg-[#111827]/40 hover:bg-gray-800 rounded-lg px-2.5 py-1 text-left">
                    <span className="font-bold text-white">#{v.numero}</span>
                    <span className="text-gray-400 truncate flex-1">{v.cliente_nome}</span>
                    <span className="text-gray-500">{fmtData(v.data_venda ?? v.created_at)}</span>
                    <span className="text-gray-400 capitalize">{v.status}</span>
                    <span className="text-green-400 font-bold">{brl(v.total)}</span>
                    <ExternalLink className="w-3 h-3 text-gray-600" />
                  </button>
                ))}
              </div>
            )}
          </div>

          <div><label className={LABEL}>Observações</label>
            <textarea value={form.observacoes} rows={1} onChange={e => { setForm(f => ({ ...f, observacoes: e.target.value })); e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; }} className={IN + ' resize-none overflow-hidden'} />
          </div>
        </div>
      </Modal>
    </>
  );
}
