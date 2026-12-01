import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// The terminal is the only window a developer has into a simulated email, so
// the harness must print the whole message. It used to log only the access
// link whenever an email carried one, which hid the invitation body — and the
// coordinator's optional message lives there, not in the link.
test('el harness imprime el cuerpo completo de cada email simulado', async () => {
  const source = await readFile(new URL('../tools/dev-server.mjs', import.meta.url), 'utf8');
  const mailMock = source.match(/globalThis\.fetch = async[\s\S]*?\n\};/)?.[0] ?? '';
  assert.ok(mailMock, 'el harness intercepta el envío de emails');
  assert.ok(mailMock.includes('payload.subject'), 'imprime el asunto');
  assert.ok(mailMock.includes('payload.text'), 'imprime el cuerpo completo');
  assert.ok(!mailMock.includes('accessLink'), 'ninguna rama recorta el cuerpo cuando el email trae un enlace de acceso');
});
