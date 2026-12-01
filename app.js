// Интерфейс магазина. Все цены и права в серверной версии проверяет server.mjs.
const $ = selector => document.querySelector(selector);
const money = value => new Intl.NumberFormat('ru-RU').format(value) + ' ₽';
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const isDemo = location.hostname.endsWith('.github.io') || new URLSearchParams(location.search).get('demo') === '1';
const statuses = ['Новый','Собираем','В пути','Готов к выдаче','Выполнен','Отменён'];
const modal = $('#modal');
let products = [], user = null, category = 'Все букеты', pendingCheckout = false, editorImage = '';
let cart = [];
try { cart = JSON.parse(localStorage.getItem('lyutik-cart') || '[]').filter(p => Number.isInteger(p.id) && Number.isInteger(p.qty) && p.qty > 0 && p.qty <= 99); } catch {}
let demoRequest;
if (isDemo) {
  ({ demoRequest } = await import('./demo.js?v=2'));
  $('#mode-note').hidden = true;
  $('#mode-note').textContent = 'Данные этой версии сохраняются в вашем браузере';
}
async function api(path, method = 'GET', body) {
  if (isDemo) return demoRequest(path,method,body);
  const response = await fetch('api/' + path,{method,headers:body ? {'Content-Type':'application/json'} : {},body:body ? JSON.stringify(body) : undefined});
  let result;
  try { result = await response.json(); } catch { throw new Error('Для регистрации запустите сервер: npm start. Для демонстрации откройте GitHub Pages.'); }
  if (!response.ok) throw new Error(result.error || 'Не удалось выполнить действие.');
  return result;
}
function safeImage(value) {
  return /^(bouquet-[1-8]\.jpg(?:\?v=\d+)?|favicon\.svg)$/.test(value) || /^https:\/\//.test(value) || /^data:image\/(png|jpeg|webp|gif);base64,/.test(value) ? value : 'favicon.svg';
}
function imageTag(p,extra='') { return `<img src="${escape(safeImage(p.image))}" alt="${escape(p.name)}" ${extra}>`; }
let toastTimer;
function toast(message,error=false) {
  clearTimeout(toastTimer);
  $('#toast').textContent = message; $('#toast').className = 'toast' + (error ? ' error' : ''); $('#toast').hidden = false;
  toastTimer = setTimeout(()=>$('#toast').hidden=true,4200);
}
function openModal(title,content) {
  $('#modal-title').textContent = title; $('#modal-body').innerHTML = content;
  if (!modal.open) modal.showModal();
}
$('#modal-close').onclick = () => modal.close();
modal.addEventListener('click',e=>{ if(e.target === modal && (e.clientX < modal.getBoundingClientRect().left || e.clientX > modal.getBoundingClientRect().right || e.clientY < modal.getBoundingClientRect().top || e.clientY > modal.getBoundingClientRect().bottom)) modal.close(); });
function saveCart() {
  try { localStorage.setItem('lyutik-cart',JSON.stringify(cart)); } catch { toast('Браузер не смог сохранить корзину.',true); }
  $('#cart-count').textContent = cart.reduce((sum,p)=>sum+p.qty,0);
}
function selectedProducts() { return cart.map(item=>({...products.find(p=>p.id===item.id),qty:item.qty})).filter(p=>p.id); }
function subtotal() { return selectedProducts().reduce((sum,p)=>sum+p.price*p.qty,0); }
function addToCart(id) {
  const item = cart.find(p=>p.id===id);
  if (item?.qty===99) return toast('Максимум 99 букетов одного вида.',true);
  if (item) item.qty++; else cart.push({id,qty:1});
  saveCart(); toast('Букет добавлен в корзину');
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    $('#cart-button').animate([{transform:'scale(1)'},{transform:'scale(1.12)',offset:.45},{transform:'scale(1)'}],{duration:420,easing:'ease-out'});
  }
  document.querySelectorAll(`[data-add="${id}"]`).forEach(button=>{
    button.classList.add('just-added');
    setTimeout(()=>button.classList.remove('just-added'),750);
  });
}
function renderFilters() {
  const categories = ['Все букеты',...new Set(products.map(p=>p.category))];
  if (!categories.includes(category)) category='Все букеты';
  $('#filters').innerHTML = categories.map(c=>`<button class="filter" data-category="${escape(c)}" aria-pressed="${c===category}">${escape(c)}</button>`).join('');
}
function renderProducts() {
  const query = $('#search').value.trim().toLocaleLowerCase('ru');
  let shown = products.filter(p=>(category==='Все букеты'||p.category===category)&&p.name.toLocaleLowerCase('ru').includes(query));
  if ($('#sort').value==='price-up') shown.sort((a,b)=>a.price-b.price);
  if ($('#sort').value==='price-down') shown.sort((a,b)=>b.price-a.price);
  $('#products').innerHTML = shown.length ? shown.map(p=>`<article class="product-card"><div class="product-image"><button class="product-view" data-view="${p.id}" aria-label="Подробнее: ${escape(p.name)}">${imageTag(p,'loading="lazy"')}</button>${p.tag?`<span class="tag">${escape(p.tag)}</span>`:''}</div><div class="product-content"><p class="product-category">${escape(p.category)}</p><button class="product-name" data-view="${p.id}">${escape(p.name)}</button><div class="product-bottom"><span class="price">${money(p.price)}</span><button class="add-button" data-add="${p.id}" aria-label="Добавить ${escape(p.name)} в корзину">В корзину +</button></div></div></article>`).join('') : '<p class="empty">Букеты не найдены. Попробуйте другую категорию или название.</p>';
}
$('#search').addEventListener('input',renderProducts); $('#sort').addEventListener('change',renderProducts);
function viewProduct(id) {
  const p = products.find(p=>p.id===id); if(!p) return;
  openModal(p.name,`${imageTag(p,'class="detail-photo"')}<p class="detail-category">${escape(p.category)} · Открытка в подарок</p><p>${escape(p.description)}</p><strong class="price">${money(p.price)}</strong><button class="button primary full" data-add="${p.id}">Добавить в корзину</button>`);
}
function showCart() {
  const items = selectedProducts();
  openModal('Ваша корзина',items.length ? `${items.map(p=>`<div class="cart-item">${imageTag(p)}<div class="cart-item-main"><h3>${escape(p.name)}</h3><span>${money(p.price)}</span><div><div class="quantity"><button data-quantity="${p.id}" data-step="-1" aria-label="Уменьшить количество ${escape(p.name)}">−</button><span>${p.qty}</span><button data-quantity="${p.id}" data-step="1" aria-label="Увеличить количество ${escape(p.name)}">+</button></div><button class="remove-button" data-remove="${p.id}" aria-label="Удалить ${escape(p.name)} из корзины">Удалить</button></div></div><strong>${money(p.price*p.qty)}</strong></div>`).join('')}<div class="cart-total"><span>Букеты</span><span>${money(subtotal())}</span></div><p class="cart-delivery">Доставка — 300 ₽, от 5 000 ₽ бесплатно. Самовывоз — бесплатно. Итог увидите перед оформлением.</p><button class="button primary full" data-checkout>Оформить заказ</button><button class="button secondary full" data-continue>Продолжить выбор</button>` : '<div class="empty"><p>Пока здесь нет цветов.<br>Давайте найдём ваш букет!</p><button class="button primary" data-continue>Посмотреть букеты</button></div>');
}
$('#cart-button').onclick = showCart;
function syncUser() {
  $('#account-label').textContent = user ? user.name.split(' ')[0] : 'Войти';
  if (user?.role!=='admin') $('#admin-panel').hidden = true;
}
function authForm(register=false) {
  openModal(register?'Давайте знакомиться':'С возвращением!',`<div class="tab-row"><button data-auth="login" class="${!register?'active':''}">Вход</button><button data-auth="register" class="${register?'active':''}">Регистрация</button></div><form class="stack" data-form="auth" data-register="${register}">${register?'<label>Ваше имя<input name="name" autocomplete="name" maxlength="60" required placeholder="Как к вам обращаться?"></label>':''}<label>Email<input name="email" type="email" autocomplete="username" maxlength="200" required placeholder="name@example.ru"></label><label>Пароль<input name="password" type="password" autocomplete="${register?'new-password':'current-password'}" minlength="8" maxlength="128" required placeholder="Не меньше 8 символов"></label>${register?'<label class="consent"><input type="checkbox" name="consent" required><span>Согласен с использованием имени, email и данных заказа, как описано в <a href="#privacy" data-close>информации о данных</a>.</span></label>':''}<p class="form-error" role="alert"></p><button class="button primary" type="submit">${register?'Зарегистрироваться':'Войти'}</button><p class="form-note">${isDemo?'Демонстрация: используйте вымышленный email и тестовый пароль. Учётная запись работает только в этом браузере.':'Пароль хранится в базе в виде хеша. Вход администратора — по учётной записи, созданной командой npm run admin.'}</p></form>${isDemo?'<button class="button secondary full" data-demo-admin>Посмотреть демо-админку</button>':''}`);
}
function orderCards(orders,admin=false) {
  if (!orders.length) return '<p class="empty">Заказов пока нет.</p>';
  return orders.map(o=>`<article class="order-card"><div class="order-head"><strong>Заказ №${o.id} · ${money(o.total)}</strong><span class="order-status">${escape(o.status)}</span></div><p>${new Date(o.created).toLocaleString('ru-RU')}</p><p>${o.details.items.map(p=>`${escape(p.name)} × ${p.qty}`).join(', ')}</p><p>${escape(o.details.date)} · ${escape(o.details.address)}</p><p>Оплата при получении: ${o.details.payment==='card'?'картой':'наличными'}</p>${o.details.card?`<p>Открытка: ${escape(o.details.card)}</p>`:''}${admin?`<p>${escape(o.details.name)} · ${escape(o.details.phone)}</p><label>Статус <select data-status="${o.id}">${statuses.map(s=>`<option ${o.status===s?'selected':''}>${s}</option>`).join('')}</select></label>`:''}</article>`).join('');
}
async function showAccount() {
  if(!user) return authForm();
  const orders = await api('orders');
  openModal('Личный кабинет',`<p>Рады вам, <strong>${escape(user.name)}</strong>!</p><p class="form-note">${escape(user.email)}</p><div class="account-actions">${user.role==='admin'?'<button data-admin>Управление магазином</button>':''}<button data-logout>Выйти</button></div><h3>Мои заказы</h3>${orderCards(orders)}`);
}
$('#account-button').onclick = ()=>showAccount().catch(e=>toast(e.message,true));
function showCheckout() {
  if(!selectedProducts().length) return showCart();
  if(!user) { pendingCheckout=true; authForm(true); return; }
  const today = new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Kaliningrad'});
  const maxDate = String(Number(today.slice(0,4))+1)+today.slice(4);
  openModal('Куда отправим радость?',`<form class="stack" data-form="checkout"><label>Имя получателя<input name="name" value="${escape(user.name)}" maxlength="80" autocomplete="name" required></label><label>Телефон получателя<input name="phone" type="tel" autocomplete="tel" placeholder="+7 900 000-00-00" pattern="[+0-9 ()\\-]{7,30}" maxlength="30" required></label><label>Как получить букет<select name="delivery" id="delivery-select"><option value="courier">Доставка по Калининграду</option><option value="pickup">Самовывоз · Цветочная, 7</option></select></label><label id="address-label">Адрес<input name="address" id="order-address" autocomplete="street-address" minlength="5" maxlength="250" required placeholder="Улица, дом, квартира"></label><label>Дата получения<input name="date" type="date" min="${today}" max="${maxDate}" value="${today}" required></label><p class="form-note">Доставка 09:00–20:00. Время согласуем отдельно.</p><label>Способ оплаты<select name="payment"><option value="card">Картой при получении</option><option value="cash">Наличными при получении</option></select></label><label>Текст открытки · по желанию<textarea name="card" maxlength="500" rows="3" placeholder="Напишите что-нибудь тёплое"></textarea></label><div id="checkout-total"></div><p class="form-note">Онлайн-оплата не подключена. Отправка формы сохраняет заказ для просмотра.</p><p class="form-error" role="alert"></p><button type="submit" class="button primary">Подтвердить заказ</button></form>`);
  updateCheckoutTotal();
}
function updateCheckoutTotal() {
  const pickup = $('#delivery-select').value==='pickup';
  const fee = !pickup && subtotal()<5000 ? 300 : 0;
  $('#address-label').hidden = pickup; $('#order-address').required = !pickup;
  $('#checkout-total').innerHTML = `<p class="cart-delivery">Букеты: ${money(subtotal())} · ${pickup?'Самовывоз':'Доставка'}: ${money(fee)}</p><div class="cart-total"><span>Итого</span><span>${money(subtotal()+fee)}</span></div>`;
}
async function showAdmin() {
  if(user?.role!=='admin') return;
  $('#admin-panel').hidden=false;
  $('#admin-mode-description').textContent = isDemo ? 'Демо-админка: изменения видны только в этом браузере. На сервере доступ проверяется по роли администратора.' : 'Изменения сохраняются в общей базе магазина и видны всем посетителям этого сервера.';
  $('#admin-products').innerHTML = products.map(p=>`<div class="admin-row">${imageTag(p)}<div class="admin-name"><strong>${escape(p.name)}</strong><span>${money(p.price)} · ${escape(p.category)}</span></div><button data-edit="${p.id}">Редактировать</button><button class="delete" data-delete="${p.id}">Удалить</button></div>`).join('') || '<p>Товаров нет. Добавьте первый букет.</p>';
  $('#admin-orders').innerHTML = orderCards(await api('admin/orders'),true);
}
function productEditor(id) {
  const p = products.find(p=>p.id===id) || {name:'',price:'',category:'Сборные',tag:'',description:'',image:'favicon.svg'};
  editorImage = p.image;
  openModal(id?'Редактировать букет':'Новый букет',`<form class="stack" data-form="product" data-id="${id||''}"><label>Название<input name="name" value="${escape(p.name)}" maxlength="80" required></label><label>Цена в рублях<input name="price" type="number" value="${p.price}" min="1" max="1000000" step="1" required></label><label>Категория<input name="category" value="${escape(p.category)}" maxlength="40" required></label><label>Надпись на карточке · по желанию<input name="tag" value="${escape(p.tag)}" maxlength="24" placeholder="Например: Новинка"></label><label>Описание и состав<textarea name="description" maxlength="1200" rows="4" required>${escape(p.description)}</textarea></label><label>Фото с компьютера · до 1 МБ<input id="image-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif"></label><label>Или ссылка на изображение<input id="image-url" type="url" placeholder="https://…" value="${p.image.startsWith('https://')?escape(p.image):''}"></label><img id="image-preview" class="admin-preview" src="${escape(safeImage(p.image))}" alt="Предпросмотр фотографии"><button class="button secondary" id="remove-image" type="button">Убрать фотографию</button><p class="form-error" role="alert"></p><button class="button primary" type="submit">Сохранить букет</button></form>`);
}
$('#add-product').onclick=()=>productEditor();
// Одно место обработки кнопок помогает не дублировать обработчики после перерисовки.
document.addEventListener('click',async e=>{
  const b=e.target.closest('button,a'); if(!b) return;
  try {
    if(b.dataset.category){category=b.dataset.category;renderFilters();renderProducts();}
    if(b.dataset.add) addToCart(Number(b.dataset.add));
    if(b.dataset.view) viewProduct(Number(b.dataset.view));
    if(b.dataset.quantity){const p=cart.find(p=>p.id===Number(b.dataset.quantity));if(p)p.qty=Math.min(99,p.qty+Number(b.dataset.step));cart=cart.filter(p=>p.qty>0);saveCart();showCart();}
    if(b.dataset.remove){cart=cart.filter(p=>p.id!==Number(b.dataset.remove));saveCart();showCart();}
    if(b.hasAttribute('data-continue')){modal.close();location.hash='catalog';}
    if(b.hasAttribute('data-close'))modal.close();
    if(b.dataset.auth)authForm(b.dataset.auth==='register');
    if(b.hasAttribute('data-checkout'))showCheckout();
    if(b.hasAttribute('data-logout')){await api('logout','POST');user=null;pendingCheckout=false;syncUser();modal.close();toast('Вы вышли из аккаунта');}
    if(b.hasAttribute('data-demo-admin')){({user}=await api('demo-admin','POST'));syncUser();modal.close();await showAdmin();location.hash='admin-panel';}
    if(b.hasAttribute('data-admin')){modal.close();await showAdmin();location.hash='admin-panel';}
    if(b.dataset.edit)productEditor(Number(b.dataset.edit));
    if(b.dataset.delete){const p=products.find(p=>p.id===Number(b.dataset.delete));openModal('Удалить букет?',`<p>Убрать «${escape(p.name)}» из каталога? Оформленные заказы сохранят свой состав.</p><button class="button dark full" data-confirm-delete="${p.id}">Да, удалить</button><button class="button secondary full" data-close>Отмена</button>`);}
    if(b.dataset.confirmDelete){b.disabled=true;await api('admin/products/'+b.dataset.confirmDelete,'DELETE');await reloadProducts();modal.close();await showAdmin();toast('Букет удалён');}
    if(b.id==='remove-image'){editorImage='favicon.svg';$('#image-url').value='';$('#image-file').value='';$('#image-preview').src=editorImage;}
  } catch(error){b.disabled=false;toast(error.message,true);}
});
document.addEventListener('change',async e=>{
  try {
    if(e.target.id==='delivery-select') updateCheckoutTotal();
    if(e.target.dataset.status){e.target.disabled=true;await api('admin/orders/'+e.target.dataset.status,'PUT',{status:e.target.value});toast('Статус сохранён');}
    if(e.target.id==='image-url'){editorImage=e.target.value.trim()||'favicon.svg';$('#image-preview').src=safeImage(editorImage);}
    if(e.target.id==='image-file') {
      const file=e.target.files[0];if(!file)return;
      if(file.size>1000000||!['image/png','image/jpeg','image/webp','image/gif'].includes(file.type)){e.target.value='';throw new Error('Выберите PNG, JPG, WebP или GIF размером до 1 МБ.');}
      editorImage=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Не удалось прочитать файл.'));reader.readAsDataURL(file);});
      $('#image-url').value='';$('#image-preview').src=editorImage;
    }
  } catch(error){toast(error.message,true);} finally {if(e.target.dataset.status)e.target.disabled=false;}
});
document.addEventListener('submit',async e=>{
  const form=e.target;if(!form.dataset.form)return;e.preventDefault();
  const button=form.querySelector('button[type=submit]');button.disabled=true;
  const message=form.querySelector('.form-error');message.textContent='';
  const fields=Object.fromEntries(new FormData(form));
  try {
    if(form.dataset.form==='auth') {
      fields.consent=fields.consent==='on';
      ({user}=await api(form.dataset.register==='true'?'register':'login','POST',fields));syncUser();
      if(pendingCheckout){pendingCheckout=false;showCheckout();}else await showAccount();
      toast('Вы вошли в аккаунт');
    }
    if(form.dataset.form==='checkout') {
      const order=await api('orders','POST',{...fields,items:cart.map(p=>({id:p.id,qty:p.qty}))});cart=[];saveCart();
      openModal('Заказ принят!',`<div class="success-icon">✿</div><p>Заказ <strong>№${order.id}</strong> сохранён. Итог: <strong>${money(order.total)}</strong>.</p><p>Дата получения: ${escape(order.details.date)}.<br>${escape(order.details.address)}</p><p class="form-note">Статус можно посмотреть в личном кабинете. Реальная доставка и оплата не выполняются.</p><button class="button primary full" data-continue>Вернуться к букетам</button>`);
    }
    if(form.dataset.form==='product') {
      const id=form.dataset.id;await api('admin/products'+(id?'/'+id:''),id?'PUT':'POST',{...fields,price:Number(fields.price),image:editorImage});
      await reloadProducts();modal.close();await showAdmin();toast('Букет сохранён');
    }
  } catch(error){message.textContent=error.message;}finally{button.disabled=false;}
});
async function reloadProducts() {
  products=await api('products');
  const length=cart.length;cart=cart.filter(item=>products.some(p=>p.id===item.id));
  if(cart.length!==length)toast('Удалённые из каталога букеты убраны из корзины');
  renderFilters();renderProducts();saveCart();
}
try { ({user}=await api('session'));await reloadProducts();syncUser(); }
catch(error){$('#products').innerHTML=`<p class="empty">${escape(error.message)}</p>`;toast(error.message,true);}

// Блок появляется один раз, когда посетитель до него прокручивает страницу.
if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  const observer = new IntersectionObserver(entries=>{
    entries.forEach(entry=>{
      if (entry.isIntersecting) {
        entry.target.classList.remove('reveal-pending');
        entry.target.classList.add('reveal-visible');
        observer.unobserve(entry.target);
      }
    });
  },{threshold:0.08});
  document.querySelectorAll('.about,.delivery,.care,.contact-banner').forEach(section=>{
    section.classList.add('reveal-pending');observer.observe(section);
  });
}
