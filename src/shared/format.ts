const nf = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 1 });
export const count = (n: number) => nf.format(n);
export function bytes(n: number): string {
  const u = ['B', 'kB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${nf.format(n)} ${u[i]}`;
}
export const STATUS = {
  active: 'Aktívne', lockout: 'Uzamknuté', locked: 'Zablokované', closed: 'Zatvorené', maintenance: 'Údržba', pending: 'Čakajúce', unknown: 'Neznámy',
} as const;
