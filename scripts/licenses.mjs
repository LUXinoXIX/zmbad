// Texty licencií knižníc, ktoré sa pribalia do programu. Pri pridaní knižnice ju treba doplniť do zoznamu.
import { readFileSync, writeFileSync } from 'node:fs';

const BUNDLED = ['react', 'react-dom', 'scheduler', 'ssh2', 'asn1', 'bcrypt-pbkdf', 'safer-buffer', 'tweetnacl', '@fontsource/inter', '@fontsource/plus-jakarta-sans'];
export function thirdParty(file) {
  const parts = BUNDLED.map((p) => `${p} ${JSON.parse(readFileSync(`node_modules/${p}/package.json`, 'utf8')).version}\n\n${readFileSync(`node_modules/${p}/LICENSE`, 'utf8').trim()}`);
  writeFileSync(file, `This program includes the following third-party software.\nLicences of Electron and Chromium are in LICENSE.electron.txt and LICENSES.chromium.html.\n\n${parts.join(`\n\n${'-'.repeat(78)}\n\n`)}\n`);
}
