import type { ReactNode } from 'react';
import styles from '../SongStudioView.module.css';

export type StudioInspectorTab = 'play' | 'ai' | 'edit';

interface StudioInspectorProps {
  activeTab: StudioInspectorTab;
  onChangeTab: (tab: StudioInspectorTab) => void;
  aiBusy: boolean;
  children: ReactNode;
}

const TABS: readonly { id: StudioInspectorTab; label: string }[] = [
  { id: 'play', label: 'Play' },
  { id: 'ai', label: 'AI & Sync' },
  { id: 'edit', label: 'Edit' },
];

export function StudioInspector({
  activeTab,
  onChangeTab,
  aiBusy,
  children,
}: StudioInspectorProps) {
  return (
    <aside className={styles.inspectorDrawer} aria-label="Studio Panel">
      <div className={styles.inspectorTabs} role="tablist" aria-label="Studio Panel tabs">
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`${styles.inspectorTabBtn} ${isActive ? styles.inspectorTabBtnActive : ''}`}
              onClick={() => onChangeTab(tab.id)}
            >
              <span>{tab.label}</span>
              {tab.id === 'ai' && aiBusy && !isActive && (
                <span className={styles.tabBusyDot} aria-label="Running" />
              )}
            </button>
          );
        })}
      </div>

      <div className={styles.inspectorTabBody} role="tabpanel">
        {children}
      </div>
    </aside>
  );
}
