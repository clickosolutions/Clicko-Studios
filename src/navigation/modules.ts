import type { NavigationTab } from "../types";

/** Product destinations; legacy URLs remain first-class, not redirects that lose context. */
export const navigationPaths: Record<NavigationTab, string> = {
  dashboard: "/dashboard",
  "ai-chat": "/klic",
  "create-copy": "/create",
  strategy: "/strategy",
  "create-image": "/studios/image/generate",
  "create-video": "/studios/video/create",
  library: "/library",
  calendar: "/calendar",
  inbox: "/inbox",
  radar: "/radar",
  analytics: "/analytics",
  "connected-accounts": "/connected-accounts",
  workspace: "/clients",
  projects: "/projects",
  approvals: "/approvals",
  automations: "/automations",
  team: "/team",
  subscription: "/subscription",
  settings: "/settings",
};
export const navigationLabels: Record<NavigationTab, string> = {
  dashboard: "Dashboard",
  "ai-chat": "KLIC AI",
  "create-copy": "Textos e Copy",
  strategy: "Estratégia e Campanhas",
  "create-image": "Imagem",
  "create-video": "Vídeo",
  library: "Biblioteca",
  calendar: "Calendário",
  inbox: "Caixa de Entrada",
  radar: "Radar",
  analytics: "Analytics",
  "connected-accounts": "Contas Conectadas",
  workspace: "Clientes",
  projects: "Projetos e Tarefas",
  approvals: "Aprovações",
  automations: "Automações",
  team: "Equipe",
  subscription: "Assinatura",
  settings: "Configurações",
};
export const corporateNavigation: NavigationTab[] = [
  "workspace",
  "projects",
  "approvals",
  "automations",
  "team",
];
export const klicNavigation: NavigationTab[] = [
  "ai-chat",
  "strategy",
  "create-copy",
];
export function navigationTabForPath(path: string): NavigationTab | undefined {
  const normalized = path.replace(/\/+$/, "") || "/";
  return (
    Object.entries(navigationPaths) as Array<[NavigationTab, string]>
  ).find(([, value]) => value === normalized)?.[0];
}
