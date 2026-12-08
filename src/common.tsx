import type { Source } from './model';
import type { HitKind } from './search';
import type { TrayRef } from './views';

export type Nav = string;

export const pref = {
  get: (k: string) => { try { return localStorage.getItem(k) ?? undefined; } catch { return undefined; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
};
export interface NavProps {
  open: (n: Nav) => void; back?: () => void; inTray: (r: TrayRef) => boolean; toggleTray: (r: TrayRef) => void;
  isPinned?: (r: TrayRef) => boolean; togglePin?: (r: TrayRef, name: string) => void;
}
// A pinned rule or unit: kept in the Pinned list at the top of every screen, one tap away.
export interface Pin { ref: TrayRef; name: string }

export const KIND_LABEL: Record<HitKind, string> = { rule: '', unit: 'Unit', weapon: 'Weapon', wargear: 'Wargear', other: 'Entry' };

export function ListRow({ name, meta, faction, onClick }: { name: string; meta?: string; faction?: string; onClick: () => void }) {
  return (
    <li><button className="hit" onClick={onClick}>
      <span className="hit-name">{name}{faction && <span className="badge faction">{faction}</span>}</span>
      {meta && <span className="hit-meta">{meta}</span>}
    </button></li>
  );
}

export const srcLabel = (s: Source, page?: string) => `${s.title}${s.version ? ` v${s.version}` : ''}${page ? `, p.${page}` : ''}`;

export function TrayButton({ refId, nav }: { refId: TrayRef; nav: NavProps }) {
  const on = nav.inTray(refId);
  return <button className={`small-btn tray-btn ${on ? 'on' : ''}`} onClick={() => nav.toggleTray(refId)}>{on ? '✓ In Rules together' : '+ Rules together'}</button>;
}

export function PinButton({ refId, name, nav }: { refId: TrayRef; name: string; nav: NavProps }) {
  if (!nav.togglePin) return null;
  const on = nav.isPinned?.(refId);
  return <button className={`small-btn pin-btn ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => nav.togglePin!(refId, name)}>{on ? '📌 Pinned' : '📌 Pin'}</button>;
}
