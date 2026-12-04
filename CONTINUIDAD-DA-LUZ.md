# Continuidad de Da Luz

Abrí la rama codex/continuidad-carrito-checkout para continuar. Parte de la última base de producción registrada, 977dbb5, y contiene los cambios del carrito y la migración pendiente de pedidos y cupones en 2fd5a50.

## Trabajo recuperable

- codex/respaldo-avances-locales, a56538b. Copia de los avances locales de código, SQL y recursos de marca sobre su base original aa12131. Incluye cambios de fichas de producto, medidas y variantes, configuración de envíos, detalle de envíos en pedidos, métricas, Tesoros, navegación y textos de envío. Compará cada cambio con la rama de continuidad antes de integrarlo. Hay archivos que coinciden con entregas anteriores y otros que divergen.
- codex/entrega-admin-seo-delivered, a2fd83a. Preview de ensayo con cálculo por bulto, pedidos ficticios sin cobro, Avisos y Cupones. Usá esta rama para ensayos aislados.
- codex/continuidad-carrito-checkout. Mini confirmación al agregar un producto, cálculo por código postal con enlace al Correo Argentino, aviso de envío gratis y SQL preparado para usar los cupones existentes.

Para revisar el trabajo local recuperado, compará aa12131..a56538b y contrastá los archivos pertinentes con esta rama y el piloto. Integrá por funcionalidad. Probá la migración de checkout en ensayo y verificá un pedido con cupón y otro sin cupón. La regla del regalo queda por definir. Las credenciales, los respaldos y la configuración de Vercel y Supabase se gestionan fuera de Git.

En la otra computadora, ejecutá git fetch origin y git switch --track origin/codex/continuidad-carrito-checkout. Si ya existe esa rama local, entrá con git switch codex/continuidad-carrito-checkout y actualizala con git pull --ff-only.

## Validación del envío por bulto

El checkout de ensayo guardó un pedido de 20 unidades ficticias con retiro al CP 5000, subtotal de $20.000 y envío de $2.400, sin cobro. Con las tarifas de ensayo, eligió dos cajas grandes de 1.720 g y 1.220 g. El producto ficticio se restauró y los dos tramos mayoristas de ensayo quedaron pausados.

### Referencia de PAQ.AR Clásico

Cotización consultada en MiCorreo para despacho en la sucursal de Río Ceballos y destino Córdoba Capital, CP 5000 a domicilio o sucursal CORDOBA. Valores en ARS, sujetos al tarifario al momento del pago y sin recolección en domicilio.

| Bultos | Domicilio | Sucursal |
| --- | ---: | ---: |
| Una caja mayorista estimada de 36 × 26 × 21 cm, 2.750 g y valor declarado de $20.000 | 13.505 | 8.395 |
| Dos cajas grandes de 20 × 20 × 20 cm, 1.720 g y 1.220 g, con valores declarados de $12.000 y $8.000 | 19.842 | 12.330 |

### Configuración de la caja mayorista

La caja mayorista participa en el cálculo por bulto con 250 g de tara y medidas exteriores estimadas de 36 × 26 × 21 cm. El sistema suma el peso de los productos y compara el costo de las combinaciones según el servicio y el destino.

### Activación del cotizador de MiCorreo

Cargar en el servidor el usuario y contraseña de integración de Correo Argentino y el identificador de cliente de Da Luz mediante las variables MICORREO_API_USER, MICORREO_API_PASSWORD y MICORREO_CUSTOMER_ID. Usar MICORREO_API_ENV=test con credenciales de QA. Conservar DALUZ_PARCEL_DELIVERY=1 y el origen activo de Río Ceballos. La API se usa para cotizar y listar sucursales. El código utiliza un CPA completo para buscar sucursales fuera de los CP prioritarios que ya tienen provincia identificada. El precio a domicilio admite CP de cuatro dígitos. Para un carrito sin medidas, se usa la tarifa regional configurada.

Validar en el entorno de ensayo antes de habilitar credenciales productivas. Usar CP reales de pedidos de Salta, Mendoza, Córdoba Capital y pueblos de Córdoba, Santa Fe y sus localidades, Rosario, San Martín de los Andes, Neuquén, Bariloche, Jujuy, Catamarca y Buenos Aires. Confirmar la disponibilidad de las modalidades y comparar con MiCorreo solo una caja de referencia por destino.

### Carga del piloto para el CP 5000

PAQ.AR Clásico desde Río Ceballos a Córdoba Capital. MiCorreo cotizó estos cortes con un paquete de 16 × 11 × 5 cm y $1.000 de valor declarado. Los límites del Admin están en gramos y el superior queda excluido.

| Desde | Hasta, excluido | Domicilio | Sucursal CORDOBA |
| ---: | ---: | ---: | ---: |
| 0 | 501 | $8.713 | $5.668 |
| 501 | 1001 | $9.041 | $5.754 |
| 1001 | 2001 | $9.921 | $6.165 |
| 2001 | 3001 | $10.219 | $6.352 |
| 3001 | 5001 | $13.505 | $8.395 |

En ensayo, configurar PAQ.AR Clásico con salida Río Ceballos, una zona con CP inicial y final 5000, y dos servicios. Para retiro, MiCorreo muestra la sucursal CORDOBA en Av. Colón 210. La caja mediana de referencia, de 17 × 14 × 11 cm y 310 g, cotizó $8.713 a domicilio y $5.668 a sucursal con $1.000 de valor declarado.

Los importes de referencia corresponden a bultos puntuales. Para habilitar tarifas en el Admin, registrar los límites verificados, el divisor confirmado, el importe por modalidad, la fecha y la referencia del tarifario. El campo superior es excluyente. Con las tarifas confirmadas, repetir en la vista previa las compras de una unidad, seis unidades y veinte unidades, incluida la validación del retiro y el envío gratis a partir de $77.000 netos después del cupón. Verificar también un CP fuera del piloto antes de aprobar la publicación.
