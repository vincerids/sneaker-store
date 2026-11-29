const grid = document.getElementById("products-grid");
const filters = document.querySelector(".filters");
const productView = document.getElementById("product-view");
const adminView = document.getElementById("admin-view");
const loginView = document.getElementById("login-view");
const breadcrumbs = document.getElementById("breadcrumbs");
const cartCount = document.getElementById("cart-count");
const cartDrawer = document.getElementById("cart-drawer");
const cartOverlay = document.getElementById("cart-overlay");
const cartItems = document.getElementById("cart-items");
const cartTotal = document.getElementById("cart-total");
const checkoutBtn = document.getElementById("checkout-btn");

const COLORS = [
  { name: "Белый", value: "#ffffff" },
  { name: "Серый", value: "#9ca3af" },
  { name: "Синий", value: "#2563eb" },
  { name: "Красный", value: "#dc2626" },
  { name: "Темно-зеленый", value: "#14532d" },
];
const SIZES = [40, 41, 42, 43, 44, 45];

// Корзина в localStorage: массив { id, color, size, qty }
let cart = [];
try {
  const savedCart = localStorage.getItem('cart');
  if (savedCart) {
    cart = JSON.parse(savedCart);
  }
} catch (error) {
  console.error('Ошибка чтения корзины из localStorage:', error);
  cart = []; // Если данные битые, начинаем с пустой корзины
  localStorage.removeItem('cart'); // Удаляем испорченные данные
}

let productsCache = null;
let productsPromise = null;
let categoriesCache = null;

function getCategoryName(code) {
  return categoriesCache?.find((category) => category.code === code)?.name || code;
}

function renderCategoryFilters(categories) {
  const activeCategory = filters.querySelector(".filter-btn.active")?.dataset.category || "all";
  filters.replaceChildren();

  const allButton = document.createElement("button");
  allButton.type = "button";
  allButton.className = "filter-btn";
  allButton.dataset.category = "all";
  allButton.textContent = "Все";
  filters.append(allButton);

  categories.forEach((category) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "filter-btn";
    button.dataset.category = category.code;
    button.textContent = category.name;
    filters.append(button);
  });

  const activeButton = [...filters.querySelectorAll(".filter-btn")]
    .find((button) => button.dataset.category === activeCategory) || allButton;
  activeButton.classList.add("active");
  return activeButton.dataset.category;
}

async function loadPublicCategories() {
  try {
    const response = await fetch("https://sneaker-store-3dxw.onrender.com/api/categories");
    if (!response.ok) throw new Error(`Ошибка загрузки категорий: ${response.status}`);
    const categories = await response.json();
    if (!Array.isArray(categories)) throw new Error("Сервер вернул неверный формат категорий.");

    categoriesCache = categories;
    const activeCategory = renderCategoryFilters(categories);
    filterProducts(activeCategory);
  } catch (error) {
    console.error("Ошибка загрузки категорий:", error);
  }
}

// Загружает товары из БД (один раз, дальше из кеша)
async function getProducts() {
  if (productsCache) return productsCache;
  if (!productsPromise) {
    productsPromise = (async () => {
      try {
        const response = await fetch("https://sneaker-store-3dxw.onrender.com/api/products");
        if (!response.ok) throw new Error(`Ошибка загрузки товаров: ${response.status}`);
        const products = await response.json();
        if (!Array.isArray(products)) throw new Error("Сервер вернул неверный формат товаров.");
        productsCache = products;
        return products;
      } catch (apiError) {
        try {
          const response = await fetch("https://sneaker-store-3dxw.onrender.com/api/products");
          if (!response.ok) throw new Error(`Не удалось загрузить каталог: ${response.status}`);
          const products = await response.json();
          if (!Array.isArray(products)) throw new Error("Файл каталога имеет неверный формат.");
          productsCache = products;
          return products;
        } catch (error) {
          console.error("Ошибка при получении товаров:", apiError, error);
          if (grid) {
            grid.textContent = "Не удалось загрузить товары. Попробуйте обновить страницу.";
          }
          return [];
        }
      }
    })().finally(() => {
      productsPromise = null;
    });
  }
  return productsPromise;
}

// Сохраняет корзину, обновляет счётчик, итог и список в drawer
function saveCart() {
  localStorage.setItem("cart", JSON.stringify(cart));
  renderCart();
}

// Рендерит хлебные крошки: "Главная" или "Главная > <название модели>"
function renderBreadcrumbs(productName) {
  breadcrumbs.innerHTML = productName
    ? `<a href="#/">Главная</a> &gt; <span>${productName}</span>`
    : `<span>Главная</span>`;
}

// Рендерит карточки товаров в #products-grid
function renderProducts(productsArray) {
  grid.innerHTML = productsArray
    .map(
      (product) => `
        <article class="product-card">
          <img class="product-image" src="${product.image}" alt="${product.name}">
          <div class="product-info">
            <h2 class="product-name">${product.name}</h2>
            <p class="product-price">${product.price} ₽</p>
            <a class="select-btn" href="#/product/${product.id}">Выбрать</a>
          </div>
        </article>`
    )
    .join("");
}

// Фильтрует товары по категории ("all" - все товары) и выводит результат
async function filterProducts(category) {
  const products = await getProducts();
  const filtered =
    category === "all"
      ? products
      : products.filter((product) => product.category === category);

  renderProducts(filtered);
}

// Делегированный обработчик поддерживает категории, загруженные с сервера
filters.addEventListener("click", (event) => {
  const button = event.target.closest(".filter-btn");
  if (!button) return;
  filters.querySelectorAll(".filter-btn").forEach((btn) => btn.classList.remove("active"));
  button.classList.add("active");
  filterProducts(button.dataset.category);
});

// Страница товара: выбор цвета и размера, кнопка активна только после выбора обоих
async function renderProductPage(id) {
  const products = await getProducts();
  const product = products.find((p) => p.id === Number(id));
  if (!product) {
    renderBreadcrumbs();
    productView.innerHTML = "<p>Товар не найден</p>";
    return;
  }

  renderBreadcrumbs(product.name);
  productView.innerHTML = `
    <article class="product-page">
      <img class="product-page-image" src="${product.image}" alt="${product.name}">
      <div class="product-page-info">
        <h2>${product.name}</h2>
        <p class="product-price">${product.price} ₽</p>

        <h3>Цвет</h3>
        <div class="options">
          ${COLORS.map(
            (c) => `<button class="color-btn" data-color="${c.name}" title="${c.name}" style="background: ${c.value}"></button>`
          ).join("")}
        </div>

        <h3>Размер</h3>
        <div class="options">
          ${SIZES.map((s) => `<button class="size-btn" data-size="${s}">${s}</button>`).join("")}
        </div>

        <button class="add-to-cart" disabled>Добавить в корзину</button>
      </div>
    </article>`;

  let selectedColor = null;
  let selectedSize = null;
  const addBtn = productView.querySelector(".add-to-cart");

  // Выбор опции: подсвечивает нажатую кнопку и обновляет доступность "Добавить в корзину"
  function selectOption(selector, attr, onSelect) {
    productView.querySelectorAll(selector).forEach((btn) => {
      btn.addEventListener("click", () => {
        productView.querySelectorAll(selector).forEach((b) => b.classList.toggle("selected", b === btn));
        onSelect(btn.dataset[attr]);
        addBtn.disabled = !(selectedColor && selectedSize);
      });
    });
  }

  selectOption("[data-color]", "color", (value) => (selectedColor = value));
  selectOption("[data-size]", "size", (value) => (selectedSize = value));

  // Одинаковые товары (id + цвет + размер) увеличивают количество, а не дублируются
  addBtn.addEventListener("click", () => {
    const existing = cart.find(
      (item) => item.id === product.id && item.color === selectedColor && item.size === selectedSize
    );
    if (existing) {
      existing.qty += 1;
    } else {
      cart.push({ id: product.id, color: selectedColor, size: selectedSize, qty: 1 });
    }
    saveCart();
    openCart();
  });
}

// Рендерит содержимое корзины и итоговую сумму
async function renderCart() {
  const products = await getProducts();

  // Пропускаем позиции, товар которых отсутствует в products.json (устаревшие данные в localStorage)
  cart = cart.filter((item) => products.some((p) => p.id === item.id));
  localStorage.setItem("cart", JSON.stringify(cart));

  const items = cart.map((item) => ({
    ...item,
    product: products.find((p) => p.id === item.id),
  }));

  // Скидка приходит с сервера при входе; без входа скидки нет
  const discountRate = currentUser ? currentUser.discount : 0;
  const subtotal = items.reduce((sum, item) => sum + item.product.price * item.qty, 0);
  const discountAmount = Math.round(subtotal * discountRate);

  cartCount.textContent = cart.reduce((sum, item) => sum + item.qty, 0);
  document.getElementById("cart-subtotal").textContent = `${subtotal} ₽`;
  const discountRow = document.getElementById("cart-discount-row");
  discountRow.hidden = discountRate === 0;
  discountRow.textContent = `Скидка ${Math.round(discountRate * 100)}%: −${discountAmount} ₽`;
  cartTotal.textContent = `${subtotal - discountAmount} ₽`;
  checkoutBtn.disabled = cart.length === 0;

  cartItems.innerHTML = cart.length
    ? items
        .map(
          (item, index) => `
          <li class="cart-item">
            <img src="${item.product.image}" alt="${item.product.name}">
            <div class="cart-item-info">
              <h3>${item.product.name}</h3>
              <p>Цвет: ${item.color}</p>
              <p>Размер: ${item.size}</p>
              <p class="product-price">${item.product.price} ₽</p>
              <div class="qty">
                <button class="qty-btn" data-action="dec" data-index="${index}">−</button>
                <span>${item.qty}</span>
                <button class="qty-btn" data-action="inc" data-index="${index}">+</button>
              </div>
            </div>
            <button class="remove-btn" data-action="remove" data-index="${index}" aria-label="Удалить">&times;</button>
          </li>`
        )
        .join("")
    : `<li class="empty-cart">Корзина пуста</li>`;
}

// Обработка кликов в корзине: +, -, удаление
cartItems.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;

  const item = cart[button.dataset.index];
  switch (button.dataset.action) {
    case "inc":
      item.qty += 1;
      break;
    case "dec":
      item.qty -= 1;
      break;
    case "remove":
      item.qty = 0;
      break;
  }
  // Позиция с количеством 0 удаляется из корзины
  cart = cart.filter((i) => i.qty > 0);
  saveCart();
});

// Оформление заказа: заглушка, очищает корзину и сохраняет заказ в истории пользователя
checkoutBtn.addEventListener('click', async () => {
  // Проверяем, не пуста ли корзина
  if (cart.length === 0) return;

  // Снимок заказа делаем сейчас, до очистки корзины
  const products = await getProducts();
  const purchased = cart.map((item) => {
    const product = products.find((p) => p.id === item.id);
    // Итог строки: цена × количество − скидка
    const discountRate = currentUser?.discount ?? 0;
    const gross = product.price * item.qty;
    const discount = Math.round(gross * discountRate);
    return { name: product.name, price: product.price, color: item.color, size: item.size, qty: item.qty, discount, total: gross - discount };
  });

  // Меняем текст кнопки, чтобы показать загрузку
  const originalText = checkoutBtn.textContent;
  checkoutBtn.textContent = 'Оплата...';
  checkoutBtn.disabled = true; // Блокируем кнопку

  // Имитируем задержку сети (2 секунды)
  setTimeout(() => {
    alert('✅ Оплата прошла успешно! Ваш заказ собирается.');

    // Заказы привязаны к email; гостевые заказы не сохраняются
    if (currentUser) {
      const key = `orders_${currentUser.email}`;
      const orders = JSON.parse(localStorage.getItem(key)) || [];
      const date = new Date().toLocaleString('ru-RU');
      localStorage.setItem(key, JSON.stringify([...orders, ...purchased.map((p) => ({ ...p, date }))]));
    }

    // Очищаем корзину
    cart = [];
    saveCart(); // Сохраняем пустую корзину
    
    // Возвращаем кнопку в исходное состояние
    checkoutBtn.textContent = originalText;
    checkoutBtn.disabled = false;
    
    // Закрываем корзину
    if (typeof closeCart === 'function') {
      closeCart(); // Если у тебя есть функция закрытия
    } else {
      cartDrawer.classList.remove('active'); // Или напрямую скрываем панель
    }
  }, 2000); 
});

// Открытие и закрытие выезжающей корзины
function openCart() {
  cartDrawer.classList.add("open");
  cartOverlay.hidden = false;
}

function closeCart() {
  cartDrawer.classList.remove("open");
  cartOverlay.hidden = true;
}

document.getElementById("cart-toggle").addEventListener("click", () => {
  renderCart();
  openCart();
});
document.getElementById("cart-close").addEventListener("click", closeCart);
cartOverlay.addEventListener("click", closeCart);

// Текущий пользователь: заполняется при загрузке по токену из localStorage и при входе
let currentUser = null;
let currentUserLoaded = false;

// Кнопка в хедере: "Войти" для гостя, "Профиль" для вошедшего
function updateAuthButton() {
  const authBtn = document.getElementById("auth-btn");
  authBtn.textContent = currentUser ? "Профиль" : "Войти";
  authBtn.setAttribute("href", currentUser ? "#" : "#/login");
}

// Клик по кнопке "Профиль" открывает панель, а не переходит на #/profile
const authBtn = document.getElementById("auth-btn");
if (authBtn) {
  authBtn.addEventListener("click", (e) => {
    if (currentUser) {
      e.preventDefault();
      openProfile();
    } else {
      e.preventDefault();
      renderLoginPage();
    }
  });
}

// Панель профиля: загружает актуальные данные пользователя и показывает историю заказов
async function renderProfilePage() {
  const profileBody = document.getElementById("profile-body");
  profileBody.textContent = "Загрузка профиля...";

  const token = localStorage.getItem("token");
  if (!token) {
    currentUser = null;
    updateAuthButton();
    closeProfile();
    location.hash = "#/login";
    return;
  }

  try {
    const response = await fetch("https://sneaker-store-3dxw.onrender.com/api/user/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.status === 401) {
      localStorage.removeItem("token");
      currentUser = null;
      updateAuthButton();
      closeProfile();
      location.hash = "#/login";
      return;
    }
    if (!response.ok) throw new Error(`Ошибка сервера: ${response.status}`);

    const user = await response.json();
    currentUser = user;
    updateAuthButton();
    profileBody.innerHTML = `
      <p class="profile-email"></p>
      <p class="profile-discount">Персональная скидка: <strong>${Math.round((user.discount || 0) * 100)}%</strong></p>
      <button id="orders-btn" class="checkout-btn">История заказов</button>
      ${user.role === "admin" ? '<button id="admin-panel-btn" class="checkout-btn">Панель администратора</button>' : ""}
      <ul id="orders-list" class="orders-list"></ul>
      <button id="logout-btn" class="remove-btn">Выйти</button>`;
    profileBody.querySelector(".profile-email").textContent = user.email;

    const adminPanelButton = document.getElementById("admin-panel-btn");
    if (adminPanelButton) {
      adminPanelButton.addEventListener("click", () => {
        closeProfile();
        location.hash = "#/admin";
      });
    }

    // Повторный клик скрывает список
    document.getElementById("orders-btn").addEventListener("click", () => {
      const ordersList = document.getElementById("orders-list");
      if (ordersList.innerHTML) {
        ordersList.innerHTML = "";
        return;
      }

      const orders = JSON.parse(localStorage.getItem(`orders_${user.email}`)) || [];
      ordersList.innerHTML = orders.length
        ? orders
            .map(
              (o) => `<li>
                <strong>${o.name}</strong> (${o.color}, размер ${o.size}, ${o.qty} шт.)<br>
                ${o.price} ₽ × ${o.qty} - ${o.discount} = <strong>${o.total} ₽</strong> · ${o.date}
              </li>`
            )
            .join("")
        : `<li>Заказов пока нет</li>`;
    });

    document.getElementById("logout-btn").addEventListener("click", () => {
      localStorage.removeItem("token");
      currentUser = null;
      updateAuthButton();
      closeProfile();
    });
  } catch (error) {
    console.error("Ошибка загрузки профиля:", error);
    profileBody.textContent = "Не удалось загрузить профиль";
  }
}

function openProfile() {
  renderProfilePage();
  document.getElementById("profile-drawer").classList.add("open");
  document.getElementById("profile-overlay").hidden = false;
}

function closeProfile() {
  document.getElementById("profile-drawer").classList.remove("open");
  document.getElementById("profile-overlay").hidden = true;
}

const profileClose = document.getElementById("profile-close");
if (profileClose) {
  profileClose.addEventListener("click", closeProfile);
}

const profileOverlay = document.getElementById("profile-overlay");
if (profileOverlay) {
  profileOverlay.addEventListener("click", closeProfile);
}

// Контакты: поп-ап, клик по номеру копирует его в буфер обмена
const contactsModal = document.getElementById("contacts-modal");
const phoneCopy = document.getElementById("phone-copy");
const phoneNumber = phoneCopy.querySelector("span");

// URL веб-приложения Google Apps Script (см. инструкцию), которое дописывает строку в таблицу
const SHEET_URL = "https://script.google.com/macros/s/AKfycbwxXkAE1WaUMVSAN8BtylqMOcPAsywhmUj2A-jy9NKBLTZLadsvfKXLWPtON0TVsqnE_w/exec";

const contactForm = document.getElementById("contact-form");
const formStatus = document.getElementById("form-status");
let captchaSum = 0;

// Лёгкая капча: сложение двух однозначных чисел
function newCaptcha() {
  const a = Math.ceil(Math.random() * 9);
  const b = Math.ceil(Math.random() * 9);
  captchaSum = a + b;
  document.getElementById("captcha-question").textContent = `Сколько будет ${a} + ${b}?`;
  document.getElementById("captcha-answer").value = "";
}

contactForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  formStatus.textContent = "";

  if (Number(document.getElementById("captcha-answer").value) !== captchaSum) {
    formStatus.textContent = "Неверный ответ на вопрос";
    newCaptcha();
    return;
  }
  if (!SHEET_URL) {
    formStatus.textContent = "Форма не подключена к таблице (не задан SHEET_URL)";
    return;
  }

  const submitButton = contactForm.querySelector('button[type="submit"]');
  const submitButtonText = submitButton.textContent;
  submitButton.disabled = true;
  submitButton.textContent = "Отправка...";

  try {
    // no-cors: ответ Apps Script не читается, но "простой" запрос уходит без preflight
    await fetch(SHEET_URL, {
      method: "POST",
      mode: "no-cors",
      body: new URLSearchParams({
        name: contactForm.elements.name.value,
        phone: contactForm.elements.phone.value,
        message: contactForm.elements.message.value,
      }),
    });
    contactForm.reset();
    formStatus.textContent = "Спасибо! Заявка отправлена.";
  } catch {
    formStatus.textContent = "Не удалось отправить. Попробуйте позже.";
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = submitButtonText;
    newCaptcha();
  }
});

document.getElementById("contacts-toggle").addEventListener("click", () => {
  newCaptcha();
  contactsModal.hidden = false;
});
document.getElementById("contacts-close").addEventListener("click", () => (contactsModal.hidden = true));
// Клик по затемнённому фону (вне окна) закрывает поп-ап
contactsModal.addEventListener("click", (e) => {
  if (e.target === contactsModal) contactsModal.hidden = true;
});

phoneCopy.addEventListener("click", async () => {
  const number = phoneNumber.textContent;
  try {
    await navigator.clipboard.writeText(number);
    phoneNumber.textContent = "Скопировано!";
  } catch {
    phoneNumber.textContent = "Не удалось скопировать";
  }
  setTimeout(() => (phoneNumber.textContent = number), 1500);
});

// Админка: форма добавления товара, отправляет JSON на сервер
function renderAdminPage() {
  adminView.innerHTML = `
    <div class="admin-panel">
      <div class="admin-left-column">
        <form id="admin-form" class="admin-form">
          <h2>Добавить товар</h2>
          <input name="name" type="text" placeholder="Название" required>
          <input name="price" type="number" min="0" placeholder="Цена" required>
          <select name="category" id="admin-product-category" required>
            <option value="">Загрузка категорий...</option>
          </select>
          <input name="image" type="text" placeholder="URL картинки" required>
          <button type="submit" class="checkout-btn">Добавить</button>
          <p id="admin-status" class="auth-status" role="status" aria-live="polite"></p>
        </form>
        <section class="admin-categories">
          <h2>Категории товаров</h2>
          <div class="admin-category-columns">
            <div><strong>Код категории</strong><small>Используется при добавлении товаров</small></div>
            <div><strong>Название для покупателя</strong><small>Отображается в каталоге</small></div>
          </div>
          <form id="admin-category-form" class="admin-category-form">
            <input name="code" type="text" placeholder="Код, например nb" aria-label="Код категории" required>
            <input name="name" type="text" placeholder="Название, например New Balance" aria-label="Название для покупателя" required>
            <button type="submit" class="checkout-btn">Добавить категорию</button>
          </form>
          <p id="admin-category-status" class="auth-status" role="status" aria-live="polite"></p>
          <ul id="admin-categories-list" class="admin-categories-list"></ul>
        </section>
      </div>
      <section class="admin-products">
        <h2>Товары в наличии</h2>
        <p id="admin-products-status" class="auth-status" role="status" aria-live="polite"></p>
        <ul id="admin-products-list" class="admin-products-list"></ul>
      </section>
    </div>`;

  const form = document.getElementById("admin-form");
  const status = document.getElementById("admin-status");
  const categoryForm = document.getElementById("admin-category-form");
  const categoryStatus = document.getElementById("admin-category-status");
  const categoriesList = document.getElementById("admin-categories-list");
  const productCategorySelect = document.getElementById("admin-product-category");
  const productsStatus = document.getElementById("admin-products-status");
  const productsList = document.getElementById("admin-products-list");
  const getToken = () => {
    const token = localStorage.getItem("token");
    return token && token.trim() && token !== "null" && token !== "undefined" ? token : null;
  };

  function populateCategorySelect(select, selectedCode = "", keepUnknown = false) {
    select.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = categoriesCache?.length ? "Выберите категорию" : "Сначала добавьте категорию";
    select.append(placeholder);

    const categories = categoriesCache || [];
    if (keepUnknown && selectedCode && !categories.some((category) => category.code === selectedCode)) {
      const missingCategory = document.createElement("option");
      missingCategory.value = selectedCode;
      missingCategory.textContent = `${selectedCode} (категория не найдена)`;
      select.append(missingCategory);
    }
    categories.forEach((category) => {
      const option = document.createElement("option");
      option.value = category.code;
      option.textContent = category.name;
      select.append(option);
    });
    select.value = selectedCode;
  }

  async function loadAdminCategories() {
    const token = getToken();
    if (!token) {
      categoriesList.replaceChildren();
      categoryStatus.textContent = "Вы не авторизованы";
      categoryStatus.classList.add("error");
      return false;
    }

    categoryStatus.textContent = "Загрузка категорий...";
    categoryStatus.classList.remove("error");
    try {
      const response = await fetch("https://sneaker-store-3dxw.onrender.com/api/admin/categories", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error(`Ошибка сервера: ${response.status}`);
      const categories = await response.json();
      if (!Array.isArray(categories)) throw new Error("Сервер вернул неверный формат категорий.");

      categoriesCache = categories;
      const activeCategory = renderCategoryFilters(categories);
      populateCategorySelect(productCategorySelect);
      filterProducts(activeCategory);
      categoriesList.replaceChildren();
      categoryStatus.textContent = categories.length ? "" : "Категорий пока нет.";

      categories.forEach((category) => {
        const item = document.createElement("li");
        item.className = "admin-category-item";
        const code = document.createElement("span");
        code.className = "admin-category-code";
        code.textContent = category.code;
        const name = document.createElement("span");
        name.className = "admin-category-name";
        name.textContent = category.name;
        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "admin-category-delete";
        deleteButton.textContent = "×";
        deleteButton.setAttribute("aria-label", `Удалить категорию ${category.name}`);
        deleteButton.addEventListener("click", async () => {
          const currentToken = getToken();
          if (!currentToken) {
            categoryStatus.textContent = "Вы не авторизованы";
            categoryStatus.classList.add("error");
            return;
          }

          categoryStatus.textContent = "";
          categoryStatus.classList.remove("error");
          deleteButton.disabled = true;
          try {
            const deleteResponse = await fetch(
              `https://sneaker-store-3dxw.onrender.com/api/admin/categories/${encodeURIComponent(category.code)}`,
              {
                method: "DELETE",
                headers: { Authorization: `Bearer ${currentToken}` },
              }
            );
            if (!deleteResponse.ok) throw new Error(`Ошибка сервера: ${deleteResponse.status}`);
            productsCache = null;
            renderCart();
            const categoriesLoaded = await loadAdminCategories();
            await loadAdminProducts();
            if (categoriesLoaded) {
              categoryStatus.textContent = "Категория удалена. Товары с ней сохранены.";
              categoryStatus.classList.remove("error");
            }
          } catch (error) {
            console.error("Ошибка удаления категории:", error);
            categoryStatus.textContent = "Не удалось удалить категорию. Попробуйте позже.";
            categoryStatus.classList.add("error");
            deleteButton.disabled = false;
          }
        });

        item.append(code, name, deleteButton);
        categoriesList.append(item);
      });
      return true;
    } catch (error) {
      console.error("Ошибка загрузки категорий админ-панели:", error);
      categoryStatus.textContent = "Не удалось загрузить категории. Попробуйте позже.";
      categoryStatus.classList.add("error");
      return false;
    }
  }

  async function loadAdminProducts() {
    const token = getToken();
    if (!token) {
      productsList.replaceChildren();
      productsStatus.textContent = "Вы не авторизованы";
      productsStatus.classList.add("error");
      return false;
    }

    productsStatus.textContent = "Загрузка товаров...";
    productsStatus.classList.remove("error");
    productsList.replaceChildren();
    try {
      const response = await fetch("https://sneaker-store-3dxw.onrender.com/api/admin/products", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error(`Ошибка сервера: ${response.status}`);

      const products = await response.json();
      if (!Array.isArray(products)) throw new Error("Сервер вернул неверный формат списка товаров.");
      productsStatus.textContent = products.length ? "" : "Товаров пока нет.";

      products.forEach((product) => {
        const item = document.createElement("li");
        item.className = "admin-product-item";

        const details = document.createElement("div");
        details.className = "admin-product-details";
        const name = document.createElement("strong");
        name.textContent = product.name;
        const description = document.createElement("span");
        description.textContent = `${product.price} ₽ · ${getCategoryName(product.category)}`;
        details.append(name, description);

        const actions = document.createElement("div");
        actions.className = "admin-product-actions";
        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.className = "admin-product-edit";
        editButton.textContent = "Редактировать";
        actions.append(editButton);

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "admin-product-delete";
        deleteButton.textContent = "Удалить";
        actions.append(deleteButton);

        const editForm = document.createElement("form");
        editForm.className = "admin-product-edit-form";
        editForm.hidden = true;
        editForm.innerHTML = `
          <input name="name" type="text" placeholder="Название" aria-label="Название товара" required>
          <input name="price" type="number" min="0" placeholder="Цена" aria-label="Цена" required>
          <input name="image" type="text" placeholder="URL картинки" aria-label="Фотография товара" required>
          <select name="category" aria-label="Категория товара" required></select>
          <div class="admin-edit-actions">
            <button type="submit" class="checkout-btn">Сохранить</button>
            <button type="button" class="admin-edit-cancel">Отмена</button>
          </div>
          <p class="auth-status" role="status" aria-live="polite"></p>`;
        editForm.elements.namedItem("name").value = product.name;
        editForm.elements.namedItem("price").value = product.price;
        editForm.elements.namedItem("image").value = product.image;
        populateCategorySelect(editForm.elements.namedItem("category"), product.category, true);

        editButton.addEventListener("click", () => {
          editForm.hidden = !editForm.hidden;
        });
        editForm.querySelector(".admin-edit-cancel").addEventListener("click", () => {
          editForm.hidden = true;
        });
        editForm.addEventListener("submit", async (event) => {
          event.preventDefault();
          const editStatus = editForm.querySelector(".auth-status");
          const currentToken = getToken();
          if (!currentToken) {
            editStatus.textContent = "Вы не авторизованы";
            editStatus.classList.add("error");
            return;
          }

          const updatedProduct = Object.fromEntries(new FormData(editForm));
          updatedProduct.price = Number(updatedProduct.price);
          const saveButton = editForm.querySelector('[type="submit"]');
          saveButton.disabled = true;
          editStatus.textContent = "";
          editStatus.classList.remove("error");
          try {
            const updateResponse = await fetch(
              `https://sneaker-store-3dxw.onrender.com/api/admin/products/${encodeURIComponent(product.id)}`,
              {
                method: "PATCH",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${currentToken}`,
                },
                body: JSON.stringify(updatedProduct),
              }
            );
            if (updateResponse.status === 404) {
              await loadAdminProducts();
              productsStatus.textContent = "Товар не найден или уже удалён.";
              productsStatus.classList.add("error");
              return;
            }
            if (!updateResponse.ok) throw new Error(`Ошибка сервера: ${updateResponse.status}`);

            productsCache = null;
            renderCart();
            if (await loadAdminProducts()) {
              productsStatus.textContent = "Изменения сохранены.";
              productsStatus.classList.remove("error");
            }
          } catch (error) {
            console.error("Ошибка редактирования товара:", error);
            editStatus.textContent = "Не удалось сохранить изменения. Проверьте данные и попробуйте снова.";
            editStatus.classList.add("error");
            saveButton.disabled = false;
          }
        });

        deleteButton.addEventListener("click", async () => {
          if (!confirm(`Удалить товар «${product.name}»?`)) return;
          const currentToken = getToken();
          if (!currentToken) {
            productsStatus.textContent = "Вы не авторизованы";
            productsStatus.classList.add("error");
            return;
          }

          deleteButton.disabled = true;
          productsStatus.textContent = "";
          productsStatus.classList.remove("error");
          try {
            const deleteResponse = await fetch(
              `https://sneaker-store-3dxw.onrender.com/api/admin/products/${encodeURIComponent(product.id)}`,
              {
                method: "DELETE",
                headers: { Authorization: `Bearer ${currentToken}` },
              }
            );
            if (deleteResponse.status === 404) {
              await loadAdminProducts();
              productsStatus.textContent = "Товар не найден или уже удалён.";
              productsStatus.classList.add("error");
              return;
            }
            if (!deleteResponse.ok) throw new Error(`Ошибка сервера: ${deleteResponse.status}`);

            productsCache = null;
            renderCart();
            if (await loadAdminProducts()) {
              productsStatus.textContent = "Товар удалён.";
              productsStatus.classList.remove("error");
            }
          } catch (error) {
            console.error("Ошибка удаления товара:", error);
            productsStatus.textContent = "Не удалось удалить товар. Попробуйте позже.";
            productsStatus.classList.add("error");
            deleteButton.disabled = false;
          }
        });

        item.append(details, actions, editForm);
        productsList.append(item);
      });
      return true;
    } catch (error) {
      console.error("Ошибка загрузки списка товаров:", error);
      productsStatus.textContent = "Не удалось загрузить товары. Попробуйте позже.";
      productsStatus.classList.add("error");
      return false;
    }
  }

  categoryForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const token = getToken();
    if (!token) {
      categoryStatus.textContent = "Вы не авторизованы";
      categoryStatus.classList.add("error");
      return;
    }

    const category = Object.fromEntries(new FormData(categoryForm));
    if (category.code.toLowerCase() === "all") {
      categoryStatus.textContent = "Код «all» зарезервирован для фильтра «Все».";
      categoryStatus.classList.add("error");
      return;
    }

    categoryStatus.textContent = "";
    categoryStatus.classList.remove("error");
    try {
      const response = await fetch("https://sneaker-store-3dxw.onrender.com/api/admin/categories", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(category),
      });
      if (!response.ok) throw new Error(`Ошибка сервера: ${response.status}`);

      categoryForm.reset();
      productsCache = null;
      renderCart();
      if (await loadAdminCategories()) {
        categoryStatus.textContent = "Категория добавлена.";
        categoryStatus.classList.remove("error");
        await loadAdminProducts();
      }
    } catch (error) {
      console.error("Ошибка добавления категории:", error);
      categoryStatus.textContent = "Не удалось добавить категорию. Проверьте данные и попробуйте снова.";
      categoryStatus.classList.add("error");
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    data.price = Number(data.price);

    const token = getToken();
    if (!token) {
      status.textContent = "Вы не авторизованы";
      status.classList.add("error");
      return;
    }

    status.textContent = "";
    status.classList.remove("error");
    console.log("Токен авторизации для добавления товара присутствует:", Boolean(token));

    try {
      const response = await fetch("https://sneaker-store-3dxw.onrender.com/api/admin/products", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(data),
      });

      if (response.status === 201) {
        form.reset();
        productsCache = null;
        renderCart();
        status.textContent = "Товар добавлен.";
        status.classList.remove("error");
        await loadAdminProducts();
      } else {
        console.error("Ошибка добавления товара:", response.status);
        status.textContent = "Не удалось добавить товар. Проверьте данные и попробуйте снова.";
        status.classList.add("error");
      }
    } catch {
      status.textContent = "Сервер недоступен. Не удалось добавить товар.";
      status.classList.add("error");
    }
  });

  loadAdminCategories().then(loadAdminProducts);
}

// Окно входа/регистрации поверх каталога. mode: "login" или "register"
function renderLoginPage(mode = "login") {
  const isLogin = mode === "login";
  loginView.innerHTML = `
    <div class="modal-box" role="dialog" aria-label="Вход">
      <button class="cart-close modal-close" aria-label="Закрыть">&times;</button>
      <div class="auth-tabs">
        <button class="auth-tab ${isLogin ? "active" : ""}" data-mode="login">Вход</button>
        <button class="auth-tab ${isLogin ? "" : "active"}" data-mode="register">Регистрация</button>
      </div>
      <form id="login-form" class="contact-form">
        <input name="email" type="email" placeholder="Email" required>
        <input name="password" type="password" placeholder="Пароль" required>
        <button type="submit" class="checkout-btn">${isLogin ? "Войти" : "Зарегистрироваться"}</button>
        <p id="auth-status" class="auth-status" role="status" aria-live="polite"></p>
      </form>
    </div>`;
  loginView.hidden = false;

  loginView.querySelectorAll(".auth-tab").forEach((tab) =>
    tab.addEventListener("click", () => renderLoginPage(tab.dataset.mode))
  );
  loginView.querySelector(".modal-close").addEventListener("click", () => (loginView.hidden = true));
  // Клик по затемнённому фону закрывает окно (onclick, чтобы обработчик не копился при перерисовке)
  loginView.onclick = (e) => {
    if (e.target === loginView) loginView.hidden = true;
  };

  const form = document.getElementById("login-form");
  const authStatus = document.getElementById("auth-status");
  form.addEventListener("submit", async (e) => {
    e.preventDefault();

    try {
      const response = await fetch(`https://sneaker-store-3dxw.onrender.com/api/${isLogin ? "login" : "register"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(new FormData(form))),
      });

      if (response.status === 200 || response.status === 201) {
        const data = { email: form.elements.email.value, token: null, discount: 0, ...(await response.json().catch(() => ({}))) };
        if (isLogin && (typeof data.token !== "string" || !data.token.trim())) {
          authStatus.textContent = "Сервер не вернул токен авторизации.";
          authStatus.classList.add("error");
          return;
        }
        if (isLogin || data.token) {
          // Токен хранится в localStorage; данные пользователя — в currentUser
          localStorage.setItem("token", data.token);
          currentUser = { email: data.email, discount: data.discount };
          updateAuthButton();
          loginView.hidden = true;
          renderCart();
        } else {
          renderLoginPage("login");
          const status = document.getElementById("auth-status");
          status.textContent = "Регистрация прошла успешно. Теперь войдите.";
        }
      } else {
        const text = await response.text();
        const duplicateEmail = response.status === 409 ||
          /already exists|already registered|email.{0,30}(exists|taken)|занят|уже существует/i.test(text);
        authStatus.textContent = isLogin
          ? response.status < 500
            ? "Неправильный логин или пароль"
            : "Не удалось выполнить вход. Попробуйте позже."
          : duplicateEmail
            ? "Адрес электронной почты занят"
            : "Не удалось зарегистрироваться. Попробуйте позже.";
        authStatus.classList.add("error");
      }
    } catch {
      authStatus.textContent = "Сервер недоступен. Попробуйте позже.";
      authStatus.classList.add("error");
    }
  });
}

// Показывает один из экранов: catalog, product или admin (окно входа скрывается здесь же)
function showView(name) {
  document.getElementById("catalog-view").hidden = name !== "catalog";
  productView.hidden = name !== "product";
  adminView.hidden = name !== "admin";
  loginView.hidden = true;
}

// Роутер на основе хеша: #/ (каталог), #/product/:id, #/admin, #/login и #/register
function route() {
  const [, page, id] = location.hash.slice(1).split("/");

  if (page === "product") {
    showView("product");
    renderProductPage(id);
  } else if (page === "admin") {
    if (!currentUserLoaded) return;
    if (!currentUser || currentUser.role !== "admin") {
      showView("catalog");
      location.hash = "#/";
      return;
    }
    showView("admin");
    renderBreadcrumbs();
    renderAdminPage();
  } else if (page === "login" || page === "register") {
    showView("catalog");
    renderBreadcrumbs();
    filterProducts(filters.querySelector(".filter-btn.active")?.dataset.category || "all");
    renderLoginPage(page === "register" ? "register" : "login");
  } else {
    showView("catalog");
    renderBreadcrumbs();
    filterProducts(filters.querySelector(".filter-btn.active")?.dataset.category || "all");
  }
}

// Восстанавливает пользователя по токену из localStorage (запрос /api/user/me)
async function loadCurrentUser() {
  const token = localStorage.getItem("token");
  if (!token) return;

  try {
    const response = await fetch("https://sneaker-store-3dxw.onrender.com/api/user/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
      // Токен просрочен или неверен: сбрасываем, чтобы не слать его дальше
      localStorage.removeItem("token");
      return;
    }
    currentUser = await response.json();
  } catch {
    // Сервер недоступен: гость, токен не трогаем, чтобы не разлогинить при сбое сети
    return;
  }
  updateAuthButton();
  renderCart();
}

window.addEventListener("hashchange", route);
updateAuthButton();
renderCart();
loadCurrentUser().then(() => {
  currentUserLoaded = true;
  route();
});
loadPublicCategories();
