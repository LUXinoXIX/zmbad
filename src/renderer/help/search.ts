/** Text bez diakritiky a veľkých písmen; `at` vracia miesto znaku v pôvodnom texte. */
export function foldMap(s: string): { text: string; at: number[] } {
  let text = ''; const at: number[] = [];
  for (let i = 0; i < s.length; i++) for (const c of s[i]!.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()) { text += c; at.push(i); }
  at.push(s.length);
  return { text, at };
}
export const fold = (s: string) => foldMap(s).text.trim();
