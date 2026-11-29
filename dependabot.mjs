// Carril Dependabot del revisor de PR: detección del bot, subidas de versión, cruce con alertas de seguridad y
// regla de fusión de parches pequeños. Todo puro: lo que toca la red (`gh`) llega por parámetro.
import path from 'node:path';
import { casa } from './clasificar.mjs';

const AUTORES = new Set(['app/dependabot', 'dependabot[bot]', 'dependabot']);
export const esDependabot = (login) => AUTORES.has(String(login ?? '').trim().toLowerCase());

// ¿La ruta está fuera del encargo (`dependabotExcluir` del repo en la configuración)?
export const excluida = (globs, ruta) => (globs ?? []).some((g) => casa(g, String(ruta ?? '')));

// `gh api --paginate` concatena una lista JSON por página (`[...][...]`): junta todas.
export function parsearPaginado(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return [];
  try { const o = JSON.parse(t); return Array.isArray(o) ? o : [o]; } catch { /* varias páginas */ }
  const res = [];
  let prof = 0, ini = -1, enCad = false, esc = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (enCad) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') enCad = false; continue; }
    if (c === '"') enCad = true;
    else if (c === '[') { if (prof === 0) ini = i; prof++; }
    else if (c === ']' && prof > 0) { prof--; if (prof === 0) res.push(...JSON.parse(t.slice(ini, i + 1))); }
  }
  return res;
}

// Alertas crudas de la API → { numero, paquete, ecosistema, manifiesto, severidad, parcheada, rango, creada, url }.
export function normalizarAlertas(crudas, excluir = []) {
  const lista = (Array.isArray(crudas) ? crudas : []).flat();
  return lista.filter((a) => a && typeof a === 'object').map((a) => ({
    numero: a.number,
    paquete: a.dependency?.package?.name ?? null,
    ecosistema: a.dependency?.package?.ecosystem ?? null,
    manifiesto: a.dependency?.manifest_path ?? null,
    severidad: a.security_advisory?.severity ?? null,
    parcheada: a.security_vulnerability?.first_patched_version?.identifier ?? null,
    rango: a.security_vulnerability?.vulnerable_version_range ?? null,
    creada: a.created_at ?? null,
    url: a.html_url ?? null,
  })).filter((a) => !excluida(excluir, a.manifiesto));
}

// `ghJson(args)` devuelve el JSON ya leído (lista) o el texto crudo de la salida; ambos valen.
export async function leerAlertas(repo, ghJson, excluir = []) {
  const res = await ghJson(['api', '--paginate', `repos/${repo}/dependabot/alerts?state=open&per_page=100`]);
  return normalizarAlertas(typeof res === 'string' ? parsearPaginado(res) : res, excluir);
}

// --- semver numérico sencillo ----------------------------------------------------

// [major, minor, patch] o null. Ignora `v`, sufijos `+cpu`, `-beta` y `.postN`.
export function versionNum(v) {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(v ?? '').trim());
  return m ? [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)] : null;
}
// Prerrelease (`-beta.1`, `rc1`, `.dev2`) o null. `+build` y `.postN` no cuentan: una post-release es posterior, no previa.
function prerelease(v) {
  const m = /^v?\d+(?:\.\d+){0,2}(.*)$/.exec(String(v ?? '').trim());
  const resto = (m?.[1] ?? '').replace(/\+.*$/, '');
  if (/^[-.]?post/i.test(resto)) return null;
  if (resto.startsWith('-') && resto.length > 1) return resto.slice(1);
  const p = /^\.?((?:a|b|c|rc|alpha|beta|dev|pre|preview)\.?\d*.*)$/i.exec(resto);
  return p ? p[1] : null;
}
// Identificadores de prerrelease: los numéricos van antes que los de letras (semver §11).
function compararPre(x, y) {
  const tx = x.toLowerCase().match(/\d+|[a-z]+/g) ?? [], ty = y.toLowerCase().match(/\d+|[a-z]+/g) ?? [];
  for (let i = 0; i < Math.max(tx.length, ty.length); i++) {
    if (tx[i] === undefined) return -1;
    if (ty[i] === undefined) return 1;
    const nx = /^\d+$/.test(tx[i]), ny = /^\d+$/.test(ty[i]);
    if (nx && ny) { if (Number(tx[i]) !== Number(ty[i])) return Number(tx[i]) < Number(ty[i]) ? -1 : 1; }
    else if (nx !== ny) return nx ? -1 : 1;
    else if (tx[i] !== ty[i]) return tx[i] < ty[i] ? -1 : 1;
  }
  return 0;
}
// -1 | 0 | 1, o null si alguna no se lee. `1.2.4-beta.1 < 1.2.4`.
export function comparar(a, b) {
  const x = versionNum(a), y = versionNum(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  const px = prerelease(a), py = prerelease(b);
  if (px === null && py === null) return 0;
  if (px === null) return 1;
  if (py === null) return -1;
  return compararPre(px, py);
}
// 'parche' (mismo major.minor) | 'menor' | 'mayor' | 'bajada' (la versión nueva es anterior) | '?'.
export function salto(de, a) {
  const x = versionNum(de), y = versionNum(a);
  if (!x || !y) return '?';
  if (comparar(de, a) === 1) return 'bajada';
  if (x[0] !== y[0]) return 'mayor';
  if (x[1] !== y[1]) return 'menor';
  return 'parche';
}

// Subidas de versión de una PR del bot: líneas «Updates `x` from A to B» del cuerpo (una por dependencia, también en
// grupos), «Bumps [x](url) from A to B» (PR de una sola) o, sin nada de eso, el título «Bump x from A to B».
export function parsearSubidas(titulo, cuerpo) {
  const fin = (s) => String(s).replace(/[.,;:)]+$/, '');
  const vistas = new Set(), res = [];
  const meter = (paquete, de, a) => {
    const k = `${paquete}|${de}|${a}`;
    if (vistas.has(k)) return;
    vistas.add(k);
    res.push({ paquete, de, a, salto: salto(de, a) });
  };
  const texto = String(cuerpo ?? '');
  for (const m of texto.matchAll(/^Updates `([^`\n]+)` from (\S+) to (\S+)/gm)) meter(m[1], fin(m[2]), fin(m[3]));
  for (const m of texto.matchAll(/^Bumps (?:\[([^\]\n]+)\]\([^)\n]*\)|`([^`\n]+)`) from (\S+) to (\S+)/gm)) meter(m[1] ?? m[2], fin(m[3]), fin(m[4]));
  if (!res.length) {
    const t = /[Bb]ump(?:s)? `?([^\s`]+)`? from (\S+) to (\S+)/.exec(String(titulo ?? ''));
    if (t) meter(t[1], fin(t[2]), fin(t[3]));
  }
  return res;
}

// --- manifiestos y alertas -------------------------------------------------------

const MANIFIESTO = /(?:^|\/)(?:package(?:-lock)?\.json|requirements[\w.-]*\.txt|pyproject\.toml|poetry\.lock|yarn\.lock|pnpm-lock\.yaml)$/;
export const soloManifiestos = (ficheros) => Array.isArray(ficheros) && ficheros.length > 0 && ficheros.every((f) => MANIFIESTO.test(String(f)));

const FAMILIAS = [/^(?:package(?:-lock)?\.json|yarn\.lock|pnpm-lock\.yaml)$/, /^(?:pyproject\.toml|poetry\.lock)$/];
const dirDe = (p) => path.posix.dirname(String(p));
// ¿Este fichero de la PR es el manifiesto de la alerta o su lock hermano (mismo directorio y familia)?
function mismoManifiesto(fichero, manifiesto) {
  if (fichero === manifiesto) return true;
  if (dirDe(fichero) !== dirDe(manifiesto)) return false;
  const a = path.posix.basename(fichero), b = path.posix.basename(manifiesto);
  return FAMILIAS.some((f) => f.test(a) && f.test(b));
}
// PyPI normaliza `_`, `-` y `.` y no distingue mayúsculas.
const nombrePaquete = (n) => String(n ?? '').toLowerCase().replace(/[-_.]+/g, '-');

// Alertas abiertas que esta PR cierra: el paquete sube, el manifiesto (o su lock) está entre los ficheros y la
// versión nueva alcanza la primera parcheada. Sin versión parcheada conocida no se da por cerrada.
export function alertasQueCierra(subidas, alertas, ficheros) {
  return (alertas ?? []).filter((al) => al.parcheada && (subidas ?? []).some((s) => nombrePaquete(s.paquete) === nombrePaquete(al.paquete)
    && (ficheros ?? []).some((f) => mismoManifiesto(String(f), String(al.manifiesto)))
    && (comparar(al.parcheada, s.a) ?? 1) <= 0));
}

// Regla «parche de seguridad pequeño»: lo único que se fusiona solo (y solo con --publicar --fusionar). { ok, motivo }.
export function fusionableYa({ subidas, cierra, ficheros, nivel, ci, veredicto }) {
  const no = (motivo) => ({ ok: false, motivo });
  if (!subidas?.length) return no('no se pudieron leer las subidas de versión');
  const noParche = subidas.filter((s) => s.salto !== 'parche');
  if (noParche.length) return no(`no todo es parche: ${noParche.map((s) => `${s.paquete} ${s.de}→${s.a} (${s.salto})`).join(', ')}`);
  if (!cierra?.length) return no('no cierra ninguna alerta abierta');
  if (!soloManifiestos(ficheros)) return no('toca ficheros que no son manifiestos ni locks');
  if (!ci?.verde || ci.marca !== 'verde') return no('el CI no tiene checks todos verdes');
  if (veredicto !== 'APROBADO') return no(`el veredicto es ${veredicto ?? 'ninguno'}, no APROBADO`);
  if (nivel === 'alto') return no('algún fichero es de nivel alto');
  return { ok: true, motivo: `parche de seguridad pequeño: cierra ${cierra.length} alerta(s), CI verde, solo manifiestos` };
}

// Ficha fija del encargo permanente (la PR del bot no trae la suya). Mismo formato que la ficha de una PR.
// `excluir`: globs fuera del encargo (dependabotExcluir del repo).
export function fichaDependabot({ subidas = [], cierra = [], excluir = [] } = {}) {
  const lista = subidas.map((s) => `${s.paquete} ${s.de}→${s.a}`).join(', ') || 'sin subidas legibles';
  const alertas = cierra.length ? `cierra ${cierra.map((a) => `#${a.numero} (${a.paquete}, ${a.severidad})`).join(', ')}` : 'no cierra ninguna alerta abierta';
  return [
    'Plan: sin plan (encargo permanente de Dependabot)',
    'Encargo: Atender las PR de Dependabot: subir dependencias y cerrar las alertas de seguridad abiertas sin romper nada (encargo permanente del repo).',
    `Bien: Subir las dependencias (${lista}) sin romper nada; ${alertas}; el CI en verde; solo se tocan manifiestos y locks.`,
    'Mal: Un salto de versión con cambios que rompen sin que el código del repo esté adaptado; subir algo que no cierra su alerta; tocar código o ficheros que no son manifiestos.',
    `No tocar: Las rutas excluidas de Dependabot (${excluir.join(', ') || 'ninguna'}); nada fuera de manifiestos y locks.`,
    'Evidencia: El CI de la propia PR, el cuerpo de la PR del bot (notas de versión) y el cruce con las alertas de Dependabot del repo.',
  ].join('\n');
}
