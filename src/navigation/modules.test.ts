import test from "node:test";
import assert from "node:assert/strict";
import {
  navigationPaths,
  navigationTabForPath,
  klicNavigation,
  corporateNavigation,
  navigationLabels,
} from "./modules";
import { canAccessNavigation } from "../security/accessControl";
import type { WorkspaceMember } from "../types";

test('the full corporate menu keeps its approved destinations, labels and permissions', () => {
  assert.deepEqual(corporateNavigation, ['workspace', 'projects', 'approvals', 'automations', 'team']);
  const expected = {
    workspace: ['/clients', 'Clientes'], projects: ['/projects', 'Projetos e Tarefas'],
    approvals: ['/approvals', 'Aprovações'], automations: ['/automations', 'Automações'],
    team: ['/team', 'Equipe'], inbox: ['/inbox', 'Caixa de Entrada'], radar: ['/radar', 'Radar'],
    'connected-accounts': ['/connected-accounts', 'Contas Conectadas'],
  } as const;
  const master = { role: 'master', modules: [] } as WorkspaceMember;
  for (const key of Object.keys(expected) as Array<keyof typeof expected>) {
    assert.deepEqual([navigationPaths[key], navigationLabels[key]], [...expected[key]]);
    assert.equal(canAccessNavigation(master, key, 'company'), true);
  }
});

test("new modules and legacy strategy/copy destinations coexist without deleting URLs", () => {
  assert.equal(navigationTabForPath("/strategy"), "strategy");
  assert.equal(navigationTabForPath("/create"), "create-copy");
  for (const tab of ["inbox", "radar", "projects"] as const)
    assert.equal(navigationTabForPath(navigationPaths[tab] + "/"), tab);
  assert.deepEqual(klicNavigation, ["ai-chat", "strategy", "create-copy"]);
  assert.equal(
    new Set(Object.values(navigationPaths)).size,
    Object.keys(navigationPaths).length,
  );
});
test("corporate-only projects never leak into Personal; inherited modules and permissions remain mandatory", () => {
  const master = { role: "master", modules: [] } as WorkspaceMember;
  assert.equal(canAccessNavigation(master, "projects", "personal"), false);
  assert.equal(canAccessNavigation(master, "projects", "company"), true);
  const user = {
    role: "social_media",
    modules: ["connected-accounts", "ai-chat", "workspace"],
  } as WorkspaceMember;
  assert.equal(canAccessNavigation(user, "inbox"), true);
  assert.equal(canAccessNavigation(user, "radar"), true);
  assert.equal(canAccessNavigation({ ...user, modules: [] }, "inbox"), false);
  assert.equal(
    canAccessNavigation({ ...user, role: "creative" }, "inbox"),
    false,
  );
});
