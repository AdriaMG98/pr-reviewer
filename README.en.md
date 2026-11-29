# pr-reviewer — review your agents' PRs against what you asked for

[Castellano](README.md) · **English**

> **Status: experimental.** I run it in shadow mode on my own repos: it comments on open
> pull requests and a person decides what gets merged. The interface may still change.

## The problem

Your coding agents (Claude Code, Codex, Hermes…) open more pull requests than you can read
line by line. Generic AI reviewers help, but they judge the code in a vacuum: they don't know
that you asked for "keep the cart after a reload" and **not** "rewrite the payment module",
so a PR that quietly cuts scope, touches what it shouldn't, or claims "verified" without a
trace gets a friendly "LGTM".

And a model's verdict is just text. If it writes "APPROVED" above a table that says the code
leaks a key, nobody notices until it's merged.

## The solution

Every PR carries a short **task card** in its body (six fields), and a script reviews the PR
against that card with `claude -p`, then checks the verdict **in code** before posting it.

```text
Plan: docs/plans/cart.md
Encargo: «keep the cart when the page reloads»
Bien: cart survives a reload; test covers expiry
Mal: losing the cart; touching prices
No tocar: src/payments/**
Evidencia: npm test (42/42)
```

The field names are Spanish (`Encargo` = request, `Bien` = good, `Mal` = bad, `No tocar` =
do not touch, `Evidencia` = evidence). English labels work too: `Plan:`, `Request:`, `Good:`,
`Bad:`, `Do not touch:`, `Evidence:`. `Plan:` needs a value (`no plan` is a value).

For each open PR with green CI and a commit it hasn't reviewed yet, `revisor-pr.mjs`:

1. **Classifies the risk** by the paths it touches (`alto`/`medio`/`bajo` = high/medium/low,
   globs in your config). If it mixes high-risk files with others, it proposes splitting it.
2. Checks out the PR's commit in a **clean temporary worktree** (your clone is not touched).
3. Reads the task card and, if `Plan:` names a file that exists in the repo, points the model at it.
4. Calls `claude -p` with `prompt.md` + `criterios.md` + the diff, **read-only**: only
   `Read`, `Grep` and `Glob`, no Bash, no MCP servers, no settings or hooks from the PR's
   checkout, and reads outside the worktree denied. Title, card and diff go between
   delimiters with a random nonce, as data.
5. **Validates the verdict against its own table**: one row per criterion, and the verdict
   must be the one the table implies (any `no` in C1–C5 → `BLOQUEADO`; a `parcial` → approved
   with warnings…). An inconsistent verdict is recorded as `INVALIDO` and **not posted**.
6. Posts one comment with a hidden marker (`<!-- revisor-pr:v1 sha=… -->`), so the same
   commit is never reviewed twice, and appends a line to `veredictos.jsonl`.

**Dry by default:** without `--publicar` (publish) it prints the comment and writes nothing to
GitHub. That default exists because a manual test run once commented on two PRs nobody had
asked about.

Verdicts: `APROBADO` (approved), `APROBADO_CON_AVISOS` (approved with warnings), `BLOQUEADO`
(blocked), `SIN_ENCARGO` (no task card: C1–C3 can't be judged, but code and secrets still are).

**Dependabot lane.** PRs from Dependabot have a permanent, known task, so they get a fixed card
and their own criteria (`criterios-dependabot.md`, D1–D6): breaking changes, whether the bump
really closes the open security alert, only manifests and lockfiles touched. With
`--publicar --fusionar` (merge) it squash-merges **only** a small security patch: every bump
is a patch (same major.minor), it closes at least one open alert, only manifests/locks, all
checks green, verdict `APROBADO`, no high-risk file, and `--match-head-commit` pins the merge
to the reviewed commit. Nothing else is ever merged.

What it doesn't do: it doesn't fix anything, doesn't run the PR's code, and is not a sandbox
(see [Limits](#limits)).

## How it works

- Node 18+, no npm dependencies. It shells out to `git`, `gh` (logged in to an account that
  can read the repos and comment) and the [Claude Code](https://docs.claude.com/en/docs/claude-code)
  CLI (`claude`, logged in). Each review is **one model call** with a diff of up to 150 KB:
  it uses your Claude plan or API credit.
- `flock` (util-linux) keeps a single run at a time; on macOS, `brew install flock`.
- The code, messages, criteria and comment frame are in Spanish. The summary and evidence the
  model writes follow `REVISOR_PR_IDIOMA` (default `castellano`; set `English`). `criterios.md`
  and `prompt.md` are yours to edit: keep the table format and the line «al menos un `no` en
  C1–C5», which the script reads to know which criteria block.
- The reviewing engine is Claude Code; the PRs can come from any agent. The task card is plain
  text in the PR body, so Codex, Hermes or a person can write it.
- State lives in `${XDG_STATE_HOME:-~/.local/state}/revisor-pr/`: `veredictos.jsonl` (real
  runs), `veredictos-seco.jsonl` (dry runs) and the lock. Two failed attempts on the same commit
  (error, invalid verdict, comment that couldn't be posted) and it stops retrying it
  (`--forzar` skips that).
- Zero checks on a PR is not green (CI hasn't started), unless the repo is marked `sinCI: true`.

## Installation

```bash
git clone https://github.com/AdriaMG98/pr-reviewer ~/.pr-reviewer
cd ~/.pr-reviewer && node --test pruebas/*.test.mjs 2>&1 | grep -E '^# (pass|fail)'
# # pass 59
# # fail 0
```

Configure your repos:

```bash
mkdir -p ~/.config/revisor-pr
cp ~/.pr-reviewer/config.example.json ~/.config/revisor-pr/config.json
```

Edit it: one block per repo (`owner/name`) with `ruta` (path to a local clone; the reviewer
fetches into it and creates temporary worktrees, but never changes your checkout), the
`alto`/`medio`/`bajo` globs (`*`, `**`, `?`, `{a,b}`; per file the most dangerous wins,
anything unmatched is `medio`), `planes` (folder where a bare `Plan: name` is looked up,
default `docs/plans`), `sinCI` and `dependabotExcluir` (manifests outside the Dependabot lane).

Tell your agents to write the card. In `AGENTS.md`, `CLAUDE.md` or your agent's instructions:

```text
Every pull request body ends with this task card, filled in:
Plan: <plan file or "no plan">
Encargo: <what the person asked for, in their words>
Bien: <what done looks like>
Mal: <what must not happen>
No tocar: <paths or areas out of scope>
Evidencia: <tests or checks you actually ran, with results>
```

## Usage

```bash
cd ~/.pr-reviewer
node revisor-pr.mjs --repo you/repo --pr 12               # one PR, dry: prints the comment
node revisor-pr.mjs                                       # every repo in the config, dry
node revisor-pr.mjs --publicar                            # comment on every open PR with green CI
node revisor-pr.mjs --publicar --fusionar                 # same, and merge small Dependabot security patches
node clasificar.mjs --repo you/repo --pr 12               # only the risk classification (JSON)
```

| Option | Purpose |
|---|---|
| `--publicar` | Post the comments. Without `--pr`, on **every** open PR with green CI: that's the timer mode, not a manual test. |
| `--fusionar` | With `--publicar`: merge Dependabot PRs that pass the small-security-patch rule. |
| `--repo R`, `--pr N` | Only that repo / that PR (`--pr` needs `--repo`). A dry `--pr` also reviews merged PRs and ignores CI. |
| `--forzar` | Review even if the commit already has a verdict, and skip the retry cap. |
| `--config F` | Config file (default `REVISOR_PR_CONFIG` or `~/.config/revisor-pr/config.json`). |

### Run it on a timer (optional)

`systemd/` has a user service and timer that run `--publicar` every 10 minutes. They assume the
clone in `~/.pr-reviewer` and the config in `~/.config/revisor-pr/config.json`; adjust `PATH`
if `node` or `claude` live elsewhere.

```bash
mkdir -p ~/.config/systemd/user
cp ~/.pr-reviewer/systemd/revisor-pr.{service,timer} ~/.config/systemd/user/
systemctl --user daemon-reload && systemctl --user enable --now revisor-pr.timer
journalctl --user -u revisor-pr.service -n 50 --no-pager
```

Run it dry by hand on a few PRs before you enable the timer.

## Demo

`bash demo/demo.sh` builds a toy repo with five PRs in a local "origin" and puts **stand-ins**
for `gh` and `claude` on the `PATH` (`demo/falsos/`): the fake `gh` serves the PRs from a JSON
file and logs what would have been written to GitHub; the fake `claude` is **not a model** —
it checks that it was called read-only with the diff delimited, and returns a verdict from
simple rules. Everything else is the real `revisor-pr.mjs`: config, classification, one clean
worktree per PR, task card, verdict validation, comment and log. No network, no quota.

PR #7 has a card; #8 has none; #9 hard-codes a key and touches `.claude/settings.json`; #10 is
a Dependabot security patch; in #11 the stand-in contradicts its own table on purpose. Real
output (`<T>` is the temporary folder):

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

Things to notice: the dry run wrote nothing (`0` actions); #11 was **discarded** because its
verdict didn't match its table; the second `--publicar` on #9 saw its own marker and skipped;
and the merge of #10 happened only with `--fusionar`, pinned to the reviewed commit.

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `REVISOR_PR_CONFIG` | `~/.config/revisor-pr/config.json` | Config file (or `--config`). |
| `REVISOR_PR_MODELO` | `opus` | Model passed to `claude --model` (e.g. `sonnet`). |
| `REVISOR_PR_IDIOMA` | `castellano` | Language of the summary and evidence the model writes. |
| `REVISOR_PR_ESTADO` | `${XDG_STATE_HOME:-~/.local/state}/revisor-pr` | State folder (logs and lock). |
| `REVISOR_PR_RUTA_<NAME>` | `ruta` in the config | Local clone of repo `<owner>/<name>` (`NAME` upper-cased, other characters → `_`). |
| `CLAUDE_BIN` | `claude` on `PATH`, then `~/.local/bin/claude` | Claude Code binary. |

## Tests

`node --test pruebas/*.test.mjs` (or `npm test`) runs 59 tests with no network and no quota:
glob matching and risk levels on example PRs, config validation, task-card parsing (English
labels, `Mal (notes):` that is not `Mal:`, a table inside `Evidencia`), plan paths, verdict
validation against the table (every rule in `criterios.md` and `criterios-dependabot.md`),
comment rendering (escaping, `@` mentions and remote images neutralized, size caps), the
read-only `claude` arguments, semver and the Dependabot merge rule, and the whole demo end to end.

## Verify the install

None of these calls the model or writes to GitHub.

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

The third command uses the example config as is (with its rules, `.github/**` is `medio`); to try
yours, drop `--config config.example.json` and put a repo you listed in `--repo`.

**What this does not test:** neither the demo nor the tests call a real `claude -p` or `gh`. Both
use the doubles in `demo/falsos/` (the fake `claude` is not a model: it applies fixed rules), so they
check everything `revisor-pr.mjs` does around the model, but not the model's answer or your GitHub
session. The first real test is reviewing one PR dry
(`node revisor-pr.mjs --repo you/repo --pr N`): that one does call the model (one call) and still
writes nothing to GitHub.

Rather have your agent install it? A step-by-step guide for Claude Code, Codex and other agents is coming soon at [adriamartinez.es](https://adriamartinez.es).

## Limits

- **No OS sandbox.** The model session has only `Read`/`Grep`/`Glob`, reads outside the
  worktree are denied by permission rules (`/home`, `/Users`, `/etc`, `/root`… except the temp
  folder), and there are no MCP servers or project settings. That's permission rules, not
  isolation.
- **Prompt injection can still sway a verdict.** The PR's text goes in as delimited data and the
  verdict must match its table, but a clever diff can talk a model into a wrong table. That's
  why this is a reviewer and not a merger.
- The checkout's `CLAUDE.md` may still be loaded by the CLI (`CLAUDE_CODE_DISABLE_CLAUDE_MDS`
  is set, but its effect isn't verified). Treat it as untrusted input like the diff.
- Diffs over 150 KB are cut; the model is told and can read whole files in the worktree.
- One model call per reviewed commit: on a busy repo with a 10-minute timer, that adds up.

## Uninstall

Disable the timer if you enabled it
(`systemctl --user disable --now revisor-pr.timer`, then remove the two files from
`~/.config/systemd/user/`), and delete the clone, the config and the state:
`rm -r ~/.pr-reviewer ~/.config/revisor-pr ~/.local/state/revisor-pr`. Comments already posted
stay on the PRs.

## License

MIT. See [LICENSE](LICENSE). Made by Adrià Martínez.
