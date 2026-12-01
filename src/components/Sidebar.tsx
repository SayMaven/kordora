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
}

const NAV_ITEMS: readonly {
  id: StudioRoute;
  label: string;
  Icon: typeof Library;
}[] = [
  { id: 'library', label: 'Library & Import', Icon: Library },
  { id: 'studio', label: 'Song Studio', Icon: Disc3 },
  { id: 'lab', label: 'Chord & Fret Lab', Icon: Guitar },
  { id: 'collections', label: 'Collections', Icon: Bookmark },
  { id: 'practice', label: 'Practice & Insights', Icon: Activity },
  { id: 'settings', label: 'Pengaturan', Icon: Settings },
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
}: SidebarProps) {
  return (
    <aside
      className={`${styles.sidebar} ${collapsed ? styles.collapsed : ''}`}
      aria-label="Navigasi utama"
    >
      <div className={styles.top}>
        <div className={styles.brandRow}>
          <div className={styles.brand}>
            <span className={styles.brandMark}>K</span>
            {!collapsed && (
              <>
                <span>Kordora</span>
                <span className={styles.version}>v0.0.0</span>
              </>
            )}
          </div>
          <button
            type="button"
            className={styles.iconBtn}
            style={{ width: 'auto', padding: 5 }}
            onClick={onToggleCollapse}
            title={collapsed ? 'Perluas sidebar' : 'Lipat sidebar'}
            aria-label={collapsed ? 'Perluas sidebar' : 'Lipat sidebar'}
          >
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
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
                <Icon size={17} strokeWidth={1.8} />
                {!collapsed && <span>{label}</span>}
              </button>
            );
          })}
        </nav>
      </div>

      <div className={styles.footer}>
        <button
          type="button"
          className={styles.iconBtn}
          onClick={onToggleLeftHanded}
          title={leftHanded ? 'Mode Kidal (Aktif)' : 'Mode Kanan (Default)'}
        >
          <Hand size={15} strokeWidth={1.8} />
          {!collapsed && (
            <span>{leftHanded ? 'Left-Handed: ON' : 'Left-Handed: OFF'}</span>
          )}
        </button>

        <button
          type="button"
          className={styles.iconBtn}
          onClick={onToggleTheme}
          title={theme === 'light' ? 'Switch ke Midnight Amp' : 'Switch ke Warm Paper'}
        >
          {theme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
          {!collapsed && (
            <span>{theme === 'light' ? 'Midnight Amp' : 'Warm Paper'}</span>
          )}
        </button>
      </div>
    </aside>
  );
}
