import { useEffect, useRef, useState } from 'react';

export interface MenuItem { label: string; run: () => void; danger?: boolean }
/** Tlačidlo, ktoré otvorí zoznam akcií. Zavrie sa výberom, klávesom Esc alebo kliknutím inam. */
export function Menu({ label, items }: { label: string; items: (MenuItem | false)[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null); const button = useRef<HTMLButtonElement>(null);
  const shown = items.filter((x): x is MenuItem => x !== false);
  useEffect(() => {
    if (!open) return;
    ref.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus();
    const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', out);
    return () => document.removeEventListener('pointerdown', out);
  }, [open]);
  if (!shown.length) return null;
  const key = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') { setOpen(false); button.current?.focus(); return; }
    if (e.key === 'Tab') { setOpen(false); return; }
    const all = [...ref.current!.querySelectorAll<HTMLButtonElement>('[role=menuitem]')]; const i = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === 'ArrowDown' ? (i + 1) % all.length : e.key === 'ArrowUp' ? (i - 1 + all.length) % all.length : -1;
    if (to >= 0) { e.preventDefault(); all[to]!.focus(); }
  };
  return <div className="menu" ref={ref} onKeyDown={key}>
    <button ref={button} className="btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{label}<span aria-hidden="true" className="caret" /></button>
    {open && <div role="menu" aria-label={label}>{shown.map((x) => <button key={x.label} role="menuitem" className={x.danger ? 'bad' : ''} onClick={() => { setOpen(false); button.current?.focus(); x.run(); }}>{x.label}</button>)}</div>}
  </div>;
}
