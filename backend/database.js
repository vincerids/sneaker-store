const sqlite3 = require('sqlite3').verbose();
const path = require('path');

// bcryptjs обязателен: пароли хранятся только в виде хеша
const bcrypt = require('bcryptjs');

const dbPath = path.resolve(__dirname, 'shop.db');

// Открываем базу с проверкой ошибки
const db = new sqlite3.Database(dbPath, (err) => {
  if (err) {
    console.error('❌ Ошибка открытия базы данных:', err.message);
    process.exit(1);
  }
  console.log('✅ База данных SQLite успешно открыта.');
});

db.serialize(() => {
  // Включаем режим WAL для параллельного чтения/записи
  db.run('PRAGMA journal_mode=WAL;', (err) => {
    if (err) console.error('⚠️ Не удалось включить режим WAL:', err.message);
  });

  // Создаем таблицу (IF NOT EXISTS защищает от ошибки, если таблица уже есть)
  db.run(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      category TEXT NOT NULL,
      image TEXT NOT NULL
    )
  `, (err) => {
    if (err) {
      console.error('❌ Ошибка создания таблицы products:', err.message);
      return;
    }
    console.log('✅ Таблица products готова.');
  });

  db.exec(`
    BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS categories (
      code TEXT PRIMARY KEY,
      name TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY
    );
    INSERT OR IGNORE INTO categories (code, name)
    SELECT category,
           CASE lower(category) WHEN 'nb' THEN 'New Balance' ELSE category END
    FROM products
    WHERE trim(category) <> ''
      AND NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 1)
    GROUP BY category;
    INSERT OR IGNORE INTO schema_migrations (version) VALUES (1);
    UPDATE categories
    SET name = CASE lower(code)
      WHEN 'adidas' THEN 'Adidas'
      WHEN 'nb' THEN 'New Balance'
      WHEN 'nike' THEN 'Nike'
      WHEN 'puma' THEN 'Puma'
    END
    WHERE lower(code) IN ('adidas', 'nb', 'nike', 'puma')
      AND name = code
      AND NOT EXISTS (SELECT 1 FROM schema_migrations WHERE version = 2);
    INSERT OR IGNORE INTO schema_migrations (version) VALUES (2);
    CREATE TRIGGER IF NOT EXISTS update_product_category_code
    AFTER UPDATE OF code ON categories
    WHEN OLD.code <> NEW.code
    BEGIN
      UPDATE products SET category = NEW.code WHERE category = OLD.code;
    END;
    COMMIT;
  `, (err) => {
    if (err) {
      console.error('❌ Ошибка инициализации категорий:', err.message);
      db.run('ROLLBACK', (rollbackErr) => {
        if (rollbackErr) console.error('❌ Ошибка отмены миграции категорий:', rollbackErr.message);
      });
      return;
    }
    console.log('✅ Таблица categories готова.');

        db.get('SELECT COUNT(*) AS count FROM products', (err, row) => {
      if (err) {
        console.error('❌ Ошибка проверки количества товаров:', err.message);
        return;
      }
      if (row.count > 0) {
        console.log('✅ База уже содержит товары. Начальные товары не загружаются.');
        return;
      }

      db.exec(`
        BEGIN IMMEDIATE;
        INSERT OR IGNORE INTO categories (code, name)
        SELECT code, name
        FROM (
          SELECT 'nike' AS code, 'Nike' AS name
          UNION ALL SELECT 'adidas', 'Adidas'
          UNION ALL SELECT 'puma', 'Puma'
          UNION ALL SELECT 'nb', 'New Balance'
        )
        WHERE NOT EXISTS (SELECT 1 FROM products);
        INSERT INTO products (name, price, category, image)
        SELECT name, price, category, image
        FROM (
          SELECT 'Nike Air Max' AS name, 12000 AS price, 'nike' AS category, 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=400' AS image
          UNION ALL SELECT 'Adidas Ultraboost', 15000, 'adidas', 'https://images.unsplash.com/photo-1608231387042-66d1773070a5?w=400'
          UNION ALL SELECT 'Puma RS-X', 9000, 'puma', 'https://images.unsplash.com/photo-1608231387042-66d1773070a5?w=400'
          UNION ALL SELECT 'New Balance 574', 11000, 'nb', 'https://images.unsplash.com/photo-1539185441755-769473a23570?w=400'
          UNION ALL SELECT 'Nike Dunk Low', 14000, 'nike', 'https://images.unsplash.com/photo-1595950653106-6c9ebd614d3a?w=400'
          UNION ALL SELECT 'Adidas Yeezy', 20000, 'adidas', 'https://images.unsplash.com/photo-1582588678413-dbf45f4823e9?w=400'
        )
        WHERE NOT EXISTS (SELECT 1 FROM products);
        COMMIT;
      `, (seedErr) => {
        if (seedErr) {
          console.error('❌ Ошибка загрузки начальных товаров:', seedErr.message);
          db.run('ROLLBACK', (rollbackErr) => {
            if (rollbackErr) console.error('❌ Ошибка отмены загрузки товаров:', rollbackErr.message);
          });
          return;
        }
        console.log('✅ Начальные товары загружены.');
      });
    });
  });

  // Создаем таблицу пользователей
  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT UNIQUE,
      password_hash TEXT,
      role TEXT DEFAULT 'user',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `, (err) => {
    if (err) {
      console.error('❌ Ошибка создания таблицы users:', err.message);
      return;
    }
    console.log('✅ Таблица users готова.');

    // Миграция для уже существующей таблицы без created_at
    db.all('PRAGMA table_info(users)', [], (err, cols) => {
      if (err) {
        console.error('❌ Ошибка чтения структуры users:', err.message);
        return;
      }
      if (cols.some((c) => c.name === 'created_at')) return;
      // SQLite не допускает CURRENT_TIMESTAMP в ALTER TABLE ... ADD COLUMN, поэтому дефолт без выражения
      db.run("ALTER TABLE users ADD COLUMN created_at TEXT DEFAULT ''", (err) => {
        if (err) console.error('❌ Ошибка добавления created_at:', err.message);
        else console.log('✅ Колонка users.created_at добавлена.');
      });
    });

    // Если пользователей нет, создаем администратора
    const adminEmail = process.env.ADMIN_EMAIL || 'admin@shop.ru';
    const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';
    db.get('SELECT COUNT(*) as count FROM users', (err, row) => {
      if (err) {
        console.error('❌ Ошибка проверки количества пользователей:', err.message);
        return;
      }
      if (row.count !== 0) return;

      bcrypt.hash(adminPassword, 10)
        .then((passwordHash) => {
          db.run(
            'INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)',
            [adminEmail, passwordHash, 'admin'],
            (err) => {
              if (err) console.error('❌ Ошибка создания администратора:', err.message);
              else console.log(`✅ Администратор ${adminEmail} создан.`);
            }
          );
        })
        .catch((e) => console.error('❌ Ошибка хеширования пароля:', e.message));
    });
  });

  // Таблица заказов
  db.run(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      color TEXT NOT NULL,
      size TEXT NOT NULL,
      qty INTEGER NOT NULL,
      price INTEGER NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (product_id) REFERENCES products(id)
    )
  `, (err) => {
    if (err) console.error('❌ Ошибка создания таблицы orders:', err.message);
    else console.log('✅ Таблица orders готова.');
  });

});

module.exports = db;