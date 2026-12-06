import { useGovernance } from "../../context/GovernanceContext";
import { klicNavigation, navigationLabels } from "../../navigation/modules";
import type { NavigationTab } from "../../types";
import "./operations.css";

/** Navigation consolidation only: conversation, strategy and copy keep their existing components/contracts. */
export function KlicWorkspaceNavigation({
  current,
  onNavigate,
}: {
  current: NavigationTab;
  onNavigate: (tab: NavigationTab) => void;
}) {
  const { canAccess } = useGovernance();
  return (
    <nav className="op-subnav" aria-label="Ferramentas da KLIC AI">
      {klicNavigation.filter(canAccess).map((tab) => (
        <button
          type="button"
          key={tab}
          aria-current={current === tab ? "page" : undefined}
          onClick={() => onNavigate(tab)}
        >
          {tab === "ai-chat" ? "Conversar" : navigationLabels[tab]}
        </button>
      ))}
    </nav>
  );
}
