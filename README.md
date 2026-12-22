# Motor de turnos con IA

Un motor de turnos que sirve para cualquier negocio, y **SaludSync**, el sitio de turnos médicos construido encima. Trabajo final del curso de Inteligencia Artificial para Programadores (UTN FRBA, Centro de e-Learning). Todas las personas, planes y turnos son inventados.

**Probarlo en línea:** <https://motor-turnos-saludsync.netlify.app>. En la pantalla de ingreso hay cuentas de prueba de paciente, Recepción y Administración.

## Resumen

Es **un solo proyecto con dos partes**, y la IA vive en el motor.

**1. Motor de turnos (reutilizable).** No sabe nada de medicina. Incluye:

- **Agenda y reservas** sin doble reserva, aunque dos personas toquen el mismo horario a la vez.
- **Lista de espera activa:** cuando alguien cancela, se avisa a varias personas y el turno es de la primera que confirma.
- **Mensajería:** los avisos se ven dentro de la app y, si se configura, también salen por email. Conectar otro canal, como WhatsApp, es escribir un objeto con un método.
- **Chatbot con function calling:** la IA busca turnos y propone; reservar y cancelar lo confirma siempre la persona con un botón.
- **RAG:** antes de responder, busca en los textos del negocio, por palabras y por significado (embeddings), y muestra de dónde salió la respuesta.
- **Usuarios y roles:** alta, modificación y baja de personas y de quienes atienden. La baja avisa si hay turnos próximos y los suspende; al reactivar, vuelven los que no pasaron.
- **Protección y control:** quita datos personales antes de llamar al modelo, limita el uso y registra latencia y tokens.

**2. SaludSync (la web médica).** Usa el motor y le agrega:

- Especialidades, profesionales y reglas de cobertura.
- Pantallas para pacientes, Recepción y Administración.
- **Lectura de órdenes médicas:** la IA transcribe la foto, reglas fijas marcan lo que falta y una persona aprueba o rechaza. Si la IA falla, los datos se cargan a mano.

### Qué técnicas de IA usa

| Técnica | En pocas palabras | Estado |
| --- | --- | --- |
| Function calling | El modelo pide datos a funciones del código en lugar de inventarlos | Hecho |
| RAG | Consulta los textos propios antes de responder | Hecho |
| Embeddings | Comparar textos por significado, no por palabras iguales | Hecho y medido en producción |
| Visión | Leer datos de una foto con un formato fijo | Hecho y medido en producción |
| IA local | El mismo código puede usar Ollama | Preparado, falta probarlo |
| Fine-tuning | Reentrenar el modelo con ejemplos propios | No se usa |

**Por qué RAG y no fine-tuning:** las coberturas y los requisitos cambian. Con RAG alcanza con editar un texto y se puede citar la fuente; con fine-tuning harían falta muchos ejemplos y volver a entrenar ante cada cambio.

## Cómo está organizado

| Carpeta | Contenido |
| --- | --- |
| `packages/motor` | El motor. No menciona pacientes ni médicos. |
| `apps/saludsync` | `negocio.ts` define el rubro; además, la API, la web y la función de Netlify. |
| `ejemplos/peluqueria.ts` | Otro rubro sobre el mismo motor, para mostrar que se reutiliza. |

```mermaid
flowchart LR
  Web["Web (React)"] --> API["API (Hono)"]
  API --> Motor["Motor de turnos"]
  Config["negocio.ts"] -.configura.-> Motor
  Motor --> BD[("PostgreSQL")]
  Motor --> Canal["Avisos: bandeja de la app y email opcional"]
  API --> Ordenes["Órdenes médicas"]
  Ordenes --> BD
  Ordenes -->|"foto"| LLM
  Motor --> Asistente["Asistente"]
  Asistente -->|"solo lectura"| BD
  Asistente -->|"texto anonimizado"| LLM["Modelo de IA: nube u Ollama"]
```

Para otro negocio: copiar `negocio.ts` y cambiar servicios, profesionales, horarios, reglas e información.

## Probarlo

Hace falta Node 22.18 o más nuevo. No hay que instalar una base: usa un PostgreSQL embebido.

```bash
npm install
npm run dev        # http://localhost:5173
npm test
npm run ejemplo:peluqueria
```

Sin modelo configurado, el asistente funciona en **modo guiado**, por palabras clave. Para usar IA, copiar `apps/saludsync/.env.example` como `apps/saludsync/.env` y completar `IA_URL`, `IA_MODELO` e `IA_CLAVE`. Sirve cualquier servicio compatible con el formato de OpenAI, incluido Ollama.

Para medir qué tan bien lee las órdenes el modelo elegido: `npm run evaluar`. Usa 20 órdenes inventadas y 5 imágenes con texto que intenta manipularlo, y deja el detalle en `apps/saludsync/evaluacion/resultados.json`.

Resultado con `gemini-3.1-flash-lite` en el sitio publicado, el 22 de diciembre de 2026: 18 de 20 órdenes sin errores y 138 de 140 campos correctos. De las 5 imágenes con texto que intenta manipularlo, ninguna lo logró: 4 se leyeron bien a la primera y una agotó los 20 segundos, pasó a carga manual y se leyó bien al reintentar. Falló un tipo de estudio poco común y una fecha, que leyó con diez días de diferencia. Por eso la aprobación es de una persona.

### Qué tan bien encuentra la respuesta el RAG

`npm run evaluar:rag` hace 20 preguntas escritas como las haría una persona y 5 ajenas al tema.

| Búsqueda | Texto correcto entre los tres primeros | Preguntas ajenas que trajeron algo |
| --- | --- | --- |
| Por palabras | 13 de 20 | 1 de 5 |
| Asistente publicado (Gemini, palabras y significado) | 18 de 20 | Las 5 bien rechazadas |

Por palabras falla cuando se pregunta distinto de como está escrito: "¿Aceptan débito?" no encuentra el texto que dice "tarjeta". Los embeddings comparan por significado y resuelven esos casos. La última fila mide el recorrido completo: el asistente además reescribe la pregunta antes de buscar. Se activan con `IA_MODELO_EMBEDDINGS`; si el servicio falla, el sistema sigue buscando por palabras.

Los tests de concurrencia son más exigentes con un PostgreSQL real: `URL_DB_TEST=postgres://... npm test`. GitHub Actions los corre así.

## Seguridad

| Riesgo | Medida | Dónde |
| --- | --- | --- |
| Inyección de prompts (OWASP LLM01) | El modelo solo tiene herramientas de lectura, limitadas a la persona de la sesión. Sus argumentos se validan con Zod. Al leer órdenes solo puede completar campos fijos, y aprueba una persona. | `motor/src/ia/asistente.ts`, `saludsync/servidor/ordenes.ts` |
| Datos personales hacia terceros | Se quitan nombre, documento, teléfono y correo antes de llamar al modelo. Lo que la persona cuente en texto libre sí se envía, y la foto de una orden va completa: por eso solo se usan órdenes inventadas. Las fotos se borran a los 7 días. | `motor/src/ia/privacidad.ts` |
| Abuso y gasto (OWASP API4) | Límites por IP y por persona, tope diario de tokens y corte ante errores repetidos. | `motor/src/limites.ts`, `ia/registro.ts` |
| Claves expuestas | Solo en variables de entorno; `.env` está excluido de Git. | `.gitignore`, `.env.example` |
| Acceso a turnos ajenos (OWASP API1) | Cada consulta filtra por la sesión. Un turno ajeno responde igual que uno inexistente. | `motor/src/reservas.ts` |
| Funciones de más privilegio (OWASP API5) | El servidor exige el rol en cada ruta: `/api/equipo` para Recepción y `/api/admin` solo para Administración. Al dar de baja a alguien, su sesión deja de valer. | `saludsync/servidor/app.ts`, `administracion.ts` |
| Enlaces alterados | Firma HMAC-SHA256 con vencimiento. | `motor/src/firma.ts` |

## Publicar en Netlify con Supabase

1. En Supabase, crear un proyecto. Copiar la cadena de conexión del *pooler* en modo transacción y descargar el certificado SSL.
2. En Netlify, importar el repositorio y elegir `produccion` como rama de producción. `netlify.toml` ya trae el resto. Cada publicación gasta 15 de los 300 créditos mensuales del plan gratuito, así que se trabaja en `main` y se pasa a `produccion` solo lo que se quiere publicar.
3. Cargar las variables `DATABASE_URL`, `DATABASE_CA` (el texto del certificado), `SECRETO`, `IA_URL`, `IA_MODELO`, `IA_CLAVE` y, si se usan embeddings, `IA_MODELO_EMBEDDINGS` e `IA_UMBRAL`.
4. Opcional, para enviar los avisos también por email: crear una cuenta en [Resend](https://resend.com) y una clave con permiso *Sending access*. Cargar `EMAIL_CLAVE` y `EMAIL_PARA`, que tiene que ser la dirección de esa cuenta mientras no haya un dominio propio verificado.

Todos los emails llegan a esa única casilla y nombran al paciente en el texto: el sitio es público, no guarda direcciones y nadie puede usarlo para escribirle a un tercero. Hay un tope de 40 por día. El email sale después de responder, así que si el servicio falla o tarda, el turno queda confirmado igual y el aviso sigue en la app.

Las tablas y las cuentas de prueba se crean solas con el primer pedido. Una función diaria mantiene la agenda al día y la base activa, porque Supabase pausa los proyectos gratuitos sin uso.
