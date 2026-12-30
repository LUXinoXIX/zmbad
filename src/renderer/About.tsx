import { useEffect, useRef, useState } from 'react';
import icon from '../../assets/icon.svg';
import type { AboutInfo } from '../shared/types';
import qr from './qr.png';
import { tr } from '../shared/i18n';

const TECH: [string, string][] = [['Electron', tr('okno aplikácie (Chromium + Node.js)')], ['React', tr('rozhranie programu')], ['TypeScript, Vite, esbuild', tr('jazyk a zostavenie')], ['ssh2', tr('čítanie záznamu pošty zo servera')], ['Inter, Plus Jakarta Sans', tr('písma')], ['Zimbra Admin SOAP', tr('spojenie so serverom')]];

export function About({ onClose, onFresh }: { onClose: () => void; onFresh: (v: string | null) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [i, setI] = useState<AboutInfo | null>(null);
  const [busy, setBusy] = useState(false); const [state, setState] = useState(''); const [fresh, setFresh] = useState(false);
  useEffect(() => { ref.current?.showModal(); void window.api.about().then((r) => { if (r.ok) setI(r.data); }); }, []);
  const check = () => {
    setBusy(true); setState('');
    void window.api.updateCheck().then((r) => {
      setBusy(false);
      if (!r.ok) { setState(r.error.message); return; }
      onFresh(r.data.latest); setFresh(!!r.data.latest);
      setState(r.data.latest ? tr`Vyšla verzia ${r.data.latest}.` : tr('Novšia verzia nie je.'));
    });
  };
  return (
    <dialog ref={ref} className="about" aria-label={tr('Autor')} onClose={onClose}><div className="dlg">
      <div className="head"><img src={icon} width={76} height={76} alt="" /><div><h2>Orbita</h2><div className="strong">Administration tool for Zimbra servers</div><div className="small muted">{i && tr`verzia ${i.version} · Electron ${i.electron} · Chromium ${i.chromium} · ${i.platform}`}</div></div></div>
      <h3>{tr('Autor')}</h3>
      <div>VIAIMAGIA.COM &amp; Claude AI (Anthropic)</div>
      <div className="coffee"><img src={qr} width={100} height={100} alt={tr('QR kód na podporu vývoja')} /><div><div className="strong">{tr('Páči sa vám program? Podporte vývoj kávou ☕')}</div><div className="small">{tr('Naskenujte QR kód telefónom alebo otvorte odkaz:')}</div><button className="link" onClick={() => void window.api.aboutLink('coffee')}>buymeacoffee.com/viaimagia.com</button></div></div>
      <h3>{tr('Použité technológie')}</h3>
      <ul>{TECH.map(([n, d]) => <li key={n}><strong className="strong">{n}</strong> <span className="muted">– {d}</span></li>)}</ul>
      <h3>{tr('Zdrojový kód')}</h3>
      <div className="small muted"><button className="link small" onClick={() => void window.api.aboutLink('code')}>github.com/LUXinoXIX/zmbad</button>{tr(' · licencia MIT, knižnice tretích strán podliehajú svojim licenciám.')}</div>
      <div className="small muted">{tr('Orbita je nezávislý projekt s otvoreným zdrojovým kódom. So spoločnosťou Synacor, Inc. nie je spojený a táto spoločnosť ho neschválila ani nesponzoruje. Zimbra je registrovaná ochranná známka spoločnosti Synacor, Inc.')}</div>
      <div className="end"><span className="small muted" role="status">{state}</span>{fresh && <button className="btn" onClick={() => void window.api.updateOpen()}>{tr('Otvoriť stránku verzie')}</button>}<button className="btn pri" disabled={busy} onClick={check}>{busy ? tr('Overujem…') : tr('Skontrolovať aktualizácie')}</button><button className="btn" onClick={onClose}>{tr('Zavrieť')}</button></div>
    </div></dialog>
  );
}
