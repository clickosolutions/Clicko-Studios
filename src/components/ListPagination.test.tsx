import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { ListPagination } from './ListPagination';
test('pagination has keyboard buttons, live range feedback and explicit navigation names', () => {
  const html = renderToStaticMarkup(<ListPagination label="tarefas" page={1} pages={3} first={1} last={50} total={140} onPage={() => {}}/>);
  assert.match(html, /Paginação de tarefas/); assert.match(html, /Página anterior de tarefas/);
  assert.match(html, /Próxima página de tarefas/); assert.match(html, /role="status"/);
  assert.match(html, /disabled/); assert.match(html, /1–50 de 140/);
});
test('single-page collections do not acquire redundant pagination controls', () => {
  assert.equal(renderToStaticMarkup(<ListPagination label="itens" page={1} pages={1} first={1} last={3} total={3} onPage={() => {}}/>), '');
});
