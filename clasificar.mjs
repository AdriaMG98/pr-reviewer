#!/usr/bin/env node
// Clasifica una PR en riesgo bajo/medio/alto según las rutas que toca (globs del repo en la configuración).
// Uso: node clasificar.mjs [--config F] --repo <owner/name> (--pr <n> | --ficheros < rutas)
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rutaConfig, leerConfig } from './config.mjs';

const ORDEN = { bajo: 0, medio: 1, alto: 2 };

function expandirLlaves(g) {
  const m = g.match(/\{([^{}]*)\}/);
  if (!m) return [g];
  return m[1].split(',').flatMap((o) => expandirLlaves(g.slice(0, m.index) + o + g.slice(m.index + m[0].length)));
}

function aRegex(g) {
  let r = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') {
        if (g[i + 2] === '/') { r += '(?:.*/)?'; i += 2; } else { r += '.*'; i += 1; }
      } else r += '[^/]*';
    } else if (c === '?') r += '[^/]';
    else r += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${r}$`);
}

// Globs: `*` (sin /), `**`, `?` y `{a,b}`.
export function casa(glob, ruta) {
  return expandirLlaves(glob).some((g) => aRegex(g).test(ruta));
}

// `reglas`: { alto, medio, bajo } (listas de globs). Por fichero manda el más peligroso; lo que no case = medio.
export function nivelFichero(reglas, ruta) {
  if (!reglas || typeof reglas !== 'object') throw new Error('faltan las reglas de niveles del repo');
  for (const nivel of ['alto', 'medio', 'bajo']) {
    const regla = (reglas[nivel] ?? []).find((g) => casa(g, ruta));
    if (regla) return { ruta, nivel, regla };
  }
  return { ruta, nivel: 'medio', regla: 'por defecto' };
}

// La PR vale lo de su fichero más peligroso; `separable` = mezcla alto con bajo/medio.
export function clasificar(reglas, rutas) {
  const ficheros = rutas.map((r) => nivelFichero(reglas, r));
  const niveles = new Set(ficheros.map((f) => f.nivel));
  const nivel = ficheros.reduce((a, f) => (ORDEN[f.nivel] > ORDEN[a] ? f.nivel : a), 'bajo');
  return { nivel, ficheros, separable: niveles.has('alto') && niveles.size > 1 };
}

function main() {
  const a = process.argv.slice(2);
  const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  const repo = val('--repo');
  if (!repo || !(a.includes('--ficheros') || val('--pr'))) {
    console.error('uso: clasificar.mjs [--config F] --repo <owner/name> (--pr <n> | --ficheros < rutas)');
    process.exit(2);
  }
  let reglas;
  try {
    const cfg = leerConfig(rutaConfig({ arg: val('--config') }));
    reglas = cfg.repos[repo];
    if (!reglas) throw new Error(`el repo ${repo} no está en la configuración`);
  } catch (e) { console.error(e.message); process.exit(2); }
  let rutas;
  if (a.includes('--ficheros')) {
    rutas = readFileSync(0, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
  } else {
    const j = JSON.parse(execFileSync('gh', ['pr', 'view', val('--pr'), '--repo', repo, '--json', 'files'], { encoding: 'utf8' }));
    rutas = j.files.map((f) => f.path);
  }
  console.log(JSON.stringify(clasificar(reglas, rutas), null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
