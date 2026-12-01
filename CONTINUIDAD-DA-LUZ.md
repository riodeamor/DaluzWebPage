# Continuidad de Da Luz

Abrí la rama codex/continuidad-carrito-checkout para continuar. Parte de la última base de producción registrada, 977dbb5, y contiene los cambios del carrito y la migración pendiente de pedidos y cupones en 2fd5a50.

## Trabajo recuperable

- codex/respaldo-avances-locales, a56538b. Copia de los avances locales de código, SQL y recursos de marca sobre su base original aa12131. Incluye cambios de fichas de producto, medidas y variantes, configuración de envíos, detalle de envíos en pedidos, métricas, Tesoros, navegación y textos de envío. Compará cada cambio con la rama de continuidad antes de integrarlo. Hay archivos que coinciden con entregas anteriores y otros que divergen.
- codex/entrega-admin-seo-delivered, a2fd83a. Preview de ensayo con cálculo por bulto, pedidos ficticios sin cobro, Avisos y Cupones. Usá esta rama para ensayos aislados.
- codex/continuidad-carrito-checkout. Mini confirmación al agregar un producto, cálculo por código postal con enlace al Correo Argentino, aviso de envío gratis y SQL preparado para usar los cupones existentes.

Para revisar el trabajo local recuperado, compará aa12131..a56538b y contrastá los archivos pertinentes con esta rama y el piloto. Integrá por funcionalidad. Probá la migración de checkout en ensayo y verificá un pedido con cupón y otro sin cupón. La regla del regalo queda por definir. Las credenciales, los respaldos y la configuración de Vercel y Supabase se gestionan fuera de Git.

En la otra computadora, ejecutá git fetch origin y git switch --track origin/codex/continuidad-carrito-checkout. Si ya existe esa rama local, entrá con git switch codex/continuidad-carrito-checkout y actualizala con git pull --ff-only.
