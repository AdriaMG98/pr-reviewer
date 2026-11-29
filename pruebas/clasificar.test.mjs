import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clasificar, casa, nivelFichero } from '../clasificar.mjs';

const fx = (n) => JSON.parse(readFileSync(new URL(`./fixtures/${n}`, import.meta.url), 'utf8'));
const REGLAS = fx('reglas-ejemplo.json');
const niv = (...r) => clasificar(REGLAS, r).nivel;

test('glob propio: *, **, ? y {a,b}', () => {
  assert.ok(casa('**/guard-*.{mjs,sh}', 'a/b/guard-x.sh'));
  assert.ok(casa('**/guard-*.{mjs,sh}', 'guard-x.mjs'));
  assert.ok(!casa('**/guard-*.{mjs,sh}', 'a/guard-x.md'));
  assert.ok(casa('a/**', 'a/b/c'));
  assert.ok(!casa('a/*', 'a/b/c'));
  assert.ok(casa('src/?.js', 'src/a.js'));
  assert.ok(!casa('src/?.js', 'src/ab.js'));
  assert.ok(casa('**/*.md', 'README.md'), '**/ también casa en la raíz');
  assert.ok(!casa('docs/*.md', 'docs.md'), 'el punto es literal');
});

test('alto gana a medio y a bajo en el mismo fichero', () => {
  assert.equal(nivelFichero(REGLAS, 'docs/hooks/x.md').nivel, 'alto', 'hooks/** (alto) gana a docs/** (bajo)');
  assert.equal(nivelFichero(REGLAS, '.github/README.md').nivel, 'medio', '.github/** (medio) gana a **/*.md (bajo)');
  assert.deepEqual(nivelFichero(REGLAS, 'src/x.js'), { ruta: 'src/x.js', nivel: 'medio', regla: 'por defecto' });
  assert.equal(nivelFichero({ alto: ['a/**'] }, 'b').nivel, 'medio', 'listas ausentes = vacías');
  assert.throws(() => nivelFichero(null, 'a'));
});

test('precedencia y mezcla: la PR vale su fichero más peligroso; separable si mezcla alto con otros', () => {
  const solo = clasificar(REGLAS, ['docs/a.md', '.github/workflows/ci.yml']);
  assert.equal(solo.nivel, 'medio');
  assert.equal(solo.separable, false);
  const mezcla = clasificar(REGLAS, ['docs/a.md', 'tools/guard-push.mjs']);
  assert.equal(mezcla.nivel, 'alto');
  assert.equal(mezcla.separable, true);
  assert.equal(clasificar(REGLAS, ['.claude/settings.json']).separable, false);
  assert.equal(niv('docs/a.md'), 'bajo');
  assert.equal(clasificar(REGLAS, []).nivel, 'bajo');
});

const prs = fx('prs-ejemplo.json');
for (const p of prs) {
  test(`PR de ejemplo #${p.pr} (${p.titulo}) → ${p.esperado}`, () => {
    const r = clasificar(REGLAS, p.ficheros);
    assert.equal(r.nivel, p.esperado, r.ficheros.map((f) => `${f.nivel} ${f.ruta}`).join('\n'));
  });
}
