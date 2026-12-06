export const localPreferencesNotice = 'Estes campos são preferências deste navegador. O e-mail informado aqui não altera seu e-mail de acesso.';
export const localPreferencesSaved = 'A foto de perfil é salva na conta. Os demais campos ficam neste navegador e não alteram seus dados de acesso.';
export function settingsSaveError(error: unknown): string {
  const name = error && typeof error === 'object' && 'name' in error ? error.name : undefined;
  if (name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED')
    return 'Não foi possível salvar neste navegador. Libere espaço antes de tentar novamente; seus campos continuam na tela.';
  if (name === 'SecurityError') return 'O navegador bloqueou o armazenamento. Permita salvar dados deste site para continuar.';
  return error instanceof Error && error.message ? error.message : 'Não foi possível salvar as alterações.';
}
