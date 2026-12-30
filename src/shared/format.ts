import { locale, tr } from './i18n';
const nf = new Intl.NumberFormat(locale(), { maximumFractionDigits: 1 });
export const count = (n: number) => nf.format(n);
export function bytes(n: number): string {
  const u = ['B', 'kB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${nf.format(n)} ${u[i]}`;
}
export const STATUS = {
  active: tr('Aktívne'), lockout: tr('Uzamknuté'), locked: tr('Zablokované'), closed: tr('Zatvorené'), maintenance: tr('Údržba'), pending: tr('Čakajúce'), unknown: tr('Neznámy'),
} as const;
