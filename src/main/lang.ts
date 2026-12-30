/** Musí sa načítať pred ostatnými modulmi: určí priečinok s údajmi a jazyk, v ktorom vzniknú ich texty. */
import { app } from 'electron';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { asLang, setLang } from '../shared/i18n';

// Priečinok s nastaveniami a denníkom má pôvodný názov programu, aby sa pri premenovaní nestratili.
app.setPath('userData', process.env.ORBITA_DATA || path.join(app.getPath('appData'), 'Orbita Sprava'));
try { setLang(asLang((JSON.parse(readFileSync(path.join(app.getPath('userData'), 'nastavenia.json'), 'utf8')) as { language?: unknown }).language)); } catch { /* prvé spustenie */ }
