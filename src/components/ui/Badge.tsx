import type { ReactNode } from 'react';
import styles from './ui.module.css';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warn';

interface BadgeProps {
  tone?: BadgeTone;
  mono?: boolean;
  children: ReactNode;
  className?: string;
}

const TONE_MAP: Record<BadgeTone, string> = {
  neutral: '',
  accent: styles.badgeAccent,
  success: styles.badgeSuccess,
  warn: styles.badgeWarn,
};

export function Badge({ tone = 'neutral', mono = false, children, className }: BadgeProps) {
  return (
    <span className={`${styles.badge} ${TONE_MAP[tone]} ${mono ? 'mono' : ''} ${className ?? ''}`}>
      {children}
    </span>
  );
}
