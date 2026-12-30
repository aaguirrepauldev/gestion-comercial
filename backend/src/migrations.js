import { freeSlug } from './slug.js';

// Migraciones del esquema. Cada una corre una sola vez y en orden; el número de la última
// aplicada queda en PRAGMA user_version de la base.
//
// Para cambiar tablas, agregá una migración nueva AL FINAL y nunca modifiques una ya publicada.
// Ejemplo:
//   {
//     name: 'productos: código de barras',
//     up: (db) => db.exec('ALTER TABLE products ADD COLUMN barcode TEXT'),
//   },
export const migrations = [
  {
    // Usa IF NOT EXISTS para que las bases creadas antes de tener migraciones la pasen sin cambios.
    name: 'esquema inicial',
    up: (db) =>
      db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        username      TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        name          TEXT NOT NULL,
        role          TEXT NOT NULL CHECK (role IN ('admin','vendedor')),
        modules       TEXT NOT NULL DEFAULT '',
        active        INTEGER NOT NULL DEFAULT 1,
        created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
      );

      CREATE TABLE IF NOT EXISTS products (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        module     TEXT NOT NULL CHECK (module IN ('libreria','avicola')),
        code       TEXT,
        name       TEXT NOT NULL,
        category   TEXT,
        unit       TEXT NOT NULL DEFAULT 'unidad' CHECK (unit IN ('unidad','kg')),
        cost       REAL NOT NULL DEFAULT 0,
        price      REAL NOT NULL,
        stock      REAL NOT NULL DEFAULT 0,
        min_stock  REAL NOT NULL DEFAULT 0,
        active     INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        UNIQUE (module, code)
      );

      CREATE TABLE IF NOT EXISTS cash_sessions (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        module         TEXT NOT NULL CHECK (module IN ('libreria','avicola')),
        status         TEXT NOT NULL DEFAULT 'abierta' CHECK (status IN ('abierta','cerrada')),
        opened_by      INTEGER NOT NULL REFERENCES users(id),
        opened_at      TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        opening_amount REAL NOT NULL DEFAULT 0,
        closed_by      INTEGER REFERENCES users(id),
        closed_at      TEXT,
        expected_cash  REAL,
        counted_cash   REAL,
        difference     REAL,
        notes          TEXT
      );
      -- Solo una caja abierta por módulo
      CREATE UNIQUE INDEX IF NOT EXISTS ux_cash_open ON cash_sessions(module) WHERE status = 'abierta';

      CREATE TABLE IF NOT EXISTS cash_movements (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id  INTEGER NOT NULL REFERENCES cash_sessions(id),
        type        TEXT NOT NULL CHECK (type IN ('ingreso','egreso')),
        amount      REAL NOT NULL,
        description TEXT NOT NULL,
        user_id     INTEGER NOT NULL REFERENCES users(id),
        created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
      );

      CREATE TABLE IF NOT EXISTS sales (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        module         TEXT NOT NULL CHECK (module IN ('libreria','avicola')),
        session_id     INTEGER NOT NULL REFERENCES cash_sessions(id),
        user_id        INTEGER NOT NULL REFERENCES users(id),
        total          REAL NOT NULL,
        payment_method TEXT NOT NULL CHECK (payment_method IN ('efectivo','debito','credito','transferencia')),
        status         TEXT NOT NULL DEFAULT 'completada' CHECK (status IN ('completada','anulada')),
        created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        cancelled_by   INTEGER REFERENCES users(id),
        cancelled_at   TEXT
      );
      CREATE INDEX IF NOT EXISTS ix_sales_module_date ON sales(module, created_at);

      CREATE TABLE IF NOT EXISTS sale_items (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        sale_id      INTEGER NOT NULL REFERENCES sales(id),
        product_id   INTEGER NOT NULL REFERENCES products(id),
        product_name TEXT NOT NULL,
        unit         TEXT NOT NULL,
        qty          REAL NOT NULL,
        unit_price   REAL NOT NULL,
        subtotal     REAL NOT NULL
      );

      CREATE TABLE IF NOT EXISTS stock_movements (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        product_id  INTEGER NOT NULL REFERENCES products(id),
        type        TEXT NOT NULL CHECK (type IN ('inicial','ingreso','egreso','ajuste','venta','anulacion')),
        qty         REAL NOT NULL,
        stock_after REAL NOT NULL,
        note        TEXT,
        sale_id     INTEGER REFERENCES sales(id),
        user_id     INTEGER NOT NULL REFERENCES users(id),
        created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
      );
      `),
  },  {
    // Se incrementa al cambiar la contraseña: los tokens emitidos antes dejan de valer.
    name: 'usuarios: versión de sesión',
    up: (db) => db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0'),
  },
  {
    // Varios negocios (clientes) en la misma base: cada usuario, producto, caja y venta pertenece a uno.
    // Los datos que ya existían pasan al negocio 1, activo y sin vencimiento.
    // Corre con las claves foráneas apagadas porque hay que reconstruir la tabla de productos
    // (el código pasa a ser único por negocio) y agregar columnas con REFERENCES.
    name: 'negocios y suscripciones',
    foreignKeysOff: true,
    up: (db) => {
      db.exec(`
      CREATE TABLE negocios (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        nombre     TEXT NOT NULL,
        modules    TEXT NOT NULL DEFAULT 'libreria,avicola',
        plan       TEXT NOT NULL DEFAULT 'mensual',
        estado     TEXT NOT NULL DEFAULT 'prueba' CHECK (estado IN ('prueba','activo','suspendido')),
        vence_el   TEXT,            -- 'YYYY-MM-DD' inclusive; NULL = sin vencimiento
        contacto   TEXT,            -- teléfono o email del dueño, para cobrar
        notas      TEXT,
        created_at TEXT NOT NULL
      );

      -- Pagos recibidos. Hoy se cargan a mano (transferencia); más adelante un webhook de
      -- Mercado Pago puede insertar acá con metodo = 'mercadopago' y external_id = id del pago.
      CREATE TABLE pagos (
        id            INTEGER PRIMARY KEY AUTOINCREMENT,
        negocio_id    INTEGER NOT NULL REFERENCES negocios(id),
        monto         REAL NOT NULL,
        metodo        TEXT NOT NULL DEFAULT 'transferencia',
        referencia    TEXT,
        external_id   TEXT UNIQUE,
        fecha         TEXT NOT NULL,  -- día en que se recibió el pago
        desde         TEXT,           -- vencimiento anterior
        hasta         TEXT NOT NULL,  -- nuevo vencimiento
        registrado_por INTEGER REFERENCES users(id),
        created_at    TEXT NOT NULL
      );
      CREATE INDEX ix_pagos_negocio ON pagos(negocio_id, id);

      -- negocio_id NULL solo para el superadmin de la plataforma (ver trigger).
      ALTER TABLE users ADD COLUMN negocio_id INTEGER REFERENCES negocios(id);
      ALTER TABLE users ADD COLUMN superadmin INTEGER NOT NULL DEFAULT 0;
      CREATE TRIGGER users_negocio_obligatorio BEFORE INSERT ON users
        WHEN NEW.negocio_id IS NULL AND NEW.superadmin = 0
        BEGIN SELECT RAISE(ABORT, 'users.negocio_id es obligatorio'); END;

      -- DEFAULT 0 no existe en negocios: un INSERT que se olvide del negocio falla por clave foránea.
      ALTER TABLE cash_sessions ADD COLUMN negocio_id INTEGER NOT NULL DEFAULT 0 REFERENCES negocios(id);
      ALTER TABLE sales ADD COLUMN negocio_id INTEGER NOT NULL DEFAULT 0 REFERENCES negocios(id);

      CREATE TABLE products_new (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        negocio_id INTEGER NOT NULL REFERENCES negocios(id),
        module     TEXT NOT NULL CHECK (module IN ('libreria','avicola')),
        code       TEXT,
        name       TEXT NOT NULL,
        category   TEXT,
        unit       TEXT NOT NULL DEFAULT 'unidad' CHECK (unit IN ('unidad','kg')),
        cost       REAL NOT NULL DEFAULT 0,
        price      REAL NOT NULL,
        stock      REAL NOT NULL DEFAULT 0,
        min_stock  REAL NOT NULL DEFAULT 0,
        active     INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        UNIQUE (negocio_id, module, code)
      );
      INSERT INTO products_new (id, negocio_id, module, code, name, category, unit, cost, price, stock, min_stock, active, created_at)
        SELECT id, 1, module, code, name, category, unit, cost, price, stock, min_stock, active, created_at FROM products;
      DROP TABLE products;
      ALTER TABLE products_new RENAME TO products;

      DROP INDEX IF EXISTS ux_cash_open;
      CREATE UNIQUE INDEX ux_cash_open ON cash_sessions(negocio_id, module) WHERE status = 'abierta';
      DROP INDEX IF EXISTS ix_sales_module_date;
      CREATE INDEX ix_sales_negocio_date ON sales(negocio_id, module, created_at);
      CREATE INDEX ix_users_negocio ON users(negocio_id);
      `);

      const hasData = db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0;
      if (hasData) {
        db.prepare(
          "INSERT INTO negocios (id, nombre, modules, estado, vence_el, created_at) VALUES (1, 'Negocio principal', 'libreria,avicola', 'activo', NULL, now_local())"
        ).run();
        db.exec('UPDATE users SET negocio_id = 1; UPDATE cash_sessions SET negocio_id = 1; UPDATE sales SET negocio_id = 1;');
      }
    },
  },
  {
    // Más rubros: el CHECK (module IN ('libreria','avicola')) de productos, cajas y ventas no deja guardar
    // los nuevos. Se reconstruyen las tablas sin ese CHECK; qué rubros existen lo valida la API (MODULES en config.js).
    name: 'rubros sin lista fija en la base',
    foreignKeysOff: true,
    up: (db) => {
      for (const table of ['products', 'cash_sessions', 'sales']) {
        const { sql } = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
        const sinCheck = sql.replace(/\s*CHECK\s*\(\s*module\s+IN\s*\([^)]*\)\s*\)/i, '');
        if (sinCheck === sql) continue;
        const indexes = db
          .prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL")
          .all(table)
          .map((r) => r.sql);
        const tmp = `${table}_rubros`;
        db.exec(sinCheck.replace(/^CREATE TABLE\s+("?\w+"?)/i, `CREATE TABLE ${tmp}`));
        db.exec(`INSERT INTO ${tmp} SELECT * FROM ${table}; DROP TABLE ${table}; ALTER TABLE ${tmp} RENAME TO ${table};`);
        for (const index of indexes) db.exec(index);
      }
    },
  },
  {
    // El superadmin puede blanquear la contraseña de un usuario: queda una clave temporal y,
    // hasta que el usuario elija una nueva, no puede usar el resto de la app.
    name: 'usuarios: cambiar contraseña al entrar',
    up: (db) => db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0'),
  },
  {
    // Número visible de cajas y ventas: antes se mostraba el id, que es global y lo comparten todos los
    // negocios (la primera caja de un negocio nuevo salía "Caja #2"). Ahora cada negocio y rubro tiene su
    // propia numeración desde 1. Las filas existentes se numeran en el orden en que se crearon.
    name: 'cajas y ventas: número por negocio',
    up: (db) => {
      for (const table of ['cash_sessions', 'sales']) {
        db.exec(`
        ALTER TABLE ${table} ADD COLUMN numero INTEGER;
        UPDATE ${table} SET numero = (
          SELECT n FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY negocio_id, module ORDER BY id) AS n FROM ${table}) r
          WHERE r.id = ${table}.id
        );
        CREATE UNIQUE INDEX ux_${table}_numero ON ${table}(negocio_id, module, numero);
        `);
      }
      // La nota de las anulaciones nombraba la venta por su id.
      db.exec(`
      UPDATE stock_movements
      SET note = 'Anulación venta #' || (SELECT numero FROM sales WHERE sales.id = stock_movements.sale_id)
      WHERE type = 'anulacion' AND sale_id IS NOT NULL AND note = 'Anulación venta #' || sale_id;
      `);
    },
  },
  {
    // Usuarios únicos por negocio: dos negocios pueden tener cada uno su usuario "venta". Para saber a qué
    // negocio se entra, cada uno tiene un código único (slug) que va en su link: tuapp.com/libreria-centro.
    // Los negocios existentes reciben uno a partir de su nombre. La tabla de usuarios se reconstruye para
    // quitar el UNIQUE de username (se copian sus columnas, índices y triggers tal como estén).
    name: 'usuarios únicos por negocio y código de negocio',
    foreignKeysOff: true,
    up: (db) => {
      db.exec('ALTER TABLE negocios ADD COLUMN slug TEXT');
      const taken = new Set();
      for (const { id, nombre } of db.prepare('SELECT id, nombre FROM negocios ORDER BY id').all()) {
        const slug = freeSlug(nombre, (s) => taken.has(s));
        taken.add(slug);
        db.prepare('UPDATE negocios SET slug = ? WHERE id = ?').run(slug, id);
      }
      db.exec(`
      CREATE UNIQUE INDEX ux_negocios_slug ON negocios(slug);
      CREATE TRIGGER negocios_slug_obligatorio BEFORE INSERT ON negocios
        WHEN NEW.slug IS NULL OR NEW.slug = ''
        BEGIN SELECT RAISE(ABORT, 'negocios.slug es obligatorio'); END;
      `);

      const { sql } = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get();
      const sinUnique = sql.replace(/(\busername\s+TEXT\s+NOT\s+NULL)\s+UNIQUE\b/i, '$1');
      if (sinUnique === sql) throw new Error('No se encontró el UNIQUE de users.username');
      const extras = db
        .prepare("SELECT sql FROM sqlite_master WHERE type IN ('index', 'trigger') AND tbl_name = 'users' AND sql IS NOT NULL")
        .all()
        .map((r) => r.sql);
      db.exec(sinUnique.replace(/^CREATE TABLE\s+("?\w+"?)/i, 'CREATE TABLE users_por_negocio'));
      db.exec('INSERT INTO users_por_negocio SELECT * FROM users; DROP TABLE users; ALTER TABLE users_por_negocio RENAME TO users;');
      for (const extra of extras) db.exec(extra);
      db.exec(`
      CREATE UNIQUE INDEX ux_users_negocio_username ON users(negocio_id, username) WHERE negocio_id IS NOT NULL;
      -- Los superadmins no tienen negocio: entre ellos el usuario sigue siendo único.
      CREATE UNIQUE INDEX ux_users_superadmin_username ON users(username) WHERE negocio_id IS NULL;
      `);
    },
  },
  {
    // Productos que se venden sin llevar la cuenta de existencias (p. ej. el pollo en la avícola):
    // no se valida ni se descuenta stock al vender y no aparecen en las alertas de stock bajo.
    name: 'productos: controlar stock opcional',
    up: (db) => db.exec('ALTER TABLE products ADD COLUMN track_stock INTEGER NOT NULL DEFAULT 1'),
  },
  {
    // Ajustes de cada rubro de un negocio. control_stock apagado (el valor por defecto) permite vender
    // cualquier producto sin validar ni descontar existencias.
    name: 'ajustes por rubro: controlar stock',
    up: (db) =>
      db.exec(`
      CREATE TABLE module_settings (
        negocio_id    INTEGER NOT NULL REFERENCES negocios(id) ON DELETE CASCADE,
        module        TEXT NOT NULL,
        control_stock INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (negocio_id, module)
      );
      `),
  },
  {
    // Cuentas del negocio que reciben transferencias (CBU/CVU y alias). Al cobrar con transferencia el
    // vendedor elige en cuál entró la plata; la venta guarda la cuenta y una copia de su nombre, para que
    // el historial no cambie si después se edita o se da de baja la cuenta.
    name: 'cuentas para transferencias y cuenta de cada venta',
    up: (db) =>
      db.exec(`
      CREATE TABLE cuentas_transferencia (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        negocio_id INTEGER NOT NULL REFERENCES negocios(id) ON DELETE CASCADE,
        nombre     TEXT NOT NULL,
        alias      TEXT,
        cbu        TEXT,
        active     INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
      CREATE INDEX ix_cuentas_transferencia_negocio ON cuentas_transferencia(negocio_id);
      ALTER TABLE sales ADD COLUMN cuenta_id INTEGER REFERENCES cuentas_transferencia(id);
      ALTER TABLE sales ADD COLUMN cuenta_nombre TEXT;
      `),
  },
  {
    // Clientes del negocio (compartidos entre sus rubros). Una venta puede llevar un cliente; guarda una
    // copia de su nombre y dirección para que el comprobante no cambie si después se edita el cliente.
    name: 'clientes y cliente de cada venta',
    up: (db) =>
      db.exec(`
      CREATE TABLE clientes (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        negocio_id INTEGER NOT NULL REFERENCES negocios(id) ON DELETE CASCADE,
        nombre     TEXT NOT NULL,
        apellido   TEXT NOT NULL,
        direccion  TEXT,
        telefono   TEXT,
        active     INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
      CREATE INDEX ix_clientes_negocio ON clientes(negocio_id);
      ALTER TABLE sales ADD COLUMN cliente_id INTEGER REFERENCES clientes(id);
      ALTER TABLE sales ADD COLUMN cliente_nombre TEXT;
      ALTER TABLE sales ADD COLUMN cliente_direccion TEXT;
      `),
  },
  {
    // Cambios del medio de pago de una venta ya registrada (solo los hace un admin). Guarda el medio y la
    // cuenta anteriores y nuevos, quién lo cambió y cuándo, para que quede el rastro.
    name: 'historial de cambios de medio de pago',
    up: (db) =>
      db.exec(`
      CREATE TABLE sale_payment_changes (
        id                  INTEGER PRIMARY KEY AUTOINCREMENT,
        sale_id             INTEGER NOT NULL REFERENCES sales(id),
        from_method         TEXT NOT NULL,
        from_cuenta_id      INTEGER,
        from_cuenta_nombre  TEXT,
        to_method           TEXT NOT NULL,
        to_cuenta_id        INTEGER,
        to_cuenta_nombre    TEXT,
        user_id             INTEGER NOT NULL REFERENCES users(id),
        created_at          TEXT NOT NULL
      );
      CREATE INDEX ix_sale_payment_changes_sale ON sale_payment_changes(sale_id);
      `),
  },
  {
    // Cada cliente pertenece a un rubro (los pedidos y productos de una librería y una avícola no se
    // parecen). Los que ya existían van al rubro donde compraron; si compraron en varios se copian a cada
    // uno y sus ventas pasan a la copia de ese rubro. Los que no tienen ventas van al primer rubro del negocio.
    name: 'clientes por rubro',
    up: (db) => {
      db.exec('ALTER TABLE clientes ADD COLUMN module TEXT');
      const firstModule = db.prepare('SELECT modules FROM negocios WHERE id = ?');
      const salesModules = db.prepare(
        'SELECT module, COUNT(*) AS n FROM sales WHERE cliente_id = ? GROUP BY module ORDER BY n DESC, module'
      );
      const setModule = db.prepare('UPDATE clientes SET module = ? WHERE id = ?');
      const copy = db.prepare(
        `INSERT INTO clientes (negocio_id, module, nombre, apellido, direccion, telefono, active, created_at)
         SELECT negocio_id, ?, nombre, apellido, direccion, telefono, active, created_at FROM clientes WHERE id = ?`
      );
      const moveSales = db.prepare('UPDATE sales SET cliente_id = ? WHERE cliente_id = ? AND module = ?');
      for (const c of db.prepare('SELECT id, negocio_id FROM clientes').all()) {
        const mods = salesModules.all(c.id).map((r) => r.module);
        if (mods.length === 0) {
          const negocio = firstModule.get(c.negocio_id);
          mods.push((negocio?.modules ?? '').split(',').filter(Boolean)[0] ?? 'libreria');
        }
        setModule.run(mods[0], c.id);
        for (const m of mods.slice(1)) moveSales.run(copy.run(m, c.id).lastInsertRowid, c.id, m);
      }
      db.exec('CREATE INDEX ix_clientes_negocio_module ON clientes(negocio_id, module)');
    },
  },
  {
    // Permiso que el admin le da a un vendedor para corregir el medio de pago de sus propias ventas.
    name: 'usuarios: permiso para cambiar el medio de pago',
    up: (db) => db.exec('ALTER TABLE users ADD COLUMN puede_cambiar_pago INTEGER NOT NULL DEFAULT 0'),
  },
  {
    // Se saca el switch "Controlar stock" del rubro: las ventas descuentan siempre el stock de los productos
    // que lo controlan, aunque quede en negativo. Sigue la opción por producto (track_stock).
    name: 'ajustes por rubro: sin switch de controlar stock',
    up: (db) => db.exec('DROP TABLE IF EXISTS module_settings'),
  },
  {
    // Presupuestos: el superadmin los habilita por negocio (negocios.presupuestos) y quedan disponibles en
    // todos sus rubros. Cada presupuesto es de un rubro, tiene su propia numeración y un cliente obligatorio
    // (con copia de sus datos). Los ítems guardan nombre y precio del momento en que se emitió.
    // "Vencido" no se guarda: se calcula con vence_el. Al convertirlo en venta queda venta_id.
    name: 'presupuestos',
    up: (db) =>
      db.exec(`
      ALTER TABLE negocios ADD COLUMN presupuestos INTEGER NOT NULL DEFAULT 0;

      CREATE TABLE presupuestos (
        id                INTEGER PRIMARY KEY AUTOINCREMENT,
        negocio_id        INTEGER NOT NULL REFERENCES negocios(id),
        module            TEXT NOT NULL,
        numero            INTEGER NOT NULL,
        cliente_id        INTEGER NOT NULL REFERENCES clientes(id),
        cliente_nombre    TEXT NOT NULL,
        cliente_direccion TEXT,
        cliente_telefono  TEXT,
        fecha             TEXT NOT NULL,  -- 'YYYY-MM-DD'
        vence_el          TEXT NOT NULL,  -- 'YYYY-MM-DD' inclusive
        total             REAL NOT NULL,
        notas             TEXT,
        status            TEXT NOT NULL DEFAULT 'emitido' CHECK (status IN ('emitido','convertido','anulado')),
        user_id           INTEGER NOT NULL REFERENCES users(id),
        sale_id           INTEGER REFERENCES sales(id),
        cancelled_by      INTEGER REFERENCES users(id),
        cancelled_at      TEXT,
        created_at        TEXT NOT NULL
      );
      CREATE UNIQUE INDEX ux_presupuestos_numero ON presupuestos(negocio_id, module, numero);
      CREATE INDEX ix_presupuestos_cliente ON presupuestos(cliente_id);

      CREATE TABLE presupuesto_items (
        id             INTEGER PRIMARY KEY AUTOINCREMENT,
        presupuesto_id INTEGER NOT NULL REFERENCES presupuestos(id),
        product_id     INTEGER NOT NULL REFERENCES products(id),
        product_name   TEXT NOT NULL,
        unit           TEXT NOT NULL,
        qty            REAL NOT NULL,
        unit_price     REAL NOT NULL,
        subtotal       REAL NOT NULL
      );
      CREATE INDEX ix_presupuesto_items ON presupuesto_items(presupuesto_id);
      CREATE UNIQUE INDEX ux_presupuestos_sale ON presupuestos(sale_id) WHERE sale_id IS NOT NULL;
      `),
  },
  {
    // Ventas pendientes de pago: se registra la venta (descuenta stock) y se cobra otro día. Mientras está
    // pendiente no tiene medio de pago, así que se reconstruye la tabla para que payment_method acepte NULL.
    // pago_session_id es la caja en la que entró la plata (la del cobro, que puede no ser la de la venta):
    // el arqueo suma por esa caja. Las ventas existentes se cobraron en su propia caja.
    name: 'ventas pendientes de pago',
    foreignKeysOff: true,
    up: (db) => {
      const { sql } = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'sales'").get();
      const nullable = sql.replace(/(payment_method\s+TEXT)\s+NOT NULL/i, '$1');
      if (nullable !== sql) {
        const indexes = db
          .prepare("SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = 'sales' AND sql IS NOT NULL")
          .all()
          .map((r) => r.sql);
        db.exec(nullable.replace(/^CREATE TABLE\s+("?\w+"?)/i, 'CREATE TABLE sales_pendientes'));
        db.exec('INSERT INTO sales_pendientes SELECT * FROM sales; DROP TABLE sales; ALTER TABLE sales_pendientes RENAME TO sales;');
        for (const index of indexes) db.exec(index);
      }
      db.exec(`
      ALTER TABLE sales ADD COLUMN pago_estado TEXT NOT NULL DEFAULT 'pagada' CHECK (pago_estado IN ('pagada','pendiente'));
      ALTER TABLE sales ADD COLUMN pago_session_id INTEGER REFERENCES cash_sessions(id);
      ALTER TABLE sales ADD COLUMN pagada_at TEXT;
      ALTER TABLE sales ADD COLUMN pagada_por INTEGER REFERENCES users(id);
      UPDATE sales SET pago_session_id = session_id;
      CREATE INDEX ix_sales_pago_session ON sales(pago_session_id);
      CREATE INDEX ix_sales_pendientes ON sales(negocio_id, module) WHERE pago_estado = 'pendiente';
      `);
    },
  },
  {
    // Correcciones de una caja ya cerrada (solo las hace un admin): monto inicial, efectivo contado u
    // observaciones. Guarda el valor anterior y el nuevo, quién lo cambió y cuándo, para que quede el rastro.
    name: 'historial de cambios de cajas cerradas',
    up: (db) =>
      db.exec(`
      CREATE TABLE cash_session_changes (
        id          INTEGER PRIMARY KEY AUTOINCREMENT,
        session_id  INTEGER NOT NULL REFERENCES cash_sessions(id),
        field       TEXT NOT NULL CHECK (field IN ('opening_amount','counted_cash','notes')),
        from_value  TEXT,
        to_value    TEXT,
        user_id     INTEGER NOT NULL REFERENCES users(id),
        created_at  TEXT NOT NULL
      );
      CREATE INDEX ix_cash_session_changes_session ON cash_session_changes(session_id);
      `),
  },
];
