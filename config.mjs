// Configuración del revisor: qué repos mira, dónde está su clon local y qué rutas son de riesgo alto, medio o bajo.
// Un solo fichero JSON (ver config.example.json). Ruta: --config, REVISOR_PR_CONFIG o
// ${XDG_CONFIG_HOME:-~/.config}/revisor-pr/config.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function rutaConfig({ arg = null, env = process.env, home = os.homedir() } = {}) {
  if (arg) return arg;
  if (env.REVISOR_PR_CONFIG) return env.REVISOR_PR_CONFIG;
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'revisor-pr', 'config.json');
}

export const expandirHome = (p, home = os.homedir()) => (typeof p === 'string' && (p === '~' || p.startsWith('~/')) ? path.join(home, p.slice(1)) : p);

const listaDeTexto = (x) => x === undefined || (Array.isArray(x) && x.every((s) => typeof s === 'string'));

// Valida y normaliza el objeto leído del JSON. → { repos: { 'owner/name': { ruta, sinCI, planes, alto, medio, bajo, dependabotExcluir } } }
// Lanza con un motivo legible si algo no cuadra: mejor no arrancar que revisar con reglas a medias.
export function normalizarConfig(crudo, { home = os.homedir() } = {}) {
  if (!crudo || typeof crudo !== 'object' || !crudo.repos || typeof crudo.repos !== 'object') throw new Error('la configuración necesita un objeto "repos"');
  const repos = {};
  for (const [nombre, r] of Object.entries(crudo.repos)) {
    if (nombre.startsWith('_')) continue;
    if (!/^[\w.-]+\/[\w.-]+$/.test(nombre)) throw new Error(`repo mal escrito en la configuración: "${nombre}" (owner/name)`);
    if (!r || typeof r !== 'object') throw new Error(`${nombre}: la entrada debe ser un objeto`);
    for (const k of ['alto', 'medio', 'bajo', 'dependabotExcluir']) if (!listaDeTexto(r[k])) throw new Error(`${nombre}: "${k}" debe ser una lista de globs`);
    if (r.ruta !== undefined && typeof r.ruta !== 'string') throw new Error(`${nombre}: "ruta" debe ser texto`);
    if (r.planes !== undefined && typeof r.planes !== 'string') throw new Error(`${nombre}: "planes" debe ser texto`);
    repos[nombre] = {
      ruta: r.ruta ? expandirHome(r.ruta, home) : null,
      sinCI: r.sinCI === true,
      planes: (r.planes ?? 'docs/plans').replace(/\/+$/, ''),
      alto: r.alto ?? [], medio: r.medio ?? [], bajo: r.bajo ?? [],
      dependabotExcluir: r.dependabotExcluir ?? [],
    };
  }
  if (!Object.keys(repos).length) throw new Error('la configuración no tiene ningún repo');
  return { repos };
}

export function leerConfig(ruta, opts = {}) {
  let texto;
  try { texto = fs.readFileSync(ruta, 'utf8'); } catch (e) { throw new Error(`no puedo leer la configuración ${ruta} (${e.code ?? e.message}); copia config.example.json allí o usa --config`); }
  let crudo;
  try { crudo = JSON.parse(texto); } catch (e) { throw new Error(`la configuración ${ruta} no es JSON válido: ${e.message}`); }
  return normalizarConfig(crudo, opts);
}
