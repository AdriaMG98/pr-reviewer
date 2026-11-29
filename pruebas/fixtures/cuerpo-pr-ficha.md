## Qué cambia

Añade el carrito persistente.

Plan: `docs/plans/carrito.md` (pasos 2 y 3)
Encargo: «que el carrito no se vacíe al recargar la página»
Bien:
- Paso 2: `src/carrito.js` guarda en localStorage
- Paso 3: `src/carrito.test.js` cubre recarga y caducidad
Mal (avisos del revisor, no bloquean): el test de caducidad depende del reloj
No tocar: `src/pagos/**`
Evidencia:
| Prueba | Resultado |
|---|---|
| npm test | 42/42 |
| eslint | sin avisos |
Nivel: **medio**
Tras fusionar: borrar la rama
