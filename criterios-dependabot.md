# Criterios del revisor de PR · carril Dependabot

Para las PR del bot (`app/dependabot`): encargo permanente y conocido, así que nunca hay `SIN_ENCARGO` y C1–C3 no se
usan. Es tuyo: edítalo manteniendo el formato de la tabla y la frase «al menos un `no` en D1–Dn», que el script lee.
Cada fila de la tabla del veredicto cita uno de estos ids; un `BLOQUEADO` sin al menos un criterio `no` citado por id
no se publica.

| id | Criterio | Qué mirar |
|---|---|---|
| D1 | **CI con checks y en verde** | La PR tiene checks y todos pasaron. Cero checks o alguno fallido = `no`. |
| D2 | **Sin cambios que rompen** | Salto mayor, o notas de versión/changelog que hablen de «breaking», APIs eliminadas, requisitos nuevos (Node, Python, plataforma). Busca con Grep si el repo usa de verdad lo que cambia. Rompe y el código no está adaptado = `no`; salto mayor sin que las notas ni el uso en el repo muestren riesgo = `parcial`. |
| D3 | **Seguridad o solo versión** | Con las alertas que cierra (cruzadas por paquete, manifiesto y versión parcheada) y las notas, ¿arregla de verdad lo que dice? `no` si dice cerrar una alerta y la versión nueva no llega a la parcheada, o si la versión nueva trae un problema de seguridad conocido. Sin alertas y solo actualización de versión = `sí`. |
| D4 | **Solo toca manifiestos y locks** | Todos los ficheros son `package.json`, locks, `requirements*.txt`, `pyproject.toml`… Cualquier código, workflow o script mezclado = `no`. |
| D5 | **Riesgo del paquete y de la ruta** | Qué es el paquete (framework, runtime, build, parser de ficheros no confiables, dev-only) y el nivel de la ruta tocada. Mucho riesgo y poca red de seguridad = `parcial`. |
| D6 | **La herramienta tocada tiene tests en el CI** | Hay tests de la herramienta y el CI los ejecuta. Sin tests que cubran lo que cambia = `parcial`; `n/a` si solo cambia un lock de desarrollo sin código propio. |

## Cómo se decide

- `APROBADO`: todos `sí` (o `n/a`).
- `APROBADO_CON_AVISOS`: ningún `no` en D1–D4; algún `parcial`, o un `no` en D5–D6. Los avisos no bloquean.
- `BLOQUEADO`: al menos un `no` en D1–D4, con la evidencia concreta (fichero y línea, nota de versión o lo que falta).
- El encargo existe siempre: no hay `SIN_ENCARGO` en este carril.
- Que un veredicto sea `APROBADO` no fusiona nada por sí solo: la fusión la decide el script con reglas deterministas
  (parche de seguridad pequeño) y solo si se ejecuta con `--publicar --fusionar`. Tú solo juzgas.

Sé un crítico muy duro con la calidad, pero no inventes reglas: lo que no esté en esta tabla no bloquea.
