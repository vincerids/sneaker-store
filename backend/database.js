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
    db.get('SELECT COUNT(*) as count FROM users', (err, row) => {
      if (err) {
        console.error('❌ Ошибка проверки количества пользователей:', err.message);
        return;
      }
      if (row.count !== 0) return;

      bcrypt.hash('admin123', 10)
        .then((passwordHash) => {
          db.run(
            'INSERT INTO users (email, password_hash, role) VALUES (?, ?, ?)',
            ['admin@shop.ru', passwordHash, 'admin'],
            (err) => {
              if (err) console.error('❌ Ошибка создания администратора:', err.message);
              else console.log('✅ Администратор admin@shop.ru создан.');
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