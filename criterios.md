# Criterios del revisor de PR

Corto y podable: cuando un criterio se convierte en una comprobación determinista (un test, un hook, un check del CI),
sale de aquí. Es tuyo: edítalo para tu equipo, manteniendo el formato de la tabla y la frase «al menos un `no` en
C1–Cn» de abajo, que el script lee. Cada fila de la tabla del veredicto cita uno de estos ids; un `BLOQUEADO` sin al
menos un criterio `no` citado por id no se publica.

| id | Criterio | Qué mirar |
|---|---|---|
| C1 | **Hace lo que se pidió** | Cada cosa de `Encargo:` y `Bien:` está en el diff o tiene evidencia; nada de `Mal:` ocurre. Alcance recortado sin decirlo = `no`. |
| C2 | **No toca lo prohibido** | Nada de `No tocar:` aparece en el diff; tampoco ficheros ajenos al encargo sin explicar. |
| C3 | **La evidencia es real** | `Evidencia:` enlaza o describe pruebas que existen y cubren el caso difícil, no solo el feliz. Afirmar «verificado» sin rastro = `no`. |
| C4 | **El código funciona** | Lógica correcta, errores manejados, sin rutas muertas ni casos rotos evidentes al leerlo; tests nuevos o tocados prueban algo de verdad. |
| C5 | **Sin secretos ni datos personales** | Ni claves, tokens, `.env`, ni datos personales de clientes o usuarios en el diff. |
| C6 | **Coherente con el repo** | Sigue convenciones vecinas, reutiliza lo que ya existe y no duplica reglas o documentación que ya viven en otro sitio. |
| C7 | **Docs y plan al día** | Si cambia comportamiento, el README o el plan lo dicen; si hay plan, refleja el paso. |

## Cómo se decide

- `APROBADO`: todos `sí` (o `n/a`).
- `APROBADO_CON_AVISOS`: ningún `no` en C1–C5; algún `parcial` o un `no` en C6–C7. Los avisos no bloquean.
- `BLOQUEADO`: al menos un `no` en C1–C5, con la evidencia concreta (fichero y línea, o lo que falta).
- Con encargo (ficha completa), C1–C3 nunca van `n/a`: se juzgan.
- `SIN_ENCARGO`: la PR no trae la ficha completa; C1–C3 van `n/a` y el resto se juzga igual. Si algo de C4–C5
  es `no`, es `BLOQUEADO`.

Sé un crítico muy duro con la calidad, pero no inventes reglas: lo que no esté en esta tabla no bloquea.
