import { useState, useRef, useEffect, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import toast from 'react-hot-toast';
import { ArrowRight } from 'lucide-react';
import { useListaTeclado } from '../../hooks/useListaTeclado';

interface Props {
  value: string;
  onChange: (nome: string) => void;
}

interface ClienteSimples { id: string; nome: string; telefone?: string | null; }

export function ClienteSelector({ value, onChange }: Props) {
  const [busca, setBusca]       = useState(value);
  const [opcoes, setOpcoes]     = useState<ClienteSimples[]>([]);
  const [aberto, setAberto]     = useState(false);
  const [showNovo, setShowNovo] = useState(false);
  const [novoNome, setNovoNome] = useState('');
  const [novoTel, setNovoTel]   = useState('');
  const [salvando, setSalvando] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node))
        setAberto(false);
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  useEffect(() => { setBusca(value); }, [value]);

  // Sem texto = primeiros por nome (setinha com campo vazio abre a lista).
  async function buscarOpcoes(q: string) {
    let query = supabase.from('clientes').select('id, nome, telefone');
    if (q.trim()) query = query.ilike('nome', `%${q}%`);
    const { data } = await query.order('nome').limit(8);
    setOpcoes(data ?? []);
    setAberto(true);
  }

  async function pesquisar(q: string) {
    setBusca(q);
    onChange(q);
    if (q.length < 1) { setOpcoes([]); setAberto(false); return; }
    await buscarOpcoes(q);
  }

  function selecionar(c: ClienteSimples) {
    setBusca(c.nome);
    onChange(c.nome);
    setAberto(false);
    setOpcoes([]);
  }

  async function criarCliente() {
    if (!novoNome.trim()) return;
    setSalvando(true);
    try {
      const { data, error } = await supabase
        .from('clientes')
        .insert({ nome: novoNome.trim(), telefone: novoTel.trim() || null })
        .select('id, nome, telefone')
        .single();
      if (error) throw error;
      selecionar(data as ClienteSimples);
      setShowNovo(false);
      setNovoNome('');
      setNovoTel('');
      toast.success('Cliente cadastrado!');
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSalvando(false);
    }
  }

  const abrirLista = useCallback(() => {
    if (opcoes.length > 0) setAberto(true); else buscarOpcoes(busca);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opcoes.length, busca]);
  const { indice, setIndice, onKeyDown, listaRef } = useListaTeclado<ClienteSimples>({
    itens: opcoes, aberto, abrir: abrirLista, fechar: () => setAberto(false), onSelecionar: selecionar, chave: busca,
  });

  const IN = "w-full bg-[#111827] border border-gray-700 rounded-lg px-3 py-2.5 text-white text-base md:text-sm focus:outline-none focus:border-blue-500 transition-colors";

  return (
    <div ref={wrapRef} className="space-y-2">
      <label className="text-xs font-bold text-gray-400 uppercase block">Cliente *</label>

      <div className="relative flex gap-2">
        <div className="relative flex-1">
          <input
            value={busca}
            onChange={e => pesquisar(e.target.value)}
            onFocus={e => { e.target.select(); if (busca.length > 0 && opcoes.length > 0) setAberto(true); }}
            onKeyDown={onKeyDown}
            role="combobox"
            aria-expanded={aberto}
            className={IN}
            placeholder="Digite para buscar ou criar cliente..."
            autoComplete="off"
          />

          {/* Dropdown — floating-panel (index.css) dá fundo 100% opaco,
              nunca o glassmorphism translúcido dos cards comuns (deixa o
              conteúdo por baixo vazando através do menu). */}
          {aberto && opcoes.length > 0 && (
            <div
              ref={listaRef}
              style={{
                position: 'absolute', top: '100%', left: 0, right: 0, marginTop: '4px', zIndex: 9999,
                overflow: 'hidden', maxHeight: 320, overflowY: 'auto',
              }}
              className="floating-panel"
            >
              {opcoes.map((c, idx) => (
                <button
                  key={c.id}
                  type="button"
                  data-nav={idx}
                  onMouseDown={e => { e.preventDefault(); selecionar(c); }}
                  onMouseEnter={() => setIndice(idx)}
                  style={{
                    width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '12px 16px', cursor: 'pointer', textAlign: 'left',
                  }}
                  className={`${idx === indice ? 'bg-gray-700' : 'bg-transparent hover:bg-gray-700'} transition-colors duration-150 ${idx < opcoes.length - 1 ? 'border-b border-gray-700/50' : ''}`}
                >
                  <div>
                    <p className="text-white" style={{ fontSize: '14px', fontWeight: 600, margin: 0 }}>
                      {c.nome}
                    </p>
                    {c.telefone && (
                      <p className="text-gray-400" style={{ fontSize: '12px', margin: '2px 0 0 0' }}>
                        {c.telefone}
                      </p>
                    )}
                  </div>
                  <ArrowRight className="text-gray-500" style={{ width: 14, height: 14, flexShrink: 0 }} />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Botão novo cliente */}
        <button
          onClick={() => { setShowNovo(!showNovo); setNovoNome(busca); }}
          title="Cadastrar novo cliente"
          className="w-10 h-10 flex-shrink-0 bg-blue-600 hover:bg-blue-500 text-white rounded-lg flex items-center justify-center font-bold text-lg transition-all"
        >
          +
        </button>
      </div>

      {/* Mini formulário novo cliente */}
      {showNovo && (
        <div className="bg-[#111827] border border-blue-500/30 rounded-xl p-4 space-y-3">
          <p className="text-xs font-bold text-blue-300 uppercase">Cadastrar Novo Cliente</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] text-gray-500 uppercase block mb-1">Nome *</label>
              <input
                autoFocus
                value={novoNome}
                onChange={e => setNovoNome(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') criarCliente(); }}
                className={IN}
                placeholder="Nome do cliente"
              />
            </div>
            <div>
              <label className="text-[10px] text-gray-500 uppercase block mb-1">Telefone</label>
              <input
                value={novoTel}
                onChange={e => setNovoTel(e.target.value)}
                className={IN}
                placeholder="(00) 00000-0000"
              />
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
              disabled={salvando || !novoNome.trim()}
              className="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded-lg text-xs font-bold transition-all"
            >
              {salvando ? 'Salvando...' : 'Cadastrar'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
