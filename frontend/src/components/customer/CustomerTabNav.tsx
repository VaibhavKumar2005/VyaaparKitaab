import { Activity, LayoutGrid, MessageSquareText, Receipt } from 'lucide-react';
import type { CustomerTab } from './constants';

const WORKSPACE_TABS: Array<{ id: CustomerTab; label: string; icon: typeof LayoutGrid }> = [
  { id: 'overview', label: 'Overview & Categories', icon: LayoutGrid },
  { id: 'forecast', label: 'Cashflow Forecast', icon: Activity },
  { id: 'sync', label: 'Bank & SMS Sync', icon: MessageSquareText },
  { id: 'vault', label: 'Receipt OCR & Vault', icon: Receipt },
];

interface CustomerTabNavProps {
  activeTab: CustomerTab;
  onSelectTab: (tab: CustomerTab) => void;
}

export function CustomerTabNav({ activeTab, onSelectTab }: CustomerTabNavProps) {
  return (
    <nav
      className="no-print flex items-center gap-1 overflow-x-auto whitespace-nowrap rounded-xl border border-rule bg-canvas-sunk p-1.5"
      aria-label="Customer Spending Workspace Tabs"
    >
      {WORKSPACE_TABS.map(({ id, label, icon: Icon }) => {
        const isActive = activeTab === id;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelectTab(id)}
            className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-bold transition-all whitespace-nowrap ${
              isActive
                ? 'bg-navy text-white shadow-xs'
                : 'text-ink-soft hover:bg-canvas hover:text-ink'
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span>{label}</span>
          </button>
        );
      })}
    </nav>
  );
}
