import {
  Activity,
  Bookmark,
  Disc3,
  Guitar,
  Hand,
  Library,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Play,
  Settings,
  Sun,
} from 'lucide-react';
import styles from './Sidebar.module.css';

export type StudioRoute = 'library' | 'studio' | 'lab' | 'collections' | 'practice' | 'settings';

interface SidebarProps {
  route: StudioRoute;
  onSelectRoute: (route: StudioRoute) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  leftHanded: boolean;
  onToggleLeftHanded: () => void;
  activeSongTitle?: string | null;
}

const NAV_ITEMS: readonly {
  id: StudioRoute;
  label: string;
  Icon: typeof Library;
}[] = [
  { id: 'library', label: 'Library', Icon: Library },
  { id: 'studio', label: 'Song Studio', Icon: Disc3 },
  { id: 'lab', label: 'Chord & Fret Lab', Icon: Guitar },
  { id: 'collections', label: 'Collections', Icon: Bookmark },
  { id: 'practice', label: 'Practice', Icon: Activity },
  { id: 'settings', label: 'Settings', Icon: Settings },
];

export function Sidebar({
  route,
  onSelectRoute,
  collapsed,
  onToggleCollapse,
  theme,
  onToggleTheme,
  leftHanded,
  onToggleLeftHanded,
  activeSongTitle,
}: SidebarProps) {
  return (
    <aside
      className={`${styles.sidebar} ${collapsed ? styles.collapsed : ''}`}
      aria-label="Primary navigation"
    >
      <div className={styles.top}>
        <div className={styles.brandRow}>
          <div className={styles.brand}>
            <img
              src="/kordora.svg"
              alt={collapsed ? 'Kordora' : ''}
              className={styles.brandMarkImg}
              width={28}
              height={28}
            />
            {!collapsed && <span>Kordora</span>}
          </div>
          <button
            type="button"
            className={styles.collapseBtn}
            onClick={onToggleCollapse}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
          </button>
        </div>

        <nav className={styles.nav}>
          {NAV_ITEMS.map(({ id, label, Icon }) => {
            const active = route === id;
            return (
              <button
                key={id}
                type="button"
                className={`${styles.navBtn} ${active ? styles.navBtnActive : ''}`}
                onClick={() => onSelectRoute(id)}
                title={label}
                aria-current={active ? 'page' : undefined}
              >
                <Icon size={17} strokeWidth={1.85} />
                {!collapsed && <span>{label}</span>}
              </button>
            );
          })}
        </nav>

        {!collapsed && activeSongTitle && route !== 'studio' && (
          <button
            type="button"
            className={styles.nowPlayingCard}
            onClick={() => onSelectRoute('studio')}
            title={`Resume ${activeSongTitle} in Song Studio`}
          >
            <span className={styles.nowPlayingEyebrow}>
              <Play size={10} fill="currentColor" /> Active Track
            </span>
            <span className={styles.nowPlayingTitle}>{activeSongTitle}</span>
          </button>
        )}
      </div>

      <div className={styles.footer}>
        <button
          type="button"
          className={`${styles.iconBtn} ${leftHanded ? styles.iconBtnActive : ''}`}
          onClick={onToggleLeftHanded}
          title={leftHanded ? 'Left-Handed mode enabled' : 'Right-Handed mode (default)'}
        >
          <Hand size={15} strokeWidth={1.85} />
          {!collapsed && <span>{leftHanded ? 'Left-Handed: ON' : 'Left-Handed: OFF'}</span>}
        </button>

        <button
          type="button"
          className={styles.iconBtn}
          onClick={onToggleTheme}
          title={theme === 'light' ? 'Switch to Midnight Amp (Dark)' : 'Switch to Warm Paper (Light)'}
        >
          {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          {!collapsed && <span>{theme === 'light' ? 'Midnight Amp' : 'Warm Paper'}</span>}
        </button>
      </div>
    </aside>
  );
}
