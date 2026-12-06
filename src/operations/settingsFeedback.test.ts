import test from 'node:test';
import assert from 'node:assert/strict';
import { localPreferencesNotice, localPreferencesSaved, settingsSaveError } from './settingsFeedback';
test('preference copy never claims cross-device sync or a changed login address', () => {
  assert.match(localPreferencesNotice, /navegador/); assert.match(localPreferencesNotice, /não altera/);
  assert.match(localPreferencesSaved, /demais campos ficam neste navegador/);
});
test('storage errors explain recovery without falsely reporting a photo failure or success', () => {
  assert.match(settingsSaveError({ name: 'QuotaExceededError' }), /Libere espaço/);
  assert.match(settingsSaveError({ name: 'SecurityError' }), /bloqueou o armazenamento/);
  assert.match(settingsSaveError(null), /Não foi possível salvar as alterações/);
  assert.equal(settingsSaveError(new Error('A foto é grande demais.')), 'A foto é grande demais.');
});
