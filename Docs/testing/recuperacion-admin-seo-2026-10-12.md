# Recuperación selectiva de Admin y SEO

Fecha: 12 de octubre de 2026. Rama: `codex/recuperacion-admin-seo`. Base: `706cd3f`.

## Alcance

Se recuperaron únicamente las mejoras prioritarias identificadas en los respaldos:

- Configuración general: borrador local para texto, números, listas y JSON; guardado explícito; validación de valores; errores que conservan el borrador; bloqueo de solicitudes duplicadas. Los booleanos se guardan al accionar el interruptor. El estado del Admin se actualiza con la respuesta confirmada, incluyendo configuraciones nuevas.
- SEO: claves permitidas, normalización de palabras clave, validación de URL y códigos, escritura conjunta mediante upsert y comprobación de errores. Invalidación de caché solo después de guardar. Los identificadores de analíticas conservan su visibilidad privada.
- Metadatos: el layout consume la configuración pública de SEO; mantiene los valores originales si no hay configuración o falla su lectura. Un valor antiguo inválido no anula los demás valores válidos. Se conectan título, descripción, palabras clave, Open Graph, tarjetas sociales y verificaciones de Google/Bing.
- Prueba recuperada del cron de pagos: acceso sin secreto/correcto, fallo del worker y tareas en revisión manual. No se cambia el handler ni se ejecuta el cron de producción.
- Entorno de tipos: `_recuperacion` y `.worktrees` se excluyen de TypeScript para no compilar respaldos como código activo.

Se conservan checkout y pagos actuales, envíos regionales, filtro de configuraciones obsoletas, catálogo/kits/Tesoros/audio/PDF, cabeceras Sanity, favicons, limpieza del worker residual y Analytics existente. No se conectan scripts de seguimiento nuevos ni se incorporan los restantes pendientes de recuperación.

## Entorno local

Node 24.19.0, conforme a `.nvmrc` y engines del proyecto. La primera instalación quedó incompleta por falta de espacio en C:. Se retiraron solo la caché y las dependencias generadas por esta tarea.

La instalación en D: quedó muy lenta y fue interrumpida. Al recuperar 6 GB libres en C:, se completó `npm ci` en la carpeta del proyecto: 1.619 paquetes instalados con Node 24, reutilizando la caché de D:. `node_modules` y `.next` quedan locales en C:, ignorados por Git. La salida enlazada a D: compiló pero falló al resolver React; se retiró el enlace y se repitió el build local. No se modifican las dependencias declaradas ni el lockfile. Las advertencias de peer dependencies de Sanity pertenecen al árbol ya fijado.

El lanzador local `.local-verification/run-node24.ps1` permite repetir `test`, `type-check`, `build` y `lint` con Node 24 sin cambiar la instalación global de Node 26. Ejemplo: `& ./.local-verification/run-node24.ps1 test`.

## Validación

| Verificación | Resultado |
| --- | --- |
| `npm ci` / Node 24.19.0 | Completado: 1.619 paquetes |
| `npm test` | 48 archivos; 350 pruebas aprobadas |
| `npm run type-check` | Aprobado |
| `git diff --check` con CRLF permitido | Aprobado |
| Interacción del editor general | Escribir no guarda; fallo conserva borrador; reintento guarda; JSON inválido se rechaza |
| Interacción de SEO | Fallo conserva título/palabras clave; reintento guarda; respuesta normalizada actualiza el formulario |
| Lint de archivos modificados | Aprobado, sin errores; advertencias existentes de tipos any, variables/hooks y texto JSX |
| `npm run build` | Aprobado; 140 páginas estáticas generadas y rutas dinámicas compiladas |

La primera ejecución de Vitest dentro del sandbox no pudo resolver los archivos (EPERM de realpath): cero pruebas ejecutadas. La repetición con acceso permitido ejecutó la suite completa y pasó. La verificación de tipos pasó dentro del entorno local. La UI se comprobó con los componentes reales en un servidor local y respuestas simuladas; no equivale a guardar en Supabase ni a navegar un Admin autenticado completo.

Evidencias locales ignoradas: `.local-verification/tests.log`, `types.log`, `build.log`, `lint.log` y `admin-seo-ui.png`.

El build conserva advertencias preexistentes de lint, Browserslist desactualizado y tamaño de cadenas en caché webpack. No se actualizaron paquetes para corregirlas fuera de alcance. No se ejecutaron E2E con cuentas reales ni escrituras de prueba en producción.

Las pruebas nuevas comprueban autorización, claves permitidas, normalización, errores sin éxito falso ni invalidación de caché, visibilidad de analíticas, lectura pública y conservación de metadatos predeterminados. Las pruebas del cron usan proveedores y base simulados. Los archivos de verificación local se mantienen ignorados en `.local-verification`.

## Producción: únicamente lectura

Las consultas a Supabase fueron GET/HEAD. No se ejecutaron RPC, migraciones, cron, escrituras, envíos de correo ni pagos.

| Comprobación | Resultado |
| --- | --- |
| Web pública | HTTP 200; conserva el título anterior; sin etiqueta de verificación Google en el HTML observado |
| system_config | Columnas necesarias para SEO visibles; lectura administrativa HTTP 200 |
| Lectura SEO con clave anónima | HTTP 200; claves públicas accesibles, sin exponer identificadores privados de analíticas |
| RPC is_admin | Visible en la descripción de API; no ejecutado |
| payment_effects | HTTP 404, SQLSTATE `42P01`: relación inexistente |
| Cinco RPC de recuperación de pagos | No aparecen en la descripción de API autenticada |
| Columnas de reintentos de checkout | HTTP 400, SQLSTATE `42703`: `orders.checkout_request_id` no existe; no se certifican las otras columnas de la consulta fallida |

Esto confirma una diferencia entre el código desplegado y el esquema de producción. No se puede certificar el funcionamiento del checkout ni de la recuperación de pagos. La disponibilidad del sitio y el estado Ready de Vercel no equivalen a una validación de esos flujos. Conciliar el esquema efectivo y las migraciones antes de una futura publicación, con un trabajo separado y revisión previa.

El informe de lectura sin valores privados está en `.local-verification/production-readonly.json`. No se modificaron las configuraciones de GitHub/Vercel ni se publicaron cambios.

La consulta de terminal `git ls-remote origin refs/heads/main`, ejecutada con acceso de red permitido, también confirmó `706cd3f2bc0377a90a2e35a42abe4401455f4af6`. No se hizo fetch ni push.
