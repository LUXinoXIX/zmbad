import { ADMIN, PASSWORD, startMock } from './mock-server.mjs';
const m = await startMock({ port: 7071, extra: 236 });
console.log(`Falošný server beží na 127.0.0.1:${m.port}\nKonto: ${ADMIN}\nHeslo: ${PASSWORD}`);
