import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import styles from './ui.module.css';

export interface SelectDropdownOption<T extends string> {
  value: T;
  label: string;
}

interface SelectDropdownProps<T extends string> {
  value: T;
  options: readonly SelectDropdownOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  prefix?: string;
}

export function SelectDropdown<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  prefix,
}: SelectDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointer = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', handlePointer);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointer);
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const current = options.find((opt) => opt.value === value) ?? options[0];

  return (
    <div ref={wrapRef} className={styles.dropdownWrap}>
      <button
        type="button"
        className={`${styles.dropdownTrigger} ${open ? styles.dropdownTriggerOpen : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
      >
        <span className={styles.dropdownTriggerLabel}>
          {prefix && <span className={styles.dropdownPrefix}>{prefix}</span>}
          <span>{current?.label}</span>
        </span>
        <ChevronDown
          size={14}
          className={`${styles.dropdownChevron} ${open ? styles.dropdownChevronOpen : ''}`}
        />
      </button>

      {open && (
        <div className={styles.dropdownMenu} role="listbox" aria-label={ariaLabel}>
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={active}
                className={`${styles.dropdownOption} ${active ? styles.dropdownOptionActive : ''}`}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span>{opt.label}</span>
                {active && <Check size={14} className={styles.dropdownCheck} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
