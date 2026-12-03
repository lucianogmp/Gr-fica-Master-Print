// src/lib/unsavedChangesGuard.ts
//
// Guarda simples e global (fora do React) pra avisar quando a pessoa tenta
// sair de uma tela com alterações não salvas — seja clicando em outra aba
// do menu, seja fechando/recarregando a aba do navegador.
//
// Não é Context porque quem precisa ler isso (o clique no menu lateral)
// precisa de uma resposta SÍNCRONA no exato instante do clique, sem
// esperar um re-render. Um objeto mutável simples resolve isso.

import { confirmarGlobal } from '../components/ui/ConfirmModal';

interface GuardaAlteracoes {
  mensagem: string | null;
}

export const unsavedChangesGuard: GuardaAlteracoes = { mensagem: null };

export function marcarAlteracoesPendentes(mensagem: string) {
  unsavedChangesGuard.mensagem = mensagem;
}

export function limparAlteracoesPendentes() {
  unsavedChangesGuard.mensagem = null;
}

/**
 * Pergunta (com o aviso padrão do sistema) se pode navegar apesar das alterações
 * pendentes. Sem alterações pendentes, libera direto sem perguntar nada.
 */
export async function podeSairSemSalvar(): Promise<boolean> {
  if (!unsavedChangesGuard.mensagem) return true;
  const pode = await confirmarGlobal(unsavedChangesGuard.mensagem, 'Alterações não salvas', {
    confirmar: 'Sair sem salvar', cancelar: 'Continuar aqui',
  });
  if (pode) limparAlteracoesPendentes();
  return pode;
}

/** Roda a navegação só se não houver alteração pendente ou se a pessoa confirmar a saída. */
export function sairComAviso(acao: () => void) {
  if (!unsavedChangesGuard.mensagem) { acao(); return; }
  podeSairSemSalvar().then(ok => { if (ok) acao(); });
}

// Fechar a aba/janela ou dar F5 com alterações pendentes — aviso nativo do
// navegador (o texto customizado não aparece mais nos navegadores atuais
// por segurança, mas o aviso genérico do próprio navegador aparece).
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    if (unsavedChangesGuard.mensagem) {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}
