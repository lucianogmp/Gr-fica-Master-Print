// src/pages/Producao.tsx
import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProducao } from '../hooks/useProducao';
import { OrdemProducao, ETAPAS, PRIORIDADES, Etapa } from '../types/producao';
import { ModalOrdem } from '../components/producao/ModalOrdem';
import { KpiCard } from '../components/ui/KpiCard';
import {
  Factory, ClipboardList, AlertCircle, AlarmClock, CheckCircle2,
  Calendar, ShoppingCart, User, X, ArrowRight, ExternalLink,
} from 'lucide-react';

const fmtData = (d?: string | null) =>
  d ? new Date(d + 'T00:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : null;

function diasParaEntrega(data?: string | null): { texto: string; cor: string } | null {
  if (!data) return null;
  const diff = Math.ceil((new Date(data + 'T00:00:00').getTime() - Date.now()) / 86400000);
  if (diff < 0)   return { texto: `${Math.abs(diff)}d atrasado`, cor: 'text-red-400' };
  if (diff === 0) return { texto: 'Hoje!',                       cor: 'text-red-400' };
  if (diff <= 2)  return { texto: `${diff}d`,                    cor: 'text-yellow-400' };
  return               { texto: `${diff}d`,                    cor: 'text-gray-500' };
}

function infoEntregue(entregueEm?: string | null): { texto: string; cor: string } | null {
  if (!entregueEm) return null;
  const dias = Math.floor((Date.now() - new Date(entregueEm).getTime()) / 86400000);
  const restam = 30 - dias;
  if (restam <= 5) return { texto: `some em ${Math.max(restam, 0)}d`, cor: 'text-red-400' };
  if (restam <= 10) return { texto: `some em ${restam}d`, cor: 'text-yellow-400' };
  return { texto: `há ${dias}d`, cor: 'text-gray-500' };
}

export function Producao() {
  const { data: ordens = [], isLoading, criar, moverEtapa, atualizar, deletar } = useProducao();

  const navigate = useNavigate();
  const [modalOpen, setModalOpen]       = useState(false);
  const [editando, setEditando]         = useState<OrdemProducao | null>(null);
  const [etapaInicial, setEtapaInicial] = useState<string>('fila');
  const [dragId, setDragId]             = useState<string | null>(null);
  const [dragOver, setDragOver]         = useState<string | null>(null);

  // KPIs
  const total     = ordens.length;
  const urgentes  = ordens.filter(o => o.prioridade === 'urgente').length;
  const atrasados = ordens.filter(o => {
    if (!o.data_entrega || o.etapa === 'entregue') return false;
    return new Date(o.data_entrega + 'T00:00:00') < new Date(new Date().setHours(0,0,0,0));
  }).length;
  const prontos   = ordens.filter(o => o.etapa === 'pronto').length;


  const porEtapa = useMemo(() => {
    const map: Record<string, OrdemProducao[]> = {};
    ETAPAS.forEach(e => { map[e.key] = []; });
    ordens.forEach(o => {
      const key = o.etapa ?? 'fila';
      if (!map[key]) map[key] = [];
      map[key].push(o);
    });
    const prioOrdem: Record<string, number> = { urgente: 0, alta: 1, normal: 2, baixa: 3 };
    Object.keys(map).forEach(k => {
      map[k].sort((a, b) => (prioOrdem[a.prioridade] ?? 2) - (prioOrdem[b.prioridade] ?? 2));
    });
    return map;
  }, [ordens]);

  function abrirNova(etapa: string) {
    setEditando(null);
    setEtapaInicial(etapa);
    setModalOpen(true);
  }

  function abrirEditar(o: OrdemProducao) {
    setEditando(o);
    setModalOpen(true);
  }

  function handleDragStart(id: string) { setDragId(id); }
  function handleDragOver(e: React.DragEvent, etapa: string) {
    e.preventDefault();
    setDragOver(etapa);
  }
  function handleDrop(etapa: string) {
    if (dragId && etapa !== ordens.find(o => o.id === dragId)?.etapa) {
      moverEtapa({ id: dragId, etapa: etapa as Etapa });
    }
    setDragId(null);
    setDragOver(null);
  }

  if (isLoading) return <div className="p-8 text-blue-500 animate-pulse font-bold">Carregando Produção...</div>;

  return (
    <div className="h-full flex flex-col overflow-hidden p-4 md:p-5 gap-3.5">
      {/* Header — fixo, não rola */}
      <div className="flex justify-between items-center flex-wrap gap-2 flex-shrink-0">
        <div>
          <h1 className="text-xl font-black text-white flex items-center gap-2">
            <Factory className="w-5 h-5 text-blue-400" /> Produção
          </h1>
          <p className="text-gray-500 text-xs">
            Kanban — arraste para mover · pedidos entregues somem após 30 dias
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap max-md:w-full">
          {/* KPIs — encaixados na mesma linha do título, compactos */}
          <KpiCard compact label="Total em aberto" value={total}     icon={ClipboardList} color="text-blue-400" />
          <KpiCard compact label="Urgentes"        value={urgentes}  icon={AlertCircle}   color="text-red-400" />
          <KpiCard compact label="Atrasados"       value={atrasados} icon={AlarmClock}    color="text-yellow-400" />
          <KpiCard compact label="Prontos"         value={prontos}   icon={CheckCircle2}  color="text-green-400" />
          <button
            onClick={() => abrirNova('fila')}
            className="bg-blue-600 hover:bg-blue-500 text-white px-4 py-2 max-md:min-h-10 rounded-xl font-bold text-xs transition-all shadow-md shadow-blue-900/30"
          >
            + Nova Ordem
          </button>
        </div>
      </div>

      {/* Kanban — a aba inteira é fixa (sem rolagem de página); só cabe
          rolar pro lado pra ver as colunas. Cada coluna rola por conta
          própria (igual Trello), e o próprio quadro fica com a altura
          disponível inteira, sem sobrar espaço embaixo. */}
      <div className="flex-1 min-h-0 overflow-x-auto pb-2">
        <div className="flex gap-2 md:gap-3 min-w-max h-full">
          {ETAPAS.map(etapa => {
            const cards  = porEtapa[etapa.key] ?? [];
            const isOver = dragOver === etapa.key;

            return (
              <div
                key={etapa.key}
                onDragOver={e => handleDragOver(e, etapa.key)}
                onDrop={() => handleDrop(etapa.key)}
                onDragLeave={() => setDragOver(null)}
                className={`w-[80vw] max-w-72 md:max-w-none md:w-64 flex-shrink-0 flex flex-col h-full rounded-xl border transition-all ${
                  isOver ? 'border-blue-500 bg-blue-900/10' : 'border-gray-700 bg-[#1a2332]'
                }`}
              >
                {/* Cabeçalho da coluna — fixo, não rola junto com os cards */}
                <div className="px-3.5 py-2 border-b border-gray-700 flex items-center justify-between flex-shrink-0">
                  <div className="flex items-center gap-2">
                    <div className="w-2 h-2 rounded-full" style={{ backgroundColor: etapa.cor }} />
                    <span className="text-xs font-bold text-white">{etapa.label}</span>
                    <span className="text-[10px] font-bold bg-gray-700 text-gray-300 px-1.5 py-0.5 rounded-full">
                      {cards.length}
                    </span>
                  </div>
                  <button
                    onClick={() => abrirNova(etapa.key)}
                    className="text-gray-500 hover:text-white w-8 h-8 md:w-5 md:h-5 flex items-center justify-center rounded hover:bg-gray-700 transition-all text-base leading-none"
                  >
                    +
                  </button>
                </div>

                {/* Cards — essa área rola sozinha, só a coluna, não a página.
                    Os degradês em cima/embaixo "escondem" o card cortado,
                    igual o efeito do Trello quando tem mais conteúdo pra
                    rolar além do que já está visível. */}
                <div className="relative flex-1 min-h-0">
                  <div className="absolute inset-0 overflow-y-auto p-2.5 space-y-2 min-h-20">
                    {cards.length === 0 && (
                      <div className={`border-2 border-dashed rounded-lg h-12 flex items-center justify-center transition-all ${
                        isOver ? 'border-blue-500/50 bg-blue-900/10' : 'border-gray-700/50'
                      }`}>
                        <span className="text-[11px] text-gray-600">Solte aqui</span>
                      </div>
                    )}

                  {cards.map(ordem => {
                    const prio       = PRIORIDADES.find(p => p.key === ordem.prioridade);
                    const prazo      = diasParaEntrega(ordem.data_entrega);
                    const infoEnt    = etapa.key === 'entregue' ? infoEntregue(ordem.entregue_em) : null;
                    const venda      = (ordem as any).vendas;
                    const isDragging = dragId === ordem.id;

                    return (
                      <div
                        key={ordem.id}
                        draggable
                        onDragStart={() => handleDragStart(ordem.id)}
                        onDragEnd={() => { setDragId(null); setDragOver(null); }}
                        className={`bg-[#1f2937] border border-gray-700 rounded-lg p-2.5 cursor-grab active:cursor-grabbing select-none transition-all hover:border-gray-500 hover:shadow-md ${
                          isDragging ? 'opacity-40 scale-95' : ''
                        }`}
                      >
                        {/* Prioridade + prazo */}
                        <div className="flex items-center justify-between gap-1 mb-1.5">
                          <span
                            className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded"
                            style={{ color: prio?.corTexto, backgroundColor: prio?.cor + '20' }}
                          >
                            {prio?.label ?? ordem.prioridade}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {infoEnt && (
                              <span className={`text-[10px] font-bold flex items-center gap-1 ${infoEnt.cor}`}>
                                <Calendar className="w-3 h-3" /> {infoEnt.texto}
                              </span>
                            )}
                            {prazo && (
                              <span className={`text-[10px] font-bold flex items-center gap-1 ${prazo.cor}`}>
                                <Calendar className="w-3 h-3" /> {prazo.texto}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Título */}
                        <p className="text-xs font-bold text-white leading-snug mb-1 break-words">{ordem.titulo}</p>

                        {/* Venda vinculada */}
                        {venda && (
                          <p className="text-[10px] text-blue-400 mb-1 flex items-center gap-1">
                            <ShoppingCart className="w-3 h-3" /> Venda #{venda.numero} · {venda.cliente_nome}
                          </p>
                        )}

                        {/* Descrição */}
                        {ordem.descricao && (
                          <p className="text-[11px] text-gray-500 line-clamp-2 mb-1.5">{ordem.descricao}</p>
                        )}

                        {/* Footer: responsável + ações */}
                        <div className="flex items-center justify-between gap-1 pt-1.5 border-t border-gray-700/50 mt-1">
                          <span className="text-[10px] text-gray-500 flex items-center gap-1 min-w-0 truncate">
                            {ordem.responsavel
                              ? <><User className="w-3 h-3" /> {ordem.responsavel}</>
                              : ''}
                          </span>
                          <div className="flex gap-1">
                            {ordem.venda_id && (
                              <button
                                onClick={e => { e.stopPropagation(); navigate(`/vendas/nova/${ordem.venda_id}`, { state: { from: '/producao' } }); }}
                                title="Abrir a venda desta ordem"
                                className="flex items-center gap-1 text-[10px] px-2 py-1.5 md:py-0.5 rounded bg-blue-500/15 hover:bg-blue-500/25 text-blue-300 border border-blue-500/30 transition-all"
                              >
                                <ExternalLink className="w-3 h-3" /> Venda
                              </button>
                            )}
                            <button
                              onClick={e => { e.stopPropagation(); abrirEditar(ordem); }}
                              className="text-[10px] px-2 py-1.5 md:py-0.5 rounded bg-gray-700 hover:bg-gray-600 text-gray-300 transition-all"
                            >
                              Editar
                            </button>
                            <button
                              onClick={e => {
                                e.stopPropagation();
                                if (confirm('Remover ordem?')) deletar(ordem.id);
                              }}
                              className="flex items-center px-2 md:px-1.5 py-1.5 md:py-0.5 rounded bg-red-500/10 hover:bg-red-500/20 text-red-400 transition-all"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </div>

                        {/* Avançar etapa rápido */}
                        {etapa.key !== 'entregue' && (
                          <button
                            onClick={() => {
                              const idx = ETAPAS.findIndex(e => e.key === etapa.key);
                              if (idx < ETAPAS.length - 1) {
                                const novaEtapa = ETAPAS[idx + 1].key as Etapa;
                                moverEtapa({ id: ordem.id, etapa: novaEtapa });
                              }
                            }}
                            className="mt-1.5 w-full text-[10px] font-bold py-2 md:py-0.5 rounded-md border border-dashed border-gray-600 text-gray-500 hover:border-green-500/50 hover:text-green-400 hover:bg-green-500/5 transition-all flex items-center justify-center gap-1"
                          >
                            <ArrowRight className="w-3 h-3" />
                            {ETAPAS[ETAPAS.findIndex(e => e.key === etapa.key) + 1]?.label}
                          </button>
                        )}
                      </div>
                    );
                  })}
                  </div>
                  {/* Degradê topo/base — sugere que tem mais card cortado
                      pra rolar, sem precisar de scrollbar visível o tempo todo */}
                  <div className="absolute top-0 left-0 right-0 h-4 bg-gradient-to-b from-[#1a2332] to-transparent pointer-events-none rounded-t-xl" />
                  <div className="absolute bottom-0 left-0 right-0 h-4 bg-gradient-to-t from-[#1a2332] to-transparent pointer-events-none rounded-b-xl" />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <ModalOrdem
        open={modalOpen}
        editando={editando}
        etapaInicial={etapaInicial}
        onClose={() => { setModalOpen(false); setEditando(null); }}
        onSalvar={dados => editando
          ? atualizar({ id: editando.id, payload: dados })
          : criar(dados)
        }
      />
    </div>
  );
}
