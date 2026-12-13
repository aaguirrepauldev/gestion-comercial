# Gestión Comercial — POC

Control de stock, ventas, cierre de caja y usuarios, para **varios negocios (clientes) en una misma instalación**, con suscripción mensual. Cada negocio elige sus rubros:

- **📚 Librería**: productos por unidad.
- **🐔 Avícola**: pollo, cortes y elaborados por **kg** (hasta 3 decimales), y huevos, alimento balanceado, etc. por unidad.

Cada rubro es un **módulo separado** dentro del negocio: tiene su propio stock, sus ventas y su caja. Los usuarios pueden tener acceso a uno o a ambos.

## Presupuestos

Opcional por negocio: lo habilita el superadmin en **Plataforma → negocio → Editar → Presupuestos**, y aparece la sección **📄 Presupuestos** en todos sus rubros.

- Se arma con productos del rubro, un **cliente obligatorio**, fecha, fecha de vencimiento (+15 días por defecto) y observaciones. Los precios quedan fijos al emitir. Cada rubro tiene su numeración.
- Se imprime en **A4** o se guarda como **PDF** desde el diálogo de impresión (como el comprobante de venta).
- Estados: **vigente**, **vencido** (se calcula con la fecha), **convertido** y **anulado** (solo el admin anula).
- **Convertir en venta** pasa productos y cliente al ticket de Ventas. Si está vigente, la venta respeta los precios del presupuesto; si venció, se cobra a precios actuales. Si después se anula la venta, el presupuesto vuelve a estar emitido.
- No reserva stock ni tiene descuentos (por ahora).

## Clientes y suscripciones

Todos los negocios comparten la misma API y la misma base, pero cada uno ve solo sus datos:

- La tabla `negocios` guarda nombre, rubros, estado (`prueba`, `activo`, `suspendido`) y fecha de vencimiento. Usuarios, productos, cajas y ventas tienen `negocio_id`.
- En cada pedido, `requireAuth` relee el usuario y su negocio de la base y deja `req.negocioId`; todas las consultas filtran por ese id. Un producto, venta o usuario de otro negocio responde 404.
- **Alta**: desde la web (`/registro`) cualquiera crea su negocio con `TRIAL_DAYS` días de prueba (14 por defecto). También se puede dar de alta a mano desde el panel de plataforma.
- **Vencimiento**: hasta `GRACE_DAYS` días después de vencer (3 por defecto) todo sigue funcionando con un aviso. Después el negocio queda en **solo lectura**: puede ver sus datos pero cualquier cambio responde `402`. Un negocio **suspendido** no puede entrar. "Vencido" no se guarda: se calcula con la fecha, así no hace falta ninguna tarea programada.
- **Pago por transferencia**: el cliente ve en **Mi suscripción** los datos de `DATOS_TRANSFERENCIA`. Cuando llega la transferencia, el superadmin la registra en **Plataforma → negocio → Registrar pago**: queda en la tabla `pagos` y el vencimiento se extiende N meses desde el vencimiento actual (o desde hoy si ya había vencido).
- **Superadmin**: un usuario sin negocio que solo ve el panel **Plataforma** (todos los negocios, estado, último pago, última venta, alta manual, suspender, corregir vencimiento) y es el único que descarga la copia completa de la base. Se crea al arrancar si está definida `SUPERADMIN_PASSWORD`.
- **Usuarios y contraseñas olvidadas**: en **Plataforma → negocio → Usuarios** el superadmin ve todos los usuarios del negocio (rol, activo) y puede **blanquear la clave** de cualquiera: se genera una contraseña temporal que se muestra una sola vez, se cierran las sesiones abiertas de ese usuario y, al entrar con la temporal, tiene que elegir una nueva antes de usar la app. Cada blanqueo queda en el log del servidor.
- **Usuarios únicos por negocio**: cada negocio tiene un código único (`libreria-centro`) que se elige al registrarse a partir del nombre, y sus usuarios solo no se repiten dentro de él (dos negocios pueden tener cada uno su `venta`). Se entra desde el link del negocio, `tudominio.com/libreria-centro`, que abre el login con el negocio ya elegido; desde `/login` se pide el código y el navegador lo recuerda. El admin ve su link en **Usuarios** y el superadmin puede cambiar el código en **Plataforma → Editar** (el link anterior deja de andar). El superadmin entra sin código. Las palabras que usa la app (`login`, `registro`, `plataforma`, los rubros…) no se pueden usar como código.

Mercado Pago queda para más adelante: la tabla `pagos` ya tiene `metodo` y `external_id`, y `registrarPago()` en `routes/plataforma.js` es la función que llamaría un webhook.

## Stack

| Capa     | Tecnología                                                   |
|----------|--------------------------------------------------------------|
| Frontend | Next.js 16 (App Router, SPA con componentes cliente), React 19 |
| Backend  | Node.js 24 + Express 5, API REST con JWT                      |
| Base     | SQLite embebida (`node:sqlite`, sin dependencias nativas)     |

## Cómo correrlo

Requisitos: Node.js 22.13+ (probado con 24).

```bash
npm run setup     # instala dependencias de raíz, backend y frontend
npm run dev       # API en http://localhost:4000/api · Web en http://localhost:2000
```

La primera vez se crea `backend/data/app.db` con datos de ejemplo. Para volver a empezar: `npm run seed:reset`.

### Tests

`npm test --prefix backend` corre los tests del backend (flujo de caja y ventas, anulaciones, stock y permisos) contra una base temporal, sin tocar `backend/data/app.db`. También corren solos en GitHub en cada PR.

### Producción (servidor en la nube)

Para subirlo a Railway seguí la guía [docs/deploy.md](docs/deploy.md).

En producción corre **un solo servicio**: `npm run build` compila la web como sitio estático (`frontend/out`) y `npm start` levanta la API, que también sirve la web en la misma dirección. Para otro servidor, copiá `backend/.env.example` como `backend/.env` y completalo; `npm start` lo lee solo. Con `NODE_ENV=production` la API no arranca si falta alguna de estas variables:

- `JWT_SECRET`: clave de al menos 32 caracteres para firmar las sesiones.
- `ADMIN_PASSWORD` o `SUPERADMIN_PASSWORD`: solo la primera vez, con la base vacía. Con `ADMIN_PASSWORD` se crea el negocio 1 con su usuario `admin` (sin vencimiento); con solo `SUPERADMIN_PASSWORD` la base arranca sin negocios y se registran desde la web.

Variables de suscripciones (opcionales): `SUPERADMIN_USERNAME` (por defecto `superadmin`), `SUPERADMIN_PASSWORD`, `DATOS_TRANSFERENCIA` (alias/CBU que ve el cliente; `\n` para saltos de línea), `PRECIO_MENSUAL`, `TRIAL_DAYS` (14), `GRACE_DAYS` (3), `SIGNUP_ENABLED` (`false` para cerrar el registro público) y `SIGNUP_MAX_PER_HOUR` (5 registros por IP).

`CORS_ORIGIN` solo hace falta si la web corre en otra dirección que la API. En Railway, además, la API no arranca sin `NODE_ENV=production` ni sin un volumen para la base.

Las contraseñas tienen al menos 8 caracteres, y cambiar la de un usuario cierra sus sesiones abiertas. Los vendedores no ven el costo de los productos.

El login se bloquea por 15 minutos después de 10 intentos fallidos desde la misma IP (`LOGIN_MAX_ATTEMPTS`, `LOGIN_WINDOW_MINUTES`). Si la API está detrás de un proxy, `TRUST_PROXY` (por defecto `1` en producción) hace que se use la IP real del cliente.

### Backups

La API guarda una copia de la base en `backend/data/backups/` al arrancar (si la última tiene más de un día) y después una vez por día, y conserva las últimas 14. Para hacer una copia en el momento: `npm run backup --prefix backend`, o desde la web, en **Plataforma → Descargar copia de la base** (solo superadmin, porque tiene los datos de todos los negocios).

Se configura con variables de entorno: `BACKUP_DIR` (carpeta), `BACKUP_INTERVAL_HOURS` (cada cuántas horas; `0` los desactiva) y `BACKUP_KEEP` (cuántas conservar). Para restaurar, frená la API y reemplazá `backend/data/app.db` por la copia elegida (borrando `app.db-wal` y `app.db-shm`).

En un servidor en la nube conviene que `BACKUP_DIR` apunte a un disco o volumen distinto del de la base, o descargar copias seguido, para no perder ambos a la vez. En Railway hay un solo volumen por servicio, así que descargá la copia desde la web.

### Cambios en la base (migraciones)

El esquema se arma con migraciones en `backend/src/migrations.js`, que corren solas al arrancar la API y quedan registradas en la base (`PRAGMA user_version`). Antes de aplicar una migración sobre una base con datos se guarda una copia `pre-migracion-…db` en la carpeta de backups. Para cambiar una tabla, agregá una migración nueva al final de la lista; nunca modifiques una que ya se haya aplicado.

### Zona horaria

Las fechas (ventas, cajas, movimientos) se guardan en la hora del negocio, no en la del servidor, así "hoy" es el mismo día aunque la API corra en la nube en UTC. Por defecto es `America/Argentina/Buenos_Aires`; se puede cambiar con la variable de entorno `TIME_ZONE` (por ejemplo `TIME_ZONE=America/Argentina/Cordoba`).

### Usuarios de prueba

El negocio de ejemplo tiene el código `demo` (link `http://localhost:4000/demo` con la web compilada). El superadmin entra sin código.

| Usuario      | Contraseña      | Rol        | Módulos            |
|--------------|-----------------|------------|--------------------|
| `admin`      | `admin123`      | admin      | Librería + Avícola |
| `libreria`   | `libreria123`   | vendedor   | Librería           |
| `avicola`    | `avicola123`    | vendedor   | Avícola            |
| `superadmin` | `superadmin123` | superadmin | Panel Plataforma   |

Los tres primeros son del "Negocio de ejemplo", activo por 30 días.

## Funcionalidades

- **Ventas (POS)**: búsqueda de productos, ticket con cantidades editables (decimales para kg), 4 medios de pago, descuenta stock (puede quedar en negativo) y requiere caja abierta. Listado de ventas del día con detalle. Anulación (solo admin, y solo si la caja sigue abierta) que repone stock.
- **Stock**: alta/edición/desactivación de productos, ingresos de mercadería, egresos por merma/vencimiento y ajuste por recuento (todo solo admin; el vendedor ve el stock pero no lo modifica), alerta de stock mínimo e historial de movimientos (kardex). **Importar CSV** (admin): carga masiva del catálogo con plantilla descargable y vista previa que valida cada fila antes de importar; si el código ya existe actualiza los datos del producto sin tocar su stock.
- **Caja**: apertura con monto inicial, ingresos/retiros de efectivo, resumen por medio de pago, cierre con efectivo contado y cálculo de diferencia, historial de cierres con detalle.
- **Cuentas para transferencias** (admin): cuentas del negocio (Mercado Pago, bancos…), cada una con su alias o su CBU/CVU (uno de los dos; del CBU el desplegable muestra los últimos 4 números). Al cobrar con transferencia el vendedor elige en un desplegable la cuenta que recibió la plata; la venta la guarda y se ve en el listado, el comprobante y la caja (transferencias por cuenta). Las cuentas se editan o se dan de baja, no se borran, y las ventas viejas conservan el nombre que tenían. Si el negocio no cargó ninguna, se cobra igual sin elegir.
- **Clientes**: alta, edición, búsqueda y baja de los clientes de cada rubro (nombre, apellido, dirección y teléfono): los de la librería no son los de la avícola. Está en la barra de cada rubro y los carga cualquier usuario con acceso al rubro. En **Ventas** se puede elegir un cliente del rubro para la venta (opcional) o darlo de alta ahí mismo: la venta guarda su nombre y dirección, que salen en el comprobante, el detalle y el listado de ventas, y no cambian si después se edita el cliente.
- **Analíticas de clientes** (Clientes → Analíticas): por período (30 días a todo), cuántos clientes compraron, sus pedidos, lo facturado y cada cuántos días vuelven; medios de pago que usan; productos que más piden; y una tabla por cliente con frecuencia, último pedido, medio de pago preferido y estado (*al día*, *atrasado* si ya tardó más del doble de lo habitual, o *un pedido*). Tocando un cliente se ve su ficha: productos que suele pedir, medios de pago y últimos pedidos. Cuentan solo las ventas completadas con cliente, del rubro.
- **Usuarios** (admin): alta, edición, roles (`admin` / `vendedor`), módulos habilitados, desactivación y cambio de contraseña. Solo los del propio negocio.
- **Mi suscripción** (admin): estado, vencimiento, datos para transferir y pagos registrados.
- **Plataforma** (superadmin): negocios, alta manual, registrar pagos, suspender/reactivar, usuarios de cada negocio y blanqueo de claves, copia de la base.
- **Inicio**: ventas del día, estado de caja, stock bajo, valor del inventario, últimos 7 días y más vendidos.

## Estructura

```
backend/
  src/
    index.js          # app Express y montaje de rutas
    db.js             # esquema SQLite + datos de ejemplo
    auth.js           # JWT, roles y acceso por módulo
    routes/           # auth, users, products, sales, cash, dashboard
frontend/
  app/
    login/            # pantalla de ingreso
    (app)/            # layout autenticado con sidebar
      [module]/       # libreria | avicola → inicio, ventas, stock, caja
      usuarios/
  components/ lib/    # cliente API, auth context, formatos
```

## API

Todas las rutas (salvo login) requieren `Authorization: Bearer <token>`.

```
POST /api/auth/login                     { username, password } → { token, user }
GET  /api/auth/me                        (user.negocio trae estado, vence_el, dias_restantes, solo_lectura)
GET  /api/auth/registro                  → { habilitado, dias_prueba }
POST /api/auth/registro                  { negocio, modules, contacto, name, username, password } → { token, user }
GET|POST /api/users        PUT /api/users/:id                       (admin, de su negocio)
GET  /api/cuentas?all=1    POST /api/cuentas    PUT /api/cuentas/:id   { nombre, alias, cbu, active } (escribir: admin)
GET  /api/modules/:module/clientes?q=&all=1   GET …/clientes/:id   POST …/clientes   PUT …/clientes/:id   { nombre, apellido, direccion, telefono, active }
GET  /api/modules/:module/clientes/analiticas?dias=30|90|180|365|0   GET …/clientes/:id/analiticas?dias=
GET  /api/suscripcion                                               (estado, datos de transferencia, pagos)

/api/plataforma/...                                                 (superadmin)
  GET|POST negocios   GET|PUT negocios/:id
  POST negocios/:id/pagos           { monto, meses | hasta, fecha, referencia }
  PUT  password                     { password }
GET  /api/backup                                                    (superadmin)

/api/modules/:module/...    (:module = libreria | avicola)
  GET  dashboard
  GET  products?q=&low=1&all=1      POST products      PUT products/:id
  POST products/:id/stock           { type: ingreso|egreso|ajuste, qty, note }
  POST products/import              { rows: [{ code, name, category, unit, cost, price, stock, min_stock }], dry_run }
  GET  products/movements?product_id=&limit=
  GET  sales?date=YYYY-MM-DD | ?session_id=      GET sales/:id
  POST sales                        { items: [{ product_id, qty }], payment_method, cuenta_id (con transferencia), cliente_id (opcional) }
  POST sales/:id/cancel                                             (admin)
  GET  cash/current   GET cash/history   GET cash/:id
  POST cash/open { opening_amount }   POST cash/movements { type, amount, description }
  POST cash/close { counted_cash, notes }
```

Como el backend es una API REST independiente con JWT, la futura **app móvil** (p. ej. React Native/Expo) puede consumir exactamente los mismos endpoints.

Con la suscripción vencida, cualquier pedido que no sea `GET` a `/api/users` o `/api/modules/...` responde `402`.

## Próximos pasos sugeridos (fuera del POC)

- Cobro automático con Mercado Pago (suscripciones o link de pago + webhook que llame a `registrarPago`).
- Exportar los datos de un negocio (hoy la copia completa de la base es solo para el superadmin).
- Migrar a PostgreSQL (con Prisma o Drizzle) y TypeScript en ambos lados, cuando haya muchos negocios o más de un servidor.
- Lector de código de barras y balanza para productos por kg.
- Proveedores, compras y costo promedio; listas de precios y descuentos.
- Facturación electrónica (AFIP/ARCA) e impresión de tickets.
- Reportes por período/vendedor y exportación a Excel.
- Refresh tokens, auditoría y tests automatizados.
- App móvil con Expo reutilizando la API.
