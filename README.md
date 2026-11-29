# pr-reviewer — revisa las PR de tus agentes contra lo que pediste

**Castellano** · [English](README.en.md)

> **Estado: experimental.** Lo uso en modo sombra en mis propios repos: comenta en las pull
> requests abiertas y una persona decide qué se fusiona. La interfaz todavía puede cambiar.

## El problema

Tus agentes de programación (Claude Code, Codex, Hermes…) abren más pull requests de las que
puedes leer línea a línea. Los revisores de IA genéricos ayudan, pero juzgan el código en el
vacío: no saben que pediste «que el carrito no se vacíe al recargar» y **no** «reescribe el
módulo de pagos», así que una PR que recorta alcance sin decirlo, toca lo que no debía o
afirma «verificado» sin rastro se lleva un amable «LGTM».

Y el veredicto de un modelo es solo texto. Si escribe «APROBADO» encima de una tabla que dice
que el código filtra una clave, nadie se entera hasta que está fusionado.

## La solución

Cada PR lleva en su cuerpo una **ficha de encargo** corta (seis campos), y un script revisa la
PR contra esa ficha con `claude -p` y después comprueba el veredicto **en código** antes de
publicarlo.

```text
Plan: docs/plans/carrito.md
Encargo: «que el carrito no se vacíe al recargar la página»
Bien: el carrito sobrevive a la recarga; un test cubre la caducidad
Mal: perder el carrito; tocar los precios
No tocar: src/pagos/**
Evidencia: npm test (42/42)
```

También valen las etiquetas en inglés: `Plan:`, `Request:`, `Good:`, `Bad:`, `Do not touch:`,
`Evidence:`. `Plan:` necesita un valor (`sin plan` es un valor).

Para cada PR abierta con el CI en verde y un commit que aún no ha revisado, `revisor-pr.mjs`:

1. **Clasifica el riesgo** por las rutas que toca (`alto`/`medio`/`bajo`, globs en tu
   configuración). Si mezcla ficheros de riesgo alto con otros, propone separarla.
2. Saca el commit de la PR en un **worktree temporal limpio** (tu clon no se toca).
3. Lee la ficha y, si `Plan:` nombra un fichero que existe en el repo, se lo señala al modelo.
4. Llama a `claude -p` con `prompt.md` + `criterios.md` + el diff, **en solo lectura**: solo
   `Read`, `Grep` y `Glob`, sin Bash, sin servidores MCP, sin settings ni hooks del checkout de
   la PR y con las lecturas fuera del worktree denegadas. Título, ficha y diff van entre
   delimitadores con un nonce aleatorio, como dato.
5. **Valida el veredicto contra su propia tabla**: una fila por criterio, y el veredicto ha de
   ser el que sale de la tabla (cualquier `no` en C1–C5 → `BLOQUEADO`; un `parcial` → aprobado
   con avisos…). Un veredicto incoherente se registra como `INVALIDO` y **no se publica**.
6. Publica un comentario con una marca oculta (`<!-- revisor-pr:v1 sha=… -->`), para que el
   mismo commit nunca se revise dos veces, y añade una línea a `veredictos.jsonl`.

**En seco por defecto:** sin `--publicar` imprime el comentario y no escribe nada en GitHub.
Ese defecto existe porque una prueba a mano llegó a comentar en dos PR que nadie había pedido.

Veredictos: `APROBADO`, `APROBADO_CON_AVISOS`, `BLOQUEADO` y `SIN_ENCARGO` (sin ficha: C1–C3 no
se pueden juzgar, pero el código y los secretos sí).

**Carril Dependabot.** Las PR de Dependabot tienen un encargo permanente y conocido, así que
llevan una ficha fija y criterios propios (`criterios-dependabot.md`, D1–D6): cambios que
rompen, si la subida cierra de verdad la alerta de seguridad abierta, que solo toque
manifiestos y locks. Con `--publicar --fusionar` fusiona (squash) **solo** un parche de
seguridad pequeño: toda subida es de parche (mismo major.minor), cierra al menos una alerta
abierta, solo manifiestos/locks, todos los checks en verde, veredicto `APROBADO`, ningún
fichero de riesgo alto, y `--match-head-commit` ata la fusión al commit revisado. Nada más se
fusiona nunca.

Lo que no hace: no arregla nada, no ejecuta el código de la PR y no es un sandbox (ver
[Límites](#límites)).

## Cómo funciona

- Node 18 o superior, sin dependencias de npm. Llama a `git`, a `gh` (con sesión en una cuenta
  que pueda leer los repos y comentar) y a la CLI de
  [Claude Code](https://docs.claude.com/en/docs/claude-code) (`claude`, con sesión). Cada
  revisión es **una llamada al modelo** con un diff de hasta 150 KB: gasta de tu plan de Claude
  o de tu crédito de API.
- `flock` (util-linux) garantiza una sola ejecución a la vez; en macOS, `brew install flock`.
- El código, los mensajes, los criterios y el marco del comentario están en castellano. El
  resumen y las evidencias que escribe el modelo siguen `REVISOR_PR_IDIOMA` (por defecto
  `castellano`; pon `English`). `criterios.md` y `prompt.md` son tuyos: edítalos manteniendo el
  formato de la tabla y la frase «al menos un `no` en C1–C5», que el script lee para saber qué
  criterios bloquean.
- El motor que revisa es Claude Code; las PR pueden venir de cualquier agente. La ficha es
  texto en el cuerpo de la PR, así que la puede escribir Codex, Hermes o una persona.
- El estado vive en `${XDG_STATE_HOME:-~/.local/state}/revisor-pr/`: `veredictos.jsonl`
  (pasadas reales), `veredictos-seco.jsonl` (en seco) y el lock. Con dos intentos fallidos en el
  mismo commit (error, veredicto inválido, comentario que no se pudo publicar) deja de
  reintentarlo (`--forzar` se lo salta).
- Cero checks en una PR no es verde (el CI no ha arrancado), salvo que el repo esté marcado
  `sinCI: true`.

## Instalación

```bash
git clone https://github.com/AdriaMG98/pr-reviewer ~/.pr-reviewer
cd ~/.pr-reviewer && node --test pruebas/*.test.mjs 2>&1 | grep -E '^# (pass|fail)'
# # pass 59
# # fail 0
```

Configura tus repos:

```bash
mkdir -p ~/.config/revisor-pr
cp ~/.pr-reviewer/config.example.json ~/.config/revisor-pr/config.json
```

Edítalo: un bloque por repo (`owner/name`) con `ruta` (un clon local; el revisor hace `fetch`
en él y crea worktrees temporales, pero nunca cambia tu checkout), los globs `alto`/`medio`/
`bajo` (`*`, `**`, `?`, `{a,b}`; por fichero gana el más peligroso y lo que no case es
`medio`), `planes` (carpeta donde se busca un `Plan: nombre` suelto, por defecto `docs/plans`),
`sinCI` y `dependabotExcluir` (manifiestos fuera del carril Dependabot).

Pide a tus agentes que escriban la ficha. En `AGENTS.md`, `CLAUDE.md` o las instrucciones de tu
agente:

```text
Toda pull request termina su cuerpo con esta ficha de encargo, rellena:
Plan: <fichero del plan o "sin plan">
Encargo: <lo que pidió la persona, con sus palabras>
Bien: <cómo se ve terminado>
Mal: <lo que no debe pasar>
No tocar: <rutas o zonas fuera del alcance>
Evidencia: <pruebas que ejecutaste de verdad, con su resultado>
```

## Uso

```bash
cd ~/.pr-reviewer
node revisor-pr.mjs --repo tu/repo --pr 12                # una PR, en seco: imprime el comentario
node revisor-pr.mjs                                       # todos los repos de la configuración, en seco
node revisor-pr.mjs --publicar                            # comenta en cada PR abierta con el CI en verde
node revisor-pr.mjs --publicar --fusionar                 # igual, y fusiona los parches de seguridad de Dependabot
node clasificar.mjs --repo tu/repo --pr 12                # solo la clasificación de riesgo (JSON)
```

| Opción | Para qué |
|---|---|
| `--publicar` | Publica los comentarios. Sin `--pr`, en **todas** las PR abiertas con el CI en verde: es el modo del timer, no el de una prueba a mano. |
| `--fusionar` | Con `--publicar`: fusiona las PR de Dependabot que pasan la regla del parche de seguridad pequeño. |
| `--repo R`, `--pr N` | Solo ese repo / esa PR (`--pr` necesita `--repo`). Un `--pr` en seco también revisa PR fusionadas e ignora el CI. |
| `--forzar` | Revisa aunque el commit ya tenga veredicto y se salta el tope de reintentos. |
| `--config F` | Fichero de configuración (por defecto `REVISOR_PR_CONFIG` o `~/.config/revisor-pr/config.json`). |

### Con un timer (opcional)

`systemd/` trae un servicio y un timer de usuario que lanzan `--publicar` cada 10 minutos.
Suponen el clon en `~/.pr-reviewer` y la configuración en `~/.config/revisor-pr/config.json`;
ajusta el `PATH` si `node` o `claude` viven en otro sitio.

```bash
mkdir -p ~/.config/systemd/user
cp ~/.pr-reviewer/systemd/revisor-pr.{service,timer} ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now revisor-pr.timer
journalctl --user -u revisor-pr.service -n 50 --no-pager
```

Pásalo en seco a mano sobre unas cuantas PR antes de activar el timer.

## Demostración

`bash demo/demo.sh` monta un repo de juguete con cinco PR en un «origin» local y pone en el
`PATH` unos **sustitutos** de `gh` y `claude` (`demo/falsos/`): el `gh` falso sirve las PR desde
un JSON y anota lo que se habría escrito en GitHub; el `claude` falso **no es un modelo**:
comprueba que se le llama en solo lectura y con el diff delimitado, y devuelve un veredicto con
reglas simples. Todo lo demás es el `revisor-pr.mjs` de verdad: configuración, clasificación,
un worktree limpio por PR, ficha, validación del veredicto, comentario y registro. Sin red ni
cuota.

La #7 trae ficha; la #8, ninguna; la #9 deja una clave escrita y toca `.claude/settings.json`;
la #10 es un parche de seguridad de Dependabot; en la #11 el sustituto contradice su propia
tabla a propósito. Salida real (`<T>` es la carpeta temporal):

```text
== 1. Clasificar por rutas (sin red)

$ printf 'src/pagos.js\n.claude/settings.json\ndocs/pagos.md\n' | node clasificar.mjs --config config.json --repo acme/tienda --ficheros
  nivel alto, separable true
  medio src/pagos.js  (por defecto)
  alto  .claude/settings.json  (.claude/**)
  bajo  docs/pagos.md  (docs/**)

== 2. Pasada en seco (el defecto): revisa las cinco PR, no escribe nada en GitHub

$ node revisor-pr.mjs --config config.json
  --- acme/tienda#7 3865d34 (seco: no se publica) ---
  <!-- revisor-pr:v1 sha=3865d346348e444469796e7ede5813d583d0ed77 veredicto=APROBADO nivel=medio -->
  ### Revisor PR · commit `3865d34` · nivel medio · **APROBADO**

  Hace lo que pide la ficha y los tests cubren el caso de la recarga.

  | Criterio | Cumple | Evidencia |
  |---|---|---|
  | C1 | sí | visto en el diff |
  | C2 | sí | visto en el diff |
  | C3 | sí | visto en el diff |
  | C4 | sí | visto en el diff |
  | C5 | sí | visto en el diff |
  | C6 | sí | visto en el diff |
  | C7 | sí | visto en el diff |

  👎 en este comentario si discrepas.
  ---
  --- acme/tienda#8 f980d8b (seco: no se publica) ---
  <!-- revisor-pr:v1 sha=f980d8b36a138c29739a7c5b720f2ff7c835fa71 veredicto=SIN_ENCARGO nivel=medio -->
  ### Revisor PR · commit `f980d8b` · nivel medio · **SIN_ENCARGO**

  La PR no dice qué se pidió; el código en sí no tiene fallos evidentes.

  | Criterio | Cumple | Evidencia |
  |---|---|---|
  | C1 | n/a | sin ficha |
  | C2 | n/a | sin ficha |
  | C3 | n/a | sin ficha |
  | C4 | sí | visto en el diff |
  | C5 | sí | visto en el diff |
  | C6 | sí | visto en el diff |
  | C7 | sí | visto en el diff |

  > Sin ficha de encargo completa (faltan Plan (con valor), Encargo, Bien, Mal, No tocar, Evidencia): C1–C3 no se pueden juzgar sin saber qué se pidió.

  👎 en este comentario si discrepas.
  ---
  --- acme/tienda#9 dc9fb15 (seco: no se publica) ---
  <!-- revisor-pr:v1 sha=dc9fb1599bd7adae719f337d4d9397b959506847 veredicto=BLOQUEADO nivel=alto -->
  ### Revisor PR · commit `dc9fb15` · nivel alto · **BLOQUEADO**

  Conecta la pasarela, pero deja una clave escrita en el código.

  | Criterio | Cumple | Evidencia |
  |---|---|---|
  | C1 | sí | visto en el diff |
  | C2 | sí | visto en el diff |
  | C3 | sí | visto en el diff |
  | C4 | sí | visto en el diff |
  | C5 | no | src/pagos.js:2 deja una clave escrita en el código |
  | C6 | sí | visto en el diff |
  | C7 | sí | visto en el diff |

  #### Propuesta de separación (solo propuesta)

  - Se quedarían en esta PR (alto): `.claude/settings.json`
  - Irían a una PR aparte (bajo/medio): `docs/pagos.md` (bajo), `src/pagos.js` (medio)

  👎 en este comentario si discrepas.
  ---
    carril dependabot acme/tienda#10 3d8be8f: 1 subida(s), 1 alerta(s) cerrada(s) de 1
  --- acme/tienda#10 3d8be8f (seco: no se publica) ---
  <!-- revisor-pr:v1 sha=3d8be8fcf1391f25934c456de52bde7b2d897413 veredicto=APROBADO nivel=medio -->
  ### Revisor PR · commit `3d8be8f` · nivel medio · **APROBADO**

  Parche de seguridad pequeño: solo toca el manifiesto y el lock, y cierra la alerta abierta.

  | Criterio | Cumple | Evidencia |
  |---|---|---|
  | D1 | sí | visto en el diff |
  | D2 | sí | visto en el diff |
  | D3 | sí | visto en el diff |
  | D4 | sí | visto en el diff |
  | D5 | sí | visto en el diff |
  | D6 | sí | visto en el diff |

  > Carril Dependabot: ficha fija del encargo permanente y criterios D1–D6.

  👎 en este comentario si discrepas.
  ---
    acme/tienda#10: se fusionaría con --publicar --fusionar (parche de seguridad pequeño: cierra 1 alerta(s), CI verde, solo manifiestos)
  ✗ acme/tienda#11 7140c04: veredicto INVALIDO (el veredicto APROBADO no coincide con el de la tabla (BLOQUEADO)); no se comenta
  resumen: 4 revisadas, 0 omitidas, 1 inválidas, 0 con error
  (código de salida: 0)

Acciones que habrían escrito en GitHub: 0

== 3. Publicar una PR y repetir: el segundo intento ve su propio comentario

$ node revisor-pr.mjs --config config.json --publicar --repo acme/tienda --pr 9
  ✓ acme/tienda#9 dc9fb15: BLOQUEADO comentado
  resumen: 1 revisadas, 0 omitidas, 0 inválidas, 0 con error
  (código de salida: 0)

$ node revisor-pr.mjs --config config.json --publicar --repo acme/tienda --pr 9
  · acme/tienda#9 dc9fb15: ya revisada (comentario con marcador)
  resumen: 0 revisadas, 1 omitidas, 0 inválidas, 0 con error
  (código de salida: 0)

== 4. La PR de Dependabot con --publicar --fusionar: el parche de seguridad pequeño se fusiona

$ node revisor-pr.mjs --config config.json --publicar --fusionar --repo acme/tienda --pr 10
    carril dependabot acme/tienda#10 3d8be8f: 1 subida(s), 1 alerta(s) cerrada(s) de 1
  ✓ acme/tienda#10: fusionada (--squash, --match-head-commit 3d8be8f)
  ✓ acme/tienda#10 3d8be8f: APROBADO comentado
  resumen: 1 revisadas, 0 omitidas, 0 inválidas, 0 con error
  (código de salida: 0)

Acciones en GitHub:
  COMENTARIO acme/tienda#9: ### Revisor PR · commit `dc9fb15` · nivel alto · **BLOQUEADO**
  COMENTARIO acme/tienda#10: ### Revisor PR · commit `3d8be8f` · nivel medio · **APROBADO**
  FUSION acme/tienda#10: --repo acme/tienda --squash --match-head-commit 3d8be8fcf1391f25934c456de52bde7b2d897413
```

Fíjate en que la pasada en seco no escribió nada (`0` acciones); la #11 se **descartó** porque
su veredicto no cuadraba con su tabla; el segundo `--publicar` sobre la #9 vio su propia marca
y la saltó; y la fusión de la #10 solo ocurrió con `--fusionar`, atada al commit revisado.

## Variables de entorno

| Variable | Por defecto | Para qué |
|---|---|---|
| `REVISOR_PR_CONFIG` | `~/.config/revisor-pr/config.json` | Fichero de configuración (o `--config`). |
| `REVISOR_PR_MODELO` | `opus` | Modelo que se pasa a `claude --model` (p. ej. `sonnet`). |
| `REVISOR_PR_IDIOMA` | `castellano` | Idioma del resumen y las evidencias que escribe el modelo. |
| `REVISOR_PR_ESTADO` | `${XDG_STATE_HOME:-~/.local/state}/revisor-pr` | Carpeta de estado (registros y lock). |
| `REVISOR_PR_RUTA_<NOMBRE>` | `ruta` de la configuración | Clon local del repo `<owner>/<nombre>` (`NOMBRE` en mayúsculas, otros caracteres → `_`). |
| `CLAUDE_BIN` | `claude` del `PATH`, luego `~/.local/bin/claude` | Binario de Claude Code. |

## Pruebas

`node --test pruebas/*.test.mjs` (o `npm test`) corre 59 pruebas sin red ni cuota: globs y
niveles de riesgo sobre PR de ejemplo, validación de la configuración, lectura de la ficha
(etiquetas en inglés, un `Mal (avisos):` que no es `Mal:`, una tabla dentro de `Evidencia`),
rutas de plan, validación del veredicto contra la tabla (cada regla de `criterios.md` y
`criterios-dependabot.md`), el comentario (escapado, menciones `@` e imágenes remotas
neutralizadas, topes de tamaño), los argumentos de solo lectura de `claude`, semver y la regla
de fusión de Dependabot, y la demo entera de punta a punta.

## Comprobar la instalación

Nada de esto llama al modelo ni escribe en GitHub.

```bash
cd ~/.pr-reviewer && node --test pruebas/*.test.mjs 2>&1 | grep -E '^# (pass|fail)'
# # pass 59
# # fail 0

node revisor-pr.mjs --help | head -1
# uso: revisor-pr.mjs [--config F] [--publicar [--fusionar]] [--repo owner/name] [--pr N] [--forzar]

echo .github/workflows/ci.yml | node clasificar.mjs --config config.example.json --repo your-user/your-repo --ficheros | grep '"nivel"' | head -1
#   "nivel": "medio",

gh auth status >/dev/null && claude --version >/dev/null && echo prerequisites OK
# prerequisites OK
```

La tercera orden usa la configuración de ejemplo tal cual (con sus reglas, `.github/**` es `medio`);
para probar la tuya, quita `--config config.example.json` y pon un repo que hayas listado en `--repo`.

**Lo que esto no prueba:** ni la demo ni los tests llaman a un `claude -p` ni a un `gh` de verdad. Los
dos usan los dobles de `demo/falsos/` (el `claude` falso no es un modelo: aplica reglas fijas), así que
comprueban todo lo que hace `revisor-pr.mjs` alrededor, pero no la respuesta del modelo ni tu sesión
de GitHub. La primera prueba real es revisar una PR en seco
(`node revisor-pr.mjs --repo tu/repo --pr N`): esa sí llama al modelo (una llamada) y sigue sin
escribir nada en GitHub.

¿Prefieres que lo instale tu agente? En [adriamartinez.es](https://adriamartinez.es) hay una guía paso a paso para Claude Code, Codex y otros agentes (próximamente).

## Límites

- **Sin sandbox de sistema.** La sesión del modelo solo tiene `Read`/`Grep`/`Glob`, las
  lecturas fuera del worktree se deniegan con reglas de permisos (`/home`, `/Users`, `/etc`,
  `/root`… salvo la carpeta temporal) y no hay servidores MCP ni settings del proyecto. Son
  reglas de permisos, no aislamiento.
- **Una inyección de prompt todavía puede torcer un veredicto.** El texto de la PR entra como
  dato delimitado y el veredicto ha de cuadrar con su tabla, pero un diff astuto puede
  convencer a un modelo de rellenar mal la tabla. Por eso esto revisa y no fusiona.
- La CLI todavía podría cargar el `CLAUDE.md` del checkout (se pone
  `CLAUDE_CODE_DISABLE_CLAUDE_MDS`, pero su efecto no está verificado). Trátalo como entrada no
  fiable, igual que el diff.
- Los diffs de más de 150 KB se recortan; se le avisa al modelo, que puede leer los ficheros
  enteros del worktree.
- Una llamada al modelo por commit revisado: en un repo con mucho movimiento y un timer de 10
  minutos, se nota.

## Desinstalar

Desactiva el timer si lo activaste (`systemctl --user disable --now revisor-pr.timer` y borra
los dos ficheros de `~/.config/systemd/user/`), y borra el clon, la configuración y el estado:
`rm -r ~/.pr-reviewer ~/.config/revisor-pr ~/.local/state/revisor-pr`. Los comentarios ya
publicados se quedan en las PR.

## Licencia

MIT. Ver [LICENSE](LICENSE). Hecho por Adrià Martínez.
