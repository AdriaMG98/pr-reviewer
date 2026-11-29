// La demo de punta a punta: repo de juguete con cinco PR, `gh` y `claude` de mentira, y revisor-pr.mjs de verdad.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const demo = fileURLToPath(new URL('../demo/demo.sh', import.meta.url));

test('demo/demo.sh: seco no escribe, publicar comenta una vez, inválido no se comenta, fusión solo con --fusionar', () => {
  const r = spawnSync('bash', [demo], { encoding: 'utf8', env: { PATH: process.env.PATH }, timeout: 120_000 });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const o = r.stdout;
  assert.match(o, /nivel alto, separable true/);
  assert.match(o, /acme\/tienda#7 \S+ \(seco: no se publica\)[\s\S]*?\*\*APROBADO\*\*/);
  assert.match(o, /\*\*SIN_ENCARGO\*\*[\s\S]*?Sin ficha de encargo completa/);
  assert.match(o, /\| C5 \| no \| src\/pagos\.js:2/);
  assert.match(o, /Se quedarían en esta PR \(alto\): `\.claude\/settings\.json`/);
  assert.match(o, /acme\/tienda#10: se fusionaría con --publicar --fusionar/);
  assert.match(o, /acme\/tienda#11 \S+: veredicto INVALIDO \(el veredicto APROBADO no coincide con el de la tabla \(BLOQUEADO\)\); no se comenta/);
  assert.match(o, /resumen: 4 revisadas, 0 omitidas, 1 inválidas, 0 con error/);
  assert.match(o, /Acciones que habrían escrito en GitHub: 0/);
  assert.match(o, /✓ acme\/tienda#9 \S+: BLOQUEADO comentado/);
  assert.match(o, /acme\/tienda#9 \S+: ya revisada \(comentario con marcador\)/);
  assert.match(o, /✓ acme\/tienda#10: fusionada \(--squash, --match-head-commit \S+\)/);
  const acciones = o.slice(o.lastIndexOf('Acciones en GitHub:')).trim().split('\n').slice(1);
  assert.equal(acciones.length, 3, acciones.join('\n'));
  assert.match(acciones[0], /^ {2}COMENTARIO acme\/tienda#9: /);
  assert.match(acciones[1], /^ {2}COMENTARIO acme\/tienda#10: /);
  assert.match(acciones[2], /^ {2}FUSION acme\/tienda#10: --repo acme\/tienda --squash --match-head-commit [0-9a-f]{40}$/);
});
