require('dotenv').config();

const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./database');

const app = express();

// --- КОНФИГУРАЦИЯ ---

// Персональная скидка для корзины: 10%. Цена в заказе считается на сервере.
const DISCOUNT_RATE = 0.1;
const JWT_EXPIRES_IN = '1h';
const BCRYPT_ROUNDS = 10;

// Домены фронтенда через запятую, например: CORS_ORIGINS=http://localhost:5500,https://shop.ru
const allowedOrigins = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

// --- MIDDLEWARE ---

if (allowedOrigins.length === 0) {
  console.warn('⚠️ CORS_ORIGINS не задан: CORS открыт для всех доменов. Не используйте в продакшене.');
}

app.use(cors({
  origin: (origin, callback) => {
    // Запросы без Origin (curl, серверные запросы) и разрешенные домены проходят
    if (!origin || allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    callback(null, false);
  },
  methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

app.use(express.json());

// Проверка JWT из заголовка Authorization: Bearer <token>
function authenticate(req, res, next) {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return res.status(401).json({ error: 'Требуется авторизация.' });
  }
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Токен недействителен или истёк.' });
  }
}

// Доступ только для роли admin (вызывать после authenticate)
function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Доступ только для администратора.' });
  }
  next();
}

// --- ХЕЛПЕРЫ БД (промисы) ---

const dbGet = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
  });

const dbAll = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
  });

const dbRun = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve({ lastID: this.lastID, changes: this.changes });
    });
  });

// --- МАРШРУТЫ ---

// 1. Тестовый маршрут
app.get('/api/hello', (req, res) => {
  res.json({ message: 'Сервер работает, Express рулит!' });
});

// 2. Получение товаров
app.get('/api/products', async (req, res) => {
  try {
    const rows = await dbAll('SELECT * FROM products');
    res.json(rows);
  } catch (err) {
    console.error('Ошибка БД при получении товаров:', err.message);
    res.status(500).json({ error: 'Не удалось загрузить товары.' });
  }
});

// Категории для фильтрации товаров покупателями
app.get('/api/categories', async (req, res) => {
  try {
    const rows = await dbAll('SELECT code, name FROM categories ORDER BY name COLLATE NOCASE');
    res.json(rows);
  } catch (err) {
    console.error('Ошибка БД при получении категорий:', err.message);
    res.status(500).json({ error: 'Не удалось загрузить категории.' });
  }
});

// 3. Получение списка товаров для администратора
app.get('/api/admin/products', authenticate, requireAdmin, async (req, res) => {
  try {
    const rows = await dbAll('SELECT * FROM products ORDER BY id DESC');
    res.json(rows);
  } catch (err) {
    console.error('Ошибка БД при получении товаров для администратора:', err.message);
    res.status(500).json({ error: 'Не удалось загрузить товары.' });
  }
});

// 4. Добавление товара (только администратор)
app.post('/api/admin/products', authenticate, requireAdmin, async (req, res) => {
  const { name, price, category, image } = req.body || {};
  const categoryCode = typeof category === 'string' ? category.trim() : '';

  if (!name || !price || !categoryCode || !image) {
    return res.status(400).json({ error: 'Все поля (name, price, category, image) обязательны.' });
  }
  if (typeof price !== 'number' || price <= 0) {
    return res.status(400).json({ error: 'Цена должна быть положительным числом.' });
  }

  try {
    const categoryRow = await dbGet('SELECT code FROM categories WHERE code = ?', [categoryCode]);
    if (!categoryRow) {
      return res.status(400).json({ error: 'Категория не найдена. Сначала добавьте её в список категорий.' });
    }

    const result = await dbRun(
      'INSERT INTO products (name, price, category, image) VALUES (?, ?, ?, ?)',
      [name, price, categoryCode, image]
    );
    res.status(201).json({ message: 'Товар добавлен!', productId: result.lastID });
  } catch (err) {
    console.error('Ошибка БД при добавлении товара:', err.message);
    res.status(500).json({ error: 'Ошибка сервера при сохранении.' });
  }
});

// 5. Редактирование товара (только администратор)
app.patch('/api/admin/products/:id', authenticate, requireAdmin, async (req, res) => {
  const productId = Number(req.params.id);
  if (!Number.isSafeInteger(productId) || productId <= 0) {
    return res.status(400).json({ error: 'Некорректный ID товара.' });
  }

  const updates = req.body;
  const allowedFields = ['name', 'price', 'category', 'image'];
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    return res.status(400).json({ error: 'Передайте поля товара для обновления.' });
  }

  const fields = Object.keys(updates);
  if (fields.length === 0 || fields.some((field) => !allowedFields.includes(field))) {
    return res.status(400).json({ error: 'Укажите допустимые поля: name, price, category, image.' });
  }

  for (const field of fields) {
    const value = updates[field];
    if (field === 'price') {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
        return res.status(400).json({ error: 'Цена должна быть положительным числом.' });
      }
    } else if (typeof value !== 'string' || !value.trim()) {
      return res.status(400).json({ error: `Поле ${field} должно быть непустой строкой.` });
    } else {
      updates[field] = value.trim();
    }
  }

  const setClause = fields.map((field) => `${field} = ?`).join(', ');
  const values = fields.map((field) => updates[field]);

  try {
    if (fields.includes('category')) {
      const categoryRow = await dbGet('SELECT code FROM categories WHERE code = ?', [updates.category]);
      if (!categoryRow) {
        return res.status(400).json({ error: 'Категория не найдена. Сначала добавьте её в список категорий.' });
      }
    }

    const result = await dbRun(
      `UPDATE products SET ${setClause} WHERE id = ?`,
      [...values, productId]
    );
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Товар не найден.' });
    }
    res.json({ message: 'Товар обновлён.' });
  } catch (err) {
    console.error('Ошибка БД при обновлении товара:', err.message);
    res.status(500).json({ error: 'Не удалось обновить товар.' });
  }
});

// Получение категорий для управления (только администратор)
app.get('/api/admin/categories', authenticate, requireAdmin, async (req, res) => {
  try {
    const rows = await dbAll('SELECT code, name FROM categories ORDER BY name COLLATE NOCASE');
    res.json(rows);
  } catch (err) {
    console.error('Ошибка БД при получении категорий для администратора:', err.message);
    res.status(500).json({ error: 'Не удалось загрузить категории.' });
  }
});

// Добавление категории (только администратор)
app.post('/api/admin/categories', authenticate, requireAdmin, async (req, res) => {
  const { code, name } = req.body || {};
  const categoryCode = typeof code === 'string' ? code.trim().toLowerCase() : '';
  const displayName = typeof name === 'string' ? name.trim() : '';

  if (!/^[a-z0-9_-]+$/.test(categoryCode) || !displayName) {
    return res.status(400).json({ error: 'Укажите код категории (латиница, цифры, дефис или _) и отображаемое название.' });
  }

  try {
    await dbRun(
      'INSERT INTO categories (code, name) VALUES (?, ?)',
      [categoryCode, displayName]
    );
    res.status(201).json({ message: 'Категория добавлена.', code: categoryCode });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT') {
      return res.status(409).json({ error: 'Категория с таким кодом уже существует.' });
    }
    console.error('Ошибка БД при добавлении категории:', err.message);
    res.status(500).json({ error: 'Не удалось добавить категорию.' });
  }
});

// Редактирование категории (только администратор)
app.patch('/api/admin/categories/:code', authenticate, requireAdmin, async (req, res) => {
  const currentCode = req.params.code;
  const updates = req.body;
  const allowedFields = ['code', 'name'];
  if (!updates || typeof updates !== 'object' || Array.isArray(updates)) {
    return res.status(400).json({ error: 'Передайте поля категории для обновления.' });
  }

  const fields = Object.keys(updates);
  if (fields.length === 0 || fields.some((field) => !allowedFields.includes(field))) {
    return res.status(400).json({ error: 'Укажите допустимые поля: code, name.' });
  }

  const valuesByField = {};
  for (const field of fields) {
    const value = typeof updates[field] === 'string' ? updates[field].trim() : '';
    if (!value) {
      return res.status(400).json({ error: `Поле ${field} должно быть непустой строкой.` });
    }
    if (field === 'code' && !/^[a-z0-9_-]+$/i.test(value)) {
      return res.status(400).json({ error: 'Код категории может содержать только латиницу, цифры, дефис и _.' });
    }
    valuesByField[field] = field === 'code' ? value.toLowerCase() : value;
  }

  const setClause = fields.map((field) => `${field} = ?`).join(', ');
  const values = fields.map((field) => valuesByField[field]);

  try {
    const result = await dbRun(
      `UPDATE categories SET ${setClause} WHERE code = ?`,
      [...values, currentCode]
    );
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Категория не найдена.' });
    }
    res.json({ message: 'Категория обновлена.', code: valuesByField.code || currentCode });
  } catch (err) {
    if (err.code === 'SQLITE_CONSTRAINT') {
      return res.status(409).json({ error: 'Категория с таким кодом уже существует.' });
    }
    console.error('Ошибка БД при обновлении категории:', err.message);
    res.status(500).json({ error: 'Не удалось обновить категорию.' });
  }
});

// Удаление категории (товары с таким кодом сохраняются)
app.delete('/api/admin/categories/:code', authenticate, requireAdmin, async (req, res) => {
  try {
    const result = await dbRun('DELETE FROM categories WHERE code = ?', [req.params.code]);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Категория не найдена.' });
    }
    res.json({ message: 'Категория удалена. Товары с этим кодом сохранены.' });
  } catch (err) {
    console.error('Ошибка БД при удалении категории:', err.message);
    res.status(500).json({ error: 'Не удалось удалить категорию.' });
  }
});

// 6. Удаление товара (только администратор)
app.delete('/api/admin/products/:id', authenticate, requireAdmin, async (req, res) => {
  const productId = Number(req.params.id);
  if (!Number.isSafeInteger(productId) || productId <= 0) {
    return res.status(400).json({ error: 'Некорректный ID товара.' });
  }

  try {
    const result = await dbRun('DELETE FROM products WHERE id = ?', [productId]);
    if (result.changes === 0) {
      return res.status(404).json({ error: 'Товар не найден.' });
    }
    res.json({ message: 'Товар удалён.' });
  } catch (err) {
    console.error('Ошибка БД при удалении товара:', err.message);
    res.status(500).json({ error: 'Не удалось удалить товар.' });
  }
});

// 7. Регистрация пользователя
app.post('/api/register', async (req, res) => {
  const { password } = req.body || {};
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';

  if (!email || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Email и пароль обязательны.' });
  }
  if (!email.includes('@') || !email.includes('.')) {
    return res.status(400).json({ error: 'Email должен содержать @ и точку.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Пароль должен содержать не менее 6 символов.' });
  }

  try {
    const existing = await dbGet('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) {
      return res.status(409).json({ error: 'Пользователь с таким email уже существует.' });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await dbRun('INSERT INTO users (email, password_hash) VALUES (?, ?)', [email, passwordHash]);

    res.status(201).json({ message: 'Пользователь успешно зарегистрирован.', discount: DISCOUNT_RATE });
  } catch (err) {
    // Гонка двух одинаковых регистраций: UNIQUE на email
    if (err.code === 'SQLITE_CONSTRAINT') {
      return res.status(409).json({ error: 'Пользователь с таким email уже существует.' });
    }
    console.error('Ошибка при регистрации:', err.message);
    res.status(500).json({ error: 'Ошибка сервера при регистрации.' });
  }
});

// 8. Вход пользователя
app.post('/api/login', async (req, res) => {
  const { password } = req.body || {};
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';

  if (!email || typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Email и пароль обязательны.' });
  }

  try {
    const user = await dbGet('SELECT id, password_hash, role FROM users WHERE email = ?', [email]);
    if (!user) {
      return res.status(401).json({ error: 'Неверный email или пароль.' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Неверный email или пароль.' });
    }

    const token = jwt.sign(
      { id: user.id, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN, algorithm: 'HS256' }
    );
    res.json({ token, discount: DISCOUNT_RATE });
  } catch (err) {
    console.error('Ошибка при входе:', err.message);
    res.status(500).json({ error: 'Ошибка сервера при входе.' });
  }
});

// 9. Получение данных текущего пользователя (для профиля)
app.get('/api/user/me', (req, res) => {
  // 1. Достаем токен из заголовка Authorization
  const authHeader = req.headers.authorization;
  
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Нет токена авторизации.' });
  }

  const token = authHeader.split(' ')[1];

  try {
    // 2. Проверяем токен (расшифровываем его)
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    
    // 3. Ищем пользователя в базе по ID из токена
    db.get('SELECT id, email, role FROM users WHERE id = ?', [decoded.id], (err, user) => {
      if (err) {
        console.error('Ошибка БД при получении профиля:', err.message);
        return res.status(500).json({ error: 'Ошибка сервера.' });
      }
      if (!user) {
        return res.status(404).json({ error: 'Пользователь не найден.' });
      }

      // 4. Отдаем данные пользователя + скидку
      res.json({
        id: user.id,
        email: user.email,
        role: user.role,
        discount: DISCOUNT_RATE 
      });
    });
  } catch (err) {
    // Если токен просрочен или неверный
    console.error('Ошибка проверки токена:', err.message);
    return res.status(401).json({ error: 'Неверный или просроченный токен.' });
  }
});

// 10. Оформление заказа. Цена берется из БД, скидка применяется на сервере.
app.post('/api/orders', authenticate, async (req, res) => {
  const { product_id, color, size, qty } = req.body || {};
  const productId = Number(product_id);
  const quantity = Number(qty);

  if (!Number.isInteger(productId) || productId <= 0) {
    return res.status(400).json({ error: 'Некорректный product_id.' });
  }
  if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 100) {
    return res.status(400).json({ error: 'Количество должно быть целым числом от 1 до 100.' });
  }
  if (typeof color !== 'string' || !color.trim() || typeof size !== 'string' || !size.trim()) {
    return res.status(400).json({ error: 'Цвет и размер обязательны.' });
  }

  try {
    const product = await dbGet('SELECT id, price FROM products WHERE id = ?', [productId]);
    if (!product) {
      return res.status(404).json({ error: 'Товар не найден.' });
    }

    // Цена за единицу с учетом скидки, округление до целых рублей
    const unitPrice = Math.round(product.price * (1 - DISCOUNT_RATE));

    const result = await dbRun(
      'INSERT INTO orders (user_id, product_id, color, size, qty, price) VALUES (?, ?, ?, ?, ?, ?)',
      [req.user.id, productId, color.trim(), size.trim(), quantity, unitPrice]
    );

    res.status(201).json({
      message: 'Заказ оформлен.',
      order: {
        id: result.lastID,
        product_id: productId,
        color: color.trim(),
        size: size.trim(),
        qty: quantity,
        price: unitPrice,
        total: unitPrice * quantity,
      },
    });
  } catch (err) {
    console.error('Ошибка БД при создании заказа:', err.message);
    res.status(500).json({ error: 'Ошибка сервера при оформлении заказа.' });
  }
});

// 11. История заказов текущего пользователя
app.get('/api/orders', authenticate, async (req, res) => {
  try {
    const rows = await dbAll(
      `SELECT o.id, o.product_id, p.name AS product_name, p.image,
              o.color, o.size, o.qty, o.price, o.created_at
       FROM orders o
       JOIN products p ON p.id = o.product_id
       WHERE o.user_id = ?
       ORDER BY o.created_at DESC, o.id DESC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (err) {
    console.error('Ошибка БД при получении заказов:', err.message);
    res.status(500).json({ error: 'Не удалось загрузить историю заказов.' });
  }
});

// --- ОБРАБОТКА ОШИБОК ---

// Неизвестный маршрут
app.use((req, res) => {
  res.status(404).json({ error: 'Маршрут не найден.' });
});

// Ошибки парсинга JSON, слишком большое тело и непредвиденные исключения
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Некорректный JSON в теле запроса.' });
  }
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: 'Некорректный запрос.' });
  }

  console.error('Необработанная ошибка:', err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера.' });
});

process.on('unhandledRejection', (reason) => {
  console.error('Необработанный промис:', reason);
});

// --- ЗАПУСК ---
if (!process.env.JWT_SECRET) {
  console.error('❌ JWT_SECRET не задан в переменных окружения (.env). Сервер остановлен.');
  process.exit(1);
}

const PORT = 3000;
const server = app.listen(PORT, () => {
  console.log(`🚀 Сервер запущен на http://localhost:${PORT}`);
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`❌ Порт ${PORT} уже занят.`);
  } else {
    console.error('❌ Ошибка запуска сервера:', err.message);
  }
  process.exit(1);
});
