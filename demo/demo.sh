#!/usr/bin/env bash
# Demo de revisor-pr sin red ni cuota: un repo de juguete con cinco PR en un «origin» local, y `gh` y `claude` de
# mentira (demo/falsos/) en el PATH. Lo que se ejecuta de verdad es revisor-pr.mjs: config, clasificación,
# worktree limpio por PR, lectura de la ficha, validación del veredicto contra la tabla, comentario y registro.
# Uso: bash demo/demo.sh
set -euo pipefail

AQUI="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
export HOME="$T/home" XDG_STATE_HOME="$T/estado" GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export TMPDIR="$T/tmp"
# Fechas fijas: los commits (y sus sha) salen iguales en cada ejecución.
export GIT_AUTHOR_DATE="2026-01-01T12:00:00Z" GIT_COMMITTER_DATE="2026-01-01T12:00:00Z"
mkdir -p "$HOME" "$TMPDIR"
export PATH="$AQUI/demo/falsos:$PATH"
export FALSO_GH_DATOS="$T/gh.json" FALSO_GH_LOG="$T/gh.log" FALSO_CLAUDE_INCOHERENTE=11
: > "$FALSO_GH_LOG"
g() { git -c user.name=demo -c user.email=demo@example.com "$@"; }

# --- Repo de juguete: origin desnudo + clon local ------------------------------------
git init -q --bare -b main "$T/origin.git"
git init -q -b main "$T/tienda"
cd "$T/tienda"
git remote add origin "$T/origin.git"
mkdir -p src docs/plans
printf 'export const carrito = [];\n' > src/carrito.js
printf 'export const precio = (x) => x;\n' > src/precio.js
printf '{ "name": "tienda", "dependencies": { "fast-url-kit": "2.0.3" } }\n' > package.json
printf '{ "packages": { "node_modules/fast-url-kit": { "version": "2.0.3" } } }\n' > package-lock.json
printf '# Plan: carrito persistente\n\n1. Guardar el carrito.\n2. Probar la recarga.\n' > docs/plans/carrito.md
printf '# Tienda\n' > README.md
g add -A && g commit -q -m inicio && git push -q origin main

# Cada PR: una rama desde main, un commit y su ref pull/N/head en origin (como hace GitHub).
pr() { # pr N rama "mensaje" fichero contenido [fichero contenido…]
  local n="$1" rama="$2" msg="$3"; shift 3
  git checkout -q -b "$rama" main
  while [ $# -gt 0 ]; do mkdir -p "$(dirname "$1")"; printf '%s\n' "$2" > "$1"; shift 2; done
  g add -A && g commit -q -m "$msg"
  git push -q origin "HEAD:refs/pull/$n/head"
  git checkout -q main
}
pr 7 carrito "carrito persistente" \
  src/carrito.js 'export const carrito = JSON.parse(localStorage.getItem("carrito") ?? "[]");' \
  src/carrito.test.js 'test("sobrevive a la recarga", () => {});' \
  README.md $'# Tienda\n\nEl carrito se guarda en el navegador.'
pr 8 arreglo "arreglo rápido" src/precio.js 'export const precio = (x) => Math.round(x * 100) / 100;'
pr 9 pasarela "conectar pasarela" \
  src/pagos.js $'// pasarela\nconst API_KEY = "demo-no-es-real";' \
  .claude/settings.json '{ "permissions": { "allow": ["Bash"] } }' \
  docs/pagos.md '# Pagos'
pr 10 deps "bump fast-url-kit" \
  package.json '{ "name": "tienda", "dependencies": { "fast-url-kit": "2.0.5" } }' \
  package-lock.json '{ "packages": { "node_modules/fast-url-kit": { "version": "2.0.5" } } }'
pr 11 bucle "recorrer el carrito" src/carrito.js 'export const total = (l) => { let i = 0; while (i < l.length) {} };'

# --- Lo que «GitHub» (el gh de mentira) sabe de esas PR ------------------------------
node - "$T" <<'NODE'
const fs = require('fs'), { execFileSync } = require('child_process');
const T = process.argv[2];
const sha = (n) => execFileSync('git', ['-C', `${T}/origin.git`, 'rev-parse', `refs/pull/${n}/head`], { encoding: 'utf8' }).trim();
const ficheros = (n) => execFileSync('git', ['-C', `${T}/origin.git`, 'diff', '--name-only', `main...refs/pull/${n}/head`], { encoding: 'utf8' })
  .split('\n').filter(Boolean).map((path) => ({ path }));
const ficha = (plan, encargo) => `Plan: ${plan}\nEncargo: ${encargo}\nBien: lo que pide el encargo, con test\nMal: romper el precio\nNo tocar: src/precio.js\nEvidencia: npm test (12/12)`;
const verde = [{ __typename: 'CheckRun', name: 'test', status: 'COMPLETED', conclusion: 'SUCCESS' }];
const pr = (n, titulo, body, autor = 'ana') => ({ number: n, title: titulo, author: { login: autor }, body, headRefOid: sha(n),
  headRefName: `rama-${n}`, baseRefName: 'main', statusCheckRollup: verde, state: 'OPEN', url: `https://github.com/acme/tienda/pull/${n}`,
  files: ficheros(n), comments: [] });
const datos = {
  login: 'revisor-bot',
  prs: { 'acme/tienda': [
    pr(7, 'Carrito persistente', `Guarda el carrito.\n\n${ficha('carrito', '«que el carrito no se vacíe al recargar»')}`),
    pr(8, 'Arreglo rápido', 'Redondeo del precio.'),
    pr(9, 'Conectar la pasarela de pago', ficha('sin plan', '«conecta la pasarela»')),
    pr(10, 'build(deps): bump fast-url-kit from 2.0.3 to 2.0.5', 'Bumps [fast-url-kit](https://example.com/fast-url-kit) from 2.0.3 to 2.0.5.', 'app/dependabot'),
    pr(11, 'Total del carrito', ficha('carrito', '«calcula el total»')),
  ] },
  alertas: { 'acme/tienda': [{ number: 3, dependency: { package: { name: 'fast-url-kit', ecosystem: 'npm' }, manifest_path: 'package-lock.json' },
    security_advisory: { severity: 'high' }, security_vulnerability: { first_patched_version: { identifier: '2.0.5' }, vulnerable_version_range: '< 2.0.5' } }] },
};
fs.writeFileSync(`${T}/gh.json`, JSON.stringify(datos));
NODE

cat > "$T/config.json" <<EOF
{ "repos": { "acme/tienda": {
  "ruta": "$T/tienda",
  "alto": ["**/.env*", ".claude/**", "**/settings*.json"],
  "medio": [".github/**"],
  "bajo": ["docs/**", "**/*.md"]
} } }
EOF

ejecutar() { # muestra la orden y su salida, con la ruta temporal sustituida por <T>
  echo "\$ $*" | sed "s|$T/||g"
  local rc=0
  (cd "$AQUI" && "$@") > "$T/salida" 2>&1 || rc=$?
  sed -e "s|$T|<T>|g" "$T/salida" | sed 's/^/  /'
  echo "  (código de salida: $rc)"
  echo
}

echo "== 1. Clasificar por rutas (sin red)"
echo
printf 'src/pagos.js\n.claude/settings.json\ndocs/pagos.md\n' > "$T/rutas"
echo "\$ printf 'src/pagos.js\n.claude/settings.json\ndocs/pagos.md\n' | node clasificar.mjs --config config.json --repo acme/tienda --ficheros"
(cd "$AQUI" && node clasificar.mjs --config "$T/config.json" --repo acme/tienda --ficheros < "$T/rutas") \
  | node -e 'const c=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(`  nivel ${c.nivel}, separable ${c.separable}`);for(const f of c.ficheros)console.log(`  ${f.nivel.padEnd(5)} ${f.ruta}  (${f.regla})`)'
echo

echo "== 2. Pasada en seco (el defecto): revisa las cinco PR, no escribe nada en GitHub"
echo
ejecutar node revisor-pr.mjs --config "$T/config.json"
echo "Acciones que habrían escrito en GitHub: $(wc -l < "$FALSO_GH_LOG")"
echo

echo "== 3. Publicar una PR y repetir: el segundo intento ve su propio comentario"
echo
ejecutar node revisor-pr.mjs --config "$T/config.json" --publicar --repo acme/tienda --pr 9
ejecutar node revisor-pr.mjs --config "$T/config.json" --publicar --repo acme/tienda --pr 9
echo "== 4. La PR de Dependabot con --publicar --fusionar: el parche de seguridad pequeño se fusiona"
echo
ejecutar node revisor-pr.mjs --config "$T/config.json" --publicar --fusionar --repo acme/tienda --pr 10

echo "Acciones en GitHub:"
sed 's/^/  /' "$FALSO_GH_LOG"
