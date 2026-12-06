import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { OperationDialog } from './OperationDialog';

test('operational forms use the native modal top layer, keep their labelled fields and expose failures', () => {
  const html = renderToStaticMarkup(
    <OperationDialog title="Controlled task" busy error="Controlled failure" onClose={() => {}}>
      <label>Deadline<input type="date" defaultValue="2026-12-07" /></label>
    </OperationDialog>,
  );
  assert.match(html, /^<dialog[^>]*aria-labelledby=/);
  assert.match(html, /aria-modal="true"/);
  assert.equal((html.match(/<dialog/g) || []).length, 1);
  assert.match(html, /aria-label="Fechar" disabled/);
  assert.match(html, /role="alert"[^>]*>Controlled failure/);
  assert.match(html, /type="date" value="2026-12-07"/);
});
