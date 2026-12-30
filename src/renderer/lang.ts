/** Musí sa načítať pred ostatnými modulmi, inak by ich texty vznikli v inom jazyku. */
import { asLang, setLang } from '../shared/i18n';

const l = asLang(new URLSearchParams(location.search).get('lang') ?? document.documentElement.lang);
setLang(l);
document.documentElement.lang = l;
