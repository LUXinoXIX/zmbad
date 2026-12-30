// Skutočná aktualizácia vo Windows: nainštalovaný program so starším číslom si sám stiahne poslednú vydanú verziu a nahradí sa ňou.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';

const [setup] = process.argv.slice(2);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ps = (c) => execFileSync('powershell', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).trim();
const installed = () => ps("(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' | Where-Object DisplayName -like 'Orbita*' | ForEach-Object { $_.DisplayVersion + '|' + ($_.UninstallString -split '\"')[1] }) -join \"`n\"").split(/\r?\n/).filter(Boolean).map((l) => l.split('|'));

ps('Get-Process Orbita* -ErrorAction SilentlyContinue | Stop-Process -Force');
for (const [, un] of installed()) execFileSync(un, ['/S']);
await wait(6000);
execFileSync(setup, ['/S']);
const [[old, un]] = installed(); console.log('nainštalovaná verzia', old);
const app = spawn(path.join(path.dirname(un), 'OrbitaAdmin.exe'), ['--remote-debugging-port=9333'], { stdio: 'ignore' });
const gone = new Promise((ok) => app.once('exit', ok));
let b; for (let i = 0; !b && i < 30; i++) { await wait(1000); b = await chromium.connectOverCDP('http://127.0.0.1:9333').catch(() => undefined); }
const page = b.contexts()[0].pages()[0]; await page.waitForLoadState();
const info = await page.evaluate(() => window.api.updateCheck()); console.log(JSON.stringify(info));
assert.ok(info.ok && info.data.latest && info.data.canInstall);
const done = page.evaluate(() => window.api.updateInstall()).then((r) => { if (r && !r.ok) throw new Error(JSON.stringify(r)); }, () => undefined);
await Promise.race([Promise.all([gone, done]), wait(240_000).then(() => { throw new Error('program sa nezatvoril'); })]);
console.log('program sa zatvoril, inštaluje sa');
for (let i = 0; i < 60; i++) { await wait(3000); const n = installed(); if (n.length === 1 && n[0][0] === info.data.latest) break; }
await wait(10_000);
const now = installed(); assert.equal(now.length, 1); assert.equal(now[0][0], info.data.latest);
assert.notEqual(ps('@(Get-Process OrbitaAdmin | Where-Object MainWindowTitle).Count'), '0', 'nová verzia sa sama nespustila');
const data = path.join(process.env.APPDATA, 'Orbita Sprava'); assert.ok(existsSync(path.join(data, 'nastavenia.json')), readdirSync(data).join()); JSON.parse(readFileSync(path.join(data, 'nastavenia.json'), 'utf8'));
ps('Get-Process OrbitaAdmin | Stop-Process -Force');
console.log(`Aktualizácia z ${old} na ${info.data.latest} prešla.`);
process.exit(0);
