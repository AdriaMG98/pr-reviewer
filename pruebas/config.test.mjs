import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { rutaConfig, normalizarConfig, leerConfig, expandirHome } from '../config.mjs';

test('rutaConfig: --config, luego REVISOR_PR_CONFIG, luego XDG_CONFIG_HOME o ~/.config', () => {
  assert.equal(rutaConfig({ arg: '/a.json', env: { REVISOR_PR_CONFIG: '/b.json' } }), '/a.json');
  assert.equal(rutaConfig({ env: { REVISOR_PR_CONFIG: '/b.json' } }), '/b.json');
  assert.equal(rutaConfig({ env: { XDG_CONFIG_HOME: '/x' } }), '/x/revisor-pr/config.json');
  assert.equal(rutaConfig({ env: {}, home: '/h' }), '/h/.config/revisor-pr/config.json');
});

test('normalizarConfig: valores por defecto y ~ expandida', () => {
  const c = normalizarConfig({ repos: { 'o/r': { ruta: '~/code/r', alto: ['a/**'] }, _comentario: {} } }, { home: '/h' });
  assert.deepEqual(c.repos['o/r'], { ruta: '/h/code/r', sinCI: false, planes: 'docs/plans', alto: ['a/**'], medio: [], bajo: [], dependabotExcluir: [] });
  assert.deepEqual(Object.keys(c.repos), ['o/r'], 'las claves con _ son comentarios');
  assert.equal(normalizarConfig({ repos: { 'o/r': { planes: 'plans/', sinCI: true } } }).repos['o/r'].planes, 'plans');
  assert.equal(normalizarConfig({ repos: { 'o/r': {} } }).repos['o/r'].ruta, null);
  assert.equal(expandirHome('~', '/h'), '/h');
  assert.equal(expandirHome('/abs', '/h'), '/abs');
});

test('normalizarConfig: rechaza lo que dejaría revisar con reglas a medias', () => {
  assert.throws(() => normalizarConfig(null), /repos/);
  assert.throws(() => normalizarConfig({ repos: {} }), /ningún repo/);
  assert.throws(() => normalizarConfig({ repos: { 'sin-barra': {} } }), /owner\/name/);
  assert.throws(() => normalizarConfig({ repos: { 'o/r': { alto: 'a/**' } } }), /lista de globs/);
  assert.throws(() => normalizarConfig({ repos: { 'o/r': { medio: [1] } } }), /lista de globs/);
  assert.throws(() => normalizarConfig({ repos: { 'o/r': { ruta: 3 } } }), /ruta/);
  assert.throws(() => normalizarConfig({ repos: { 'o/r': null } }), /objeto/);
});

test('leerConfig: fichero ausente, JSON roto y el config.example.json del repo', () => {
  const d = mkdtempSync(path.join(tmpdir(), 'rpr-cfg-'));
  assert.throws(() => leerConfig(path.join(d, 'no.json')), /config.example.json/);
  writeFileSync(path.join(d, 'roto.json'), '{ "repos": ');
  assert.throws(() => leerConfig(path.join(d, 'roto.json')), /no es JSON válido/);
  rmSync(d, { recursive: true, force: true });
  const ej = leerConfig(new URL('../config.example.json', import.meta.url).pathname, { home: '/h' });
  assert.equal(ej.repos['your-user/your-repo'].ruta, '/h/code/your-repo');
  assert.ok(ej.repos['your-user/your-repo'].alto.includes('**/.env*'));
  assert.ok(JSON.parse(readFileSync(new URL('../config.example.json', import.meta.url), 'utf8'))._doc);
});
