// src/components/vendas/ClienteSelectorVenda.tsx
//
// Autocomplete de cliente para o módulo de Vendas.
// Busca por nome, telefone e CPF/CNPJ com debounce de 300ms.

import { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase';
import toast from 'react-hot-toast';
import { ArrowRight, UserPlus, Search, Loader2, Pencil } from 'lucide-react';
import { buscarCNPJ, formatarCNPJ, apenasNumeros } from '../../utils/cnpjCep';
import { Modal } from '../ui/Modal';
import { EmpresaSelector } from '../crm/EmpresaSelector';
import { useListaTeclado } from '../../hooks/useListaTeclado';

interface ClienteSimples {
  id: string;
  nome: string;
  telefone?: string | null;
  email?: string | null;
  cpf_cnpj?: string | null;
  empresa_id?: string | null;
  /** Linha extra no resultado: "Funcionário de Network", "Contato (Thales) de Network"... */
  rotulo?: string;
  chave?: string;
  /** Nome da pessoa quando a opção é um contato do CRM */
  pessoa?: string;
  /** Para pessoa vinculada a uma empresa: nome da empresa (que vira o cliente) */
  empresaNome?: string;
}

interface Props {
  value: string;
  clienteId?: string | null;
  onChange: (nome: string, id?: string | null) => void;
  hideLabel?: boolean;
  /** Chamado ao escolher um contato do CRM: quem está pedindo */
  onSolicitante?: (nome: string) => void;
}

export function ClienteSelectorVenda({ value, clienteId, onChange, hideLabel, onSolicitante }: Props) {
  const queryClient = useQueryClient();
  const [busca, setBusca]         = useState(value);
  const [opcoes, setOpcoes]       = useState<ClienteSimples[]>([]);
  const [aberto, setAberto]       = useState(false);
  const [showNovo, setShowNovo]   = useState(false);
  const [novoForm, setNovoForm]   = useState({ nome: '', telefone: '', email: '', cpf_cnpj: '', razao_social: '', nome_fantasia: '', empresa_id: '' });
  const [salvando, setSalvando]   = useState(false);
  const [buscandoCnpj, setBuscandoCnpj] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [dropRect, setDropRect]   = useState<DOMRect | null>(null);
  const wrapRef  = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Editar cliente vinculado ────────────────────────────────────────────
  // Popup pra corrigir/completar dados do cliente já selecionado (ex: CPF/CNPJ
  // que não foi pedido no primeiro atendimento e só é preenchido depois, na
  // hora da venda ou do orçamento), sem precisar ir até o CRM pra isso.
  const [showEditar, setShowEditar]           = useState(false);
  const [carregandoEditar, setCarregandoEditar] = useState(false);
  const [salvandoEditar, setSalvandoEditar]   = useState(false);
  const [buscandoCnpjEditar, setBuscandoCnpjEditar] = useState(false);
  const [editarForm, setEditarForm] = useState({ nome: '', telefone: '', email: '', cpf_cnpj: '', razao_social: '', nome_fantasia: '', empresa_id: '' });

  useEffect(() => {
    setBusca(value);
  }, [value]);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node))
        setAberto(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  function atualizarRect() {
    if (inputRef.current) setDropRect(inputRef.current.getBoundingClientRect());
  }

  // Consulta os clientes que batem com o texto (vazio = os primeiros por nome,
  // usado quando a pessoa abre a lista só com a setinha).
  const buscarOpcoes = useCallback(async (q: string) => {
    setCarregando(true);
    atualizarRect();
    try {
      // Busca por nome, telefone ou CPF/CNPJ — cada palavra digitada
      // precisa aparecer em algum desses campos (em qualquer ordem),
      // não só quando o texto bate exatamente como está cadastrado.
      const palavras = q.trim().split(/\s+/).filter(Boolean);
      let query = supabase
        .from('clientes')
        .select('id, nome, telefone, email, cpf_cnpj, empresa_id');
      for (const palavra of palavras) {
        query = query.or(`nome.ilike.%${palavra}%,telefone.ilike.%${palavra}%,cpf_cnpj.ilike.%${palavra}%`);
      }
      const { data } = await query.order('nome').limit(8);
      const base: ClienteSimples[] = (data ?? []).map(c => ({ ...c, chave: c.id }));

      // Pessoas vinculadas a uma empresa que bateu com a busca (ex.: digitou "Network" → aparecem os funcionários dela)
      const idsEmpresasAchadas = base.map(c => c.id);
      let vinculados: ClienteSimples[] = [];
      if (idsEmpresasAchadas.length > 0) {
        const { data: v } = await supabase.from('clientes')
          .select('id, nome, telefone, email, cpf_cnpj, empresa_id')
          .in('empresa_id', idsEmpresasAchadas).order('nome').limit(8);
        vinculados = (v ?? []).map(c => ({ ...c, chave: c.id }));
      }

      // Contatos do CRM (pessoas cadastradas só como contato de uma empresa): escolher um deles usa a empresa
      let contatos: ClienteSimples[] = [];
      try {
        let qc = supabase.from('contatos').select('id, nome, cargo, telefone, email, cliente_id, clientes(nome)');
        for (const palavra of palavras) qc = qc.or(`nome.ilike.%${palavra}%,telefone.ilike.%${palavra}%,email.ilike.%${palavra}%`);
        const { data: ct } = await qc.order('nome').limit(5);
        contatos = (ct ?? []).filter((c: any) => c.cliente_id && c.clientes?.nome).map((c: any) => ({
          id: c.cliente_id, nome: c.clientes.nome, telefone: c.telefone, email: c.email,
          rotulo: `Contato: ${c.nome}${c.cargo ? ` (${c.cargo})` : ''} — empresa ${c.clientes.nome}`,
          chave: `contato:${c.id}`, pessoa: c.nome,
        }));
      } catch { /* sem contatos, segue só com clientes */ }

      // Nome da empresa dos clientes vinculados
      const idsEmp = Array.from(new Set([...base, ...vinculados].map(c => c.empresa_id).filter(Boolean))) as string[];
      let nomesEmp = new Map<string, string>();
      if (idsEmp.length > 0) {
        const { data: emp } = await supabase.from('clientes').select('id, nome').in('id', idsEmp);
        nomesEmp = new Map((emp ?? []).map(e => [e.id, e.nome]));
      }
      const comRotulo = (c: ClienteSimples): ClienteSimples =>
        c.empresa_id && nomesEmp.get(c.empresa_id) ? { ...c, empresaNome: nomesEmp.get(c.empresa_id), rotulo: `Pessoa da empresa ${nomesEmp.get(c.empresa_id)}` } : c;

      const vistos = new Set<string>();
      const final = [...base, ...vinculados, ...contatos].map(comRotulo).filter(c => {
        const k = c.chave ?? c.id;
        if (vistos.has(k)) return false;
        vistos.add(k);
        return true;
      });
      setOpcoes(final);
      setAberto(true);
    } finally {
      setCarregando(false);
    }
  }, []);

  const pesquisar = useCallback((q: string) => {
    setBusca(q);
    onChange(q, null); // limpa o id ao digitar

    if (timerRef.current) clearTimeout(timerRef.current);
    if (q.length < 1) { setOpcoes([]); setAberto(false); return; }

    timerRef.current = setTimeout(() => { buscarOpcoes(q); }, 300);
  }, [onChange, buscarOpcoes]);

  function selecionar(c: ClienteSimples) {
    // Pessoa vinculada a uma empresa: o cliente vira a empresa e a pessoa vira o solicitante
    if (onSolicitante && c.empresa_id && c.empresaNome) {
      setBusca(c.empresaNome);
      onChange(c.empresaNome, c.empresa_id);
      onSolicitante(c.nome);
      setAberto(false);
      setOpcoes([]);
      return;
    }
    setBusca(c.nome);
    onChange(c.nome, c.id);
    if (c.pessoa) onSolicitante?.(c.pessoa);
    setAberto(false);
    setOpcoes([]);
  }

  async function handleBuscarCnpj() {
    if (apenasNumeros(novoForm.cpf_cnpj).length !== 14) {
      toast.error('Digite um CNPJ com 14 números para buscar.');
      return;
    }
    setBuscandoCnpj(true);
    try {
      const r = await buscarCNPJ(novoForm.cpf_cnpj);
      setNovoForm(f => ({
        ...f,
        cpf_cnpj: r.cnpj,
        nome: f.nome.trim() ? f.nome : (r.nomeFantasia || r.razaoSocial),
        razao_social: r.razaoSocial,
        nome_fantasia: r.nomeFantasia,
        email: f.email.trim() ? f.email : r.email,
        telefone: f.telefone.trim() ? f.telefone : r.telefone,
      }));
      toast.success(`Empresa encontrada: ${r.razaoSocial || r.nomeFantasia}`);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao consultar o CNPJ.');
    } finally {
      setBuscandoCnpj(false);
    }
  }

  async function criarCliente() {
    if (!novoForm.nome.trim()) return;
    setSalvando(true);
    try {
      const { data, error } = await supabase
        .from('clientes')
        .insert({
          nome:          novoForm.nome.trim(),
          telefone:      novoForm.telefone.trim() || null,
          email:         novoForm.email.trim() || null,
          cpf_cnpj:      novoForm.cpf_cnpj.trim() || null,
          razao_social:  novoForm.razao_social.trim() || null,
          nome_fantasia: novoForm.nome_fantasia.trim() || null,
          empresa_id:    novoForm.empresa_id || null,
        })
        .select('id, nome, telefone, email, cpf_cnpj')
        .single();
      if (error) throw error;
      selecionar(data as ClienteSimples);
      setShowNovo(false);
      setNovoForm({ nome: '', telefone: '', email: '', cpf_cnpj: '', razao_social: '', nome_fantasia: '', empresa_id: '' });
      // insert feito direto no Supabase, por fora do useClientes() — invalida
      // o cache pra esse cliente aparecer na hora em qualquer lista/tela.
      queryClient.invalidateQueries();
      toast.success('Cliente cadastrado!');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSalvando(false);
    }
  }

  // Abre o popup de edição buscando os dados atuais do cliente já vinculado
  async function abrirEditarCliente() {
    if (!clienteId) return;
    setShowEditar(true);
    setCarregandoEditar(true);
    try {
      const { data, error } = await supabase
        .from('clientes')
        .select('nome, telefone, email, cpf_cnpj, razao_social, nome_fantasia, empresa_id')
        .eq('id', clienteId)
        .single();
      if (error) throw error;
      setEditarForm({
        nome: data?.nome ?? '',
        telefone: data?.telefone ?? '',
        email: data?.email ?? '',
        cpf_cnpj: data?.cpf_cnpj ?? '',
        razao_social: data?.razao_social ?? '',
        nome_fantasia: data?.nome_fantasia ?? '',
        empresa_id: data?.empresa_id ?? '',
      });
    } catch (e: any) {
      toast.error(e.message);
      setShowEditar(false);
    } finally {
      setCarregandoEditar(false);
    }
  }

  async function handleBuscarCnpjEditar() {
    if (apenasNumeros(editarForm.cpf_cnpj).length !== 14) {
      toast.error('Digite um CNPJ com 14 números para buscar.');
      return;
    }
    setBuscandoCnpjEditar(true);
    try {
      const r = await buscarCNPJ(editarForm.cpf_cnpj);
      setEditarForm(f => ({
        ...f,
        cpf_cnpj: r.cnpj,
        nome: f.nome.trim() ? f.nome : (r.nomeFantasia || r.razaoSocial),
        razao_social: r.razaoSocial,
        nome_fantasia: r.nomeFantasia,
        email: f.email.trim() ? f.email : r.email,
        telefone: f.telefone.trim() ? f.telefone : r.telefone,
      }));
      toast.success(`Empresa encontrada: ${r.razaoSocial || r.nomeFantasia}`);
    } catch (err: any) {
      toast.error(err?.message || 'Erro ao consultar o CNPJ.');
    } finally {
      setBuscandoCnpjEditar(false);
    }
  }

  async function salvarEdicaoCliente() {
    if (!clienteId || !editarForm.nome.trim()) return;
    setSalvandoEditar(true);
    try {
      const { error } = await supabase
        .from('clientes')
        .update({
          nome:          editarForm.nome.trim(),
          telefone:      editarForm.telefone.trim() || null,
          email:         editarForm.email.trim() || null,
          cpf_cnpj:      editarForm.cpf_cnpj.trim() || null,
          razao_social:  editarForm.razao_social.trim() || null,
          nome_fantasia: editarForm.nome_fantasia.trim() || null,
          empresa_id:    editarForm.empresa_id || null,
        })
        .eq('id', clienteId);
      if (error) throw error;
      // reflete o nome atualizado no campo (caso tenha mudado) sem perder o vínculo
      onChange(editarForm.nome.trim(), clienteId);
      // o cliente foi atualizado direto no Supabase, por fora do fluxo normal
      // de cadastro — invalida o cache do React Query pra qualquer lista/tela
      // que já tenha o cliente carregado (telefone, nome, etc) se atualizar sozinha.
      queryClient.invalidateQueries();
      setShowEditar(false);
      toast.success('Dados do cliente atualizados!');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSalvandoEditar(false);
    }
  }

  const IN = "w-full bg-[#111827] border border-gray-700 rounded-lg px-3 py-2.5 text-white text-base md:text-sm focus:outline-none focus:border-blue-500 transition-colors";

  // Portal: renderiza direto no document.body, com position:fixed baseado na
  // posição real do input na tela. Assim o dropdown nunca fica "atrás" de
  // outros campos do formulário, não importa onde este componente é usado.
  // floating-panel (index.css) dá fundo 100% opaco — NUNCA bg-[#1a2332]
  // aqui (glassmorphism translúcido dos cards, deixa o conteúdo por baixo
  // vazando através do dropdown).
  const abrirLista = useCallback(() => {
    atualizarRect();
    if (opcoes.length > 0) setAberto(true);
    else buscarOpcoes(busca);
  }, [opcoes.length, busca, buscarOpcoes]);
  const { indice, setIndice, onKeyDown: onKeyDownLista, listaRef } = useListaTeclado<ClienteSimples>({
    itens: opcoes, aberto, abrir: abrirLista, fechar: () => setAberto(false), onSelecionar: selecionar, chave: busca,
  });

  // Texto digitado que ainda não é um cliente vinculado: oferece cadastrar com o nome já preenchido.
  const textoNovo = busca.trim();
  const podeCadastrar = textoNovo.length > 0 && !clienteId
    && !opcoes.some(c => c.nome.trim().toLowerCase() === textoNovo.toLowerCase());
  function abrirCadastroRapido() {
    setAberto(false);
    setShowNovo(true);
    setNovoForm(f => ({ ...f, nome: textoNovo }));
  }

  const dropdownLista = aberto && (opcoes.length > 0 || podeCadastrar) && dropRect && !carregando ? createPortal(
    <div
      ref={listaRef}
      style={{
        position: 'fixed', top: dropRect.bottom + 4, left: dropRect.left, width: dropRect.width, zIndex: 99999,
        overflow: 'hidden', maxHeight: 320, overflowY: 'auto',
      }}
      className="floating-panel"
    >
      {opcoes.map((c, idx) => (
        <button
          key={c.chave ?? c.id}
          type="button"
          data-nav={idx}
          onMouseDown={e => { e.preventDefault(); selecionar(c); }}
          onMouseEnter={() => setIndice(idx)}
          style={{
            width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '10px 16px', cursor: 'pointer', textAlign: 'left',
          }}
          className={`transition-colors ${idx === indice ? 'bg-blue-900/30' : 'bg-transparent hover:bg-blue-900/20'} ${idx < opcoes.length - 1 ? 'border-b border-gray-700/50' : ''}`}
        >
          <div>
            <p className="text-white" style={{ fontSize: 14, fontWeight: 600, margin: 0 }}>
              {c.nome}
            </p>
            <p className="text-gray-400" style={{ fontSize: 11, margin: '2px 0 0' }}>
              {[c.telefone, c.email, c.cpf_cnpj].filter(Boolean).join(' · ') || 'Sem contato'}
            </p>
            {c.rotulo && (
              <p className="text-blue-400" style={{ fontSize: 11, margin: '2px 0 0' }}>{c.rotulo}</p>
            )}
          </div>
          <ArrowRight className="text-gray-500" style={{ width: 14, height: 14, flexShrink: 0 }} />
        </button>
      ))}
      {podeCadastrar && (
        <button
          type="button"
          onMouseDown={e => { e.preventDefault(); abrirCadastroRapido(); }}
          style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '10px 16px', cursor: 'pointer', textAlign: 'left' }}
          className={`bg-blue-600/15 hover:bg-blue-600/25 text-blue-300 ${opcoes.length > 0 ? 'border-t border-gray-700/60' : ''}`}
        >
          <UserPlus style={{ width: 14, height: 14, flexShrink: 0 }} />
          <span style={{ fontSize: 13, fontWeight: 700 }}>Cadastrar «{textoNovo}»</span>
        </button>
      )}
    </div>,
    document.body
  ) : null;

  const dropdownCarregando = aberto && carregando && dropRect ? createPortal(
    <div
      style={{
        position: 'fixed', top: dropRect.bottom + 4, left: dropRect.left, width: dropRect.width, zIndex: 99999,
        padding: '12px 16px', fontSize: 12,
      }}
      className="floating-panel text-gray-400"
    >
      Buscando...
    </div>,
    document.body
  ) : null;

  return (
    <div ref={wrapRef} className="space-y-1.5">
      {!hideLabel && <label className="text-xs font-bold text-gray-400 uppercase block">Cliente *</label>}

      <div className="flex gap-2">
        <div className="relative flex-1">
          <input
            ref={inputRef}
            value={busca}
            onChange={e => pesquisar(e.target.value)}
            onFocus={e => { e.target.select(); if (busca.length > 0 && opcoes.length > 0) { atualizarRect(); setAberto(true); } }}
            onKeyDown={onKeyDownLista}
            role="combobox"
            aria-expanded={aberto}
            className="w-full bg-[#111827] border border-gray-700 rounded-lg px-3 py-2.5 text-white text-sm focus:outline-none focus:border-blue-500 transition-colors"
            placeholder="Buscar por nome, telefone ou CPF/CNPJ..."
            autoComplete="off"
          />

          {/* Badge de cliente selecionado */}
          {clienteId && (
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-bold bg-green-500/20 text-green-400 border border-green-500/30 px-1.5 py-0.5 rounded-full pointer-events-none">
              ✓ vinculado
            </span>
          )}

          {/* Dropdown e "Buscando..." agora renderizam via portal, logo abaixo do componente */}
        </div>

        {dropdownLista}
        {dropdownCarregando}

        {/* Editar cliente vinculado */}
        {clienteId && (
          <button
            onClick={abrirEditarCliente}
            title="Editar dados do cliente"
            className="w-10 h-10 flex-shrink-0 bg-gray-700 hover:bg-gray-600 text-gray-200 rounded-lg flex items-center justify-center transition-all"
          >
            <Pencil className="w-4 h-4" />
          </button>
        )}

        <button
          onClick={() => { setShowNovo(!showNovo); setNovoForm(f => ({ ...f, nome: busca })); }}
          title="Cadastrar novo cliente"
          className="w-10 h-10 flex-shrink-0 bg-blue-600 hover:bg-blue-500 text-white rounded-lg flex items-center justify-center transition-all"
        >
          <UserPlus className="w-4 h-4" />
        </button>
      </div>

      {podeCadastrar && !aberto && !showNovo && (
        <p className="text-[11px] text-amber-400">
          Esse nome não está cadastrado. Escolha um cliente da lista ou{' '}
          <button type="button" onClick={abrirCadastroRapido} className="underline font-bold hover:text-amber-300">cadastrar «{textoNovo}»</button>.
        </p>
      )}

      {showNovo && (
        <div className="bg-[#111827] border border-blue-500/30 rounded-xl p-4 space-y-3">
          <p className="text-xs font-bold text-blue-300 uppercase">Cadastrar Novo Cliente</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] text-gray-500 uppercase block mb-1">Nome *</label>
              <input
                autoFocus
                value={novoForm.nome}
                onChange={e => setNovoForm(f => ({ ...f, nome: e.target.value }))}
                onKeyDown={e => { if (e.key === 'Enter') criarCliente(); }}
                className={IN}
                placeholder="Nome do cliente"
              />
            </div>
            <div>
              <label className="text-[10px] text-gray-500 uppercase block mb-1">Telefone</label>
              <input
                value={novoForm.telefone}
                onChange={e => setNovoForm(f => ({ ...f, telefone: e.target.value }))}
                className={IN}
                placeholder="(00) 00000-0000"
              />
            </div>
            <div>
              <label className="text-[10px] text-gray-500 uppercase block mb-1">E-mail</label>
              <input
                type="email"
                value={novoForm.email}
                onChange={e => setNovoForm(f => ({ ...f, email: e.target.value }))}
                className={IN}
                placeholder="email@exemplo.com"
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label className="text-[10px] text-gray-500 uppercase block mb-1">CPF / CNPJ</label>
              <div className="flex gap-2">
                <input
                  value={novoForm.cpf_cnpj}
                  onChange={e => setNovoForm(f => ({ ...f, cpf_cnpj: apenasNumeros(e.target.value).length > 11 ? formatarCNPJ(e.target.value) : e.target.value }))}
                  className={IN}
                  placeholder="000.000.000-00"
                />
                <button
                  type="button"
                  onClick={handleBuscarCnpj}
                  disabled={buscandoCnpj}
                  title="Buscar dados pelo CNPJ"
                  className="bg-gray-700 hover:bg-gray-600 disabled:opacity-50 text-gray-200 px-3 rounded-lg transition-all flex items-center justify-center flex-shrink-0"
                >
                  {buscandoCnpj ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <div className="col-span-2">
              <label className="text-[10px] text-gray-500 uppercase block mb-1">Vincular à empresa <span className="normal-case text-gray-600">(opcional — se for funcionário/contato de uma empresa)</span></label>
              <EmpresaSelector value={novoForm.empresa_id} onChange={id => setNovoForm(f => ({ ...f, empresa_id: id }))} />
            </div>
          </div>
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => setShowNovo(false)}
              className="px-3 py-1.5 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg text-xs font-medium transition-all"
            >
              Cancelar
            </button>
            <button
              onClick={criarCliente}
              disabled={salvando || !novoForm.nome.trim()}
              className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg text-xs font-bold transition-all"
            >
              {salvando ? 'Salvando...' : 'Cadastrar'}
            </button>
          </div>
        </div>
      )}

      {/* Popup de edição do cliente vinculado — via portal, pra não ficar preso
          dentro de algum ancestral com CSS transform (o que quebraria o
          position:fixed do modal e o deixaria "encaixotado" na tela). */}
      {createPortal(
        <Modal
          open={showEditar}
          onClose={() => setShowEditar(false)}
          title={<span className="flex items-center gap-1.5"><Pencil className="w-4 h-4 text-blue-400" /> Editar Cliente</span>}
          maxWidth="560px"
          actions={<>
            <button onClick={() => setShowEditar(false)}
              className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-gray-300 rounded-lg text-sm font-medium transition-all">
              Cancelar
            </button>
            <button onClick={salvarEdicaoCliente} disabled={salvandoEditar || carregandoEditar || !editarForm.nome.trim()}
              className="px-5 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg text-sm font-bold transition-all">
              {salvandoEditar ? 'Salvando...' : 'Salvar'}
            </button>
          </>}
        >
          {carregandoEditar ? (
            <div className="text-gray-500 animate-pulse py-6 text-center text-sm">Carregando dados do cliente...</div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase block mb-1">Nome *</label>
                  <input
                    value={editarForm.nome}
                    onChange={e => setEditarForm(f => ({ ...f, nome: e.target.value }))}
                    className={IN}
                    placeholder="Nome do cliente"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase block mb-1">Vinculado à empresa <span className="text-gray-600 normal-case font-normal">(opcional)</span></label>
                  <EmpresaSelector value={editarForm.empresa_id} excluirId={clienteId}
                    onChange={id => setEditarForm(f => ({ ...f, empresa_id: id }))} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase block mb-1">Telefone</label>
                  <input
                    value={editarForm.telefone}
                    onChange={e => setEditarForm(f => ({ ...f, telefone: e.target.value }))}
                    className={IN}
                    placeholder="(00) 00000-0000"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-gray-400 uppercase block mb-1">E-mail</label>
                  <input
                    type="email"
                    value={editarForm.email}
                    onChange={e => setEditarForm(f => ({ ...f, email: e.target.value }))}
                    className={IN}
                    placeholder="email@exemplo.com"
                  />
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">CPF / CNPJ</label>
                <div className="flex gap-2">
                  <input
                    value={editarForm.cpf_cnpj}
                    onChange={e => setEditarForm(f => ({ ...f, cpf_cnpj: apenasNumeros(e.target.value).length > 11 ? formatarCNPJ(e.target.value) : e.target.value }))}
                    className={IN}
                    placeholder="000.000.000-00"
                  />
                  <button
                    type="button"
                    onClick={handleBuscarCnpjEditar}
                    disabled={buscandoCnpjEditar}
                    title="Buscar dados pelo CNPJ"
                    className="bg-gray-700 hover:bg-gray-600 disabled:opacity-50 text-gray-200 px-3 rounded-lg transition-all flex items-center justify-center flex-shrink-0"
                  >
                    {buscandoCnpjEditar ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              {(editarForm.razao_social || editarForm.nome_fantasia) && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">Razão Social</label>
                    <input
                      value={editarForm.razao_social}
                      onChange={e => setEditarForm(f => ({ ...f, razao_social: e.target.value }))}
                      className={IN}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-gray-400 uppercase block mb-1.5">Nome Fantasia</label>
                    <input
                      value={editarForm.nome_fantasia}
                      onChange={e => setEditarForm(f => ({ ...f, nome_fantasia: e.target.value }))}
                      className={IN}
                    />
                  </div>
                </div>
              )}
              <p className="text-[11px] text-gray-500">
                Isso atualiza o cadastro do cliente pra sempre (vale pra qualquer orçamento/venda futura dele), não só este documento.
              </p>
            </div>
          )}
        </Modal>,
        document.body
      )}
    </div>
  );
}
