// Простой HTTP-сервер: раздаёт сайт, проверяет вход и сохраняет изменения в SQLite.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { db, root, passwordHash, passwordMatches, publicUser, tokenHash } from './store.mjs';

const argument = name => { const i = process.argv.indexOf(name); return i >= 0 ? process.argv[i+1] : undefined; };
const port = Number(argument('--port') || process.env.PORT || 3000);
const sessionAge = 7 * 24 * 60 * 60 * 1000;
const statuses = ['Новый', 'Собираем', 'В пути', 'Готов к выдаче', 'Выполнен', 'Отменён'];
const attempts = new Map();
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function text(value, max = 500) { return typeof value === 'string' ? value.trim().slice(0, max) : ''; }
function json(res, value, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}
async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) fail('Ожидается JSON.', 415);
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1500000) fail('Слишком большой файл. Выберите изображение до 1 МБ.', 413);
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { fail('Не удалось прочитать данные.'); }
}
function currentUser(req) {
  const token = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith('lyutik_session='))?.split('=')[1];
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  return db.prepare('SELECT u.* FROM users u JOIN sessions s ON u.id=s.user_id WHERE s.token=? AND s.expires>?')
    .get(tokenHash(token), Date.now()) || null;
}
function signIn(req, res, user) {
  db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now());
  const token = randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(tokenHash(token), user.id, Date.now() + sessionAge);
  const secure = req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('Set-Cookie', `lyutik_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800${secure ? '; Secure' : ''}`);
}
function requireUser(user, admin = false) {
  if (!user) fail('Сначала войдите в аккаунт.', 401);
  if (admin && user.role !== 'admin') fail('Доступ только администратору.', 403);
}
function checkRate(req) {
  const now = Date.now(), key = req.socket.remoteAddress;
  // Не доверяем присланному пользователем X-Forwarded-For.
  if (attempts.size > 2000) for (const [k,v] of attempts) if (now > v.until) attempts.delete(k);
  let entry = attempts.get(key);
  if (!entry || now > entry.until) { entry = { count: 0, until: now + 15 * 60000 }; attempts.set(key, entry); }
  if (++entry.count > 25) fail('Слишком много попыток. Попробуйте через 15 минут.', 429);
}
function validImage(value) {
  const image = text(value, 1400000);
  if (!image) return 'favicon.svg';
  if (/^(bouquet-[1-8]\.jpg(?:\?v=\d+)?|favicon\.svg)$/.test(image)) return image;
  if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(image)) return image;
  try { const u = new URL(image); if (u.protocol === 'https:' && !u.username && !u.password) return u.href; } catch {}
  fail('Изображение: выберите файл PNG/JPG/WebP/GIF или ссылку https.');
}
function validProduct(b) {
  const p = { name:text(b.name,80), category:text(b.category,40), price:Number(b.price), description:text(b.description,1200), image:validImage(b.image), tag:text(b.tag,24) };
  if (!p.name || !p.category || !p.description || !Number.isInteger(p.price) || p.price < 1 || p.price > 1000000) fail('Проверьте название, категорию, описание и цену (1–1 000 000 ₽).');
  return p;
}
function orderView(row) { return { ...row, details:JSON.parse(row.details) }; }
function createOrder(b, user) {
  if (!Array.isArray(b.items) || b.items.length < 1 || b.items.length > 30) fail('Корзина пуста или содержит слишком много товаров.');
  const seen = new Set();
  const items = b.items.map(item => {
    const id = Number(item.id), qty = Number(item.qty);
    if (!Number.isInteger(id) || !Number.isInteger(qty) || qty < 1 || qty > 99 || seen.has(id)) fail('Некорректное количество товара.');
    seen.add(id);
    const p = db.prepare('SELECT * FROM products WHERE id=?').get(id);
    if (!p) fail('Один из букетов удалён. Обновите корзину.');
    return { id:p.id, name:p.name, price:p.price, qty };
  });
  const delivery = b.delivery === 'pickup' ? 'pickup' : b.delivery === 'courier' ? 'courier' : '';
  const payment = ['cash','card'].includes(b.payment) ? b.payment : '';
  const name = text(b.name,80), phone = text(b.phone,30), address = text(b.address,250), date = text(b.date,10), card = text(b.card,500);
  const today = new Date().toLocaleDateString('en-CA', { timeZone:'Europe/Kaliningrad' });
  const validDate = /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date;
  if (!delivery || !payment || !name || !/^[+\d\s()\-]{7,30}$/.test(phone) || (phone.match(/\d/g)||[]).length < 7 || !validDate || date < today || date > String(Number(today.slice(0,4))+1)+today.slice(4) || (delivery==='courier' && address.length<5)) fail('Заполните имя, телефон, дату и адрес доставки. Дата — от сегодня до года вперёд.');
  const subtotal = items.reduce((sum,p)=>sum+p.price*p.qty,0);
  const fee = delivery === 'courier' && subtotal < 5000 ? 300 : 0;
  const details = { name,phone,address:delivery==='pickup' ? 'Самовывоз: Цветочная, 7' : address,date,card,delivery,payment,items,subtotal,fee };
  const result = db.prepare('INSERT INTO orders(user_id,created,status,total,details) VALUES(?,?,?,?,?)')
    .run(user.id, new Date().toISOString(), 'Новый', subtotal+fee, JSON.stringify(details));
  return orderView(db.prepare('SELECT * FROM orders WHERE id=?').get(result.lastInsertRowid));
}
async function api(req,res,path) {
  const method = req.method, user = currentUser(req);
  if (!['GET','HEAD'].includes(method) && req.headers.origin) {
    const expected = process.env.PUBLIC_ORIGIN;
    if (new URL(req.headers.origin).host !== req.headers.host && req.headers.origin !== expected) fail('Запрос с другого сайта отклонён.',403);
  }
  if (path === '/api/session' && method === 'GET') return json(res,{user:publicUser(user)});
  if (path === '/api/products' && method === 'GET') return json(res,db.prepare('SELECT * FROM products ORDER BY id').all());
  if (['/api/register','/api/login'].includes(path) && method === 'POST') {
    checkRate(req);
    const b = await body(req), email = text(b.email,200).toLowerCase(), password = typeof b.password === 'string' ? b.password : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 8 || password.length > 128) fail('Введите email и пароль от 8 до 128 символов.');
    let account = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    if (path === '/api/register') {
      const name = text(b.name,60);
      if (!name || b.consent !== true) fail('Введите имя и подтвердите использование данных.');
      if (account) fail('Этот email уже зарегистрирован.',409);
      const hashed = await passwordHash(password);
      try { db.prepare('INSERT INTO users(name,email,password) VALUES(?,?,?)').run(name,email,hashed); }
      catch (e) { if (String(e.message).includes('UNIQUE')) fail('Этот email уже зарегистрирован.',409); throw e; }
      account = db.prepare('SELECT * FROM users WHERE email=?').get(email);
    } else if (!account || !await passwordMatches(password,account.password)) fail('Неверный email или пароль.',401);
    signIn(req,res,account);
    return json(res,{user:publicUser(account)});
  }
  if (path === '/api/logout' && method === 'POST') {
    requireUser(user);
    const token = (req.headers.cookie||'').match(/(?:^|;\s*)lyutik_session=([a-f0-9]+)/)?.[1];
    if (token) db.prepare('DELETE FROM sessions WHERE token=?').run(tokenHash(token));
    res.setHeader('Set-Cookie','lyutik_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    return json(res,{ok:true});
  }
  if (path === '/api/orders') {
    requireUser(user);
    if (method === 'GET') return json(res,db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC').all(user.id).map(orderView));
    if (method === 'POST') return json(res,createOrder(await body(req),user),201);
  }
  if (path.startsWith('/api/admin/')) {
    requireUser(user,true);
    if (path === '/api/admin/orders' && method === 'GET') return json(res,db.prepare('SELECT * FROM orders ORDER BY id DESC').all().map(orderView));
    const orderId = path.match(/^\/api\/admin\/orders\/(\d+)$/)?.[1];
    if (orderId && method === 'PUT') {
      const b = await body(req);
      if (!statuses.includes(b.status)) fail('Неизвестный статус заказа.');
      const result = db.prepare('UPDATE orders SET status=? WHERE id=?').run(b.status,orderId);
      if (!result.changes) fail('Заказ не найден.',404);
      return json(res,{ok:true});
    }
    const productId = path.match(/^\/api\/admin\/products\/(\d+)$/)?.[1];
    if ((path === '/api/admin/products' && method === 'POST') || (productId && method === 'PUT')) {
      const p = validProduct(await body(req));
      const fields = [p.name,p.category,p.price,p.description,p.image,p.tag];
      if (productId) {
        if (!db.prepare('UPDATE products SET name=?,category=?,price=?,description=?,image=?,tag=? WHERE id=?').run(...fields,productId).changes) fail('Букет не найден.',404);
        return json(res,{...p,id:Number(productId)});
      }
      const result = db.prepare('INSERT INTO products(name,category,price,description,image,tag) VALUES(?,?,?,?,?,?)').run(...fields);
      return json(res,{...p,id:Number(result.lastInsertRowid)},201);
    }
    if (productId && method === 'DELETE') {
      if (!db.prepare('DELETE FROM products WHERE id=?').run(productId).changes) fail('Букет не найден.',404);
      return json(res,{ok:true});
    }
  }
  fail('Маршрут не найден.',404);
}
const allowedFiles = /^(index\.html|style\.css|app\.js|demo\.js|catalog\.json|favicon\.svg|SOURCES\.md|bouquet-[1-8]\.jpg)$/;
const types = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.jpg':'image/jpeg','.svg':'image/svg+xml','.md':'text/plain; charset=utf-8'};
const server = createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self' https: data:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");
  try {
    const path = new URL(req.url,'http://local').pathname;
    if (path.startsWith('/api/')) return await api(req,res,path);
    if (!['GET','HEAD'].includes(req.method)) fail('Метод не поддерживается.',405);
    const file = path==='/' ? 'index.html' : path.slice(1);
    if (!allowedFiles.test(file)) { res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'}); return res.end('Страница не найдена.'); }
    const bytes = await readFile(join(root,file));
    res.writeHead(200,{'Content-Type':types[extname(file)]});
    res.end(req.method==='HEAD' ? undefined : bytes);
  } catch(e) { if (!e.status) console.error('Ошибка сервера:',e.message); json(res,{error:e.status ? e.message : 'Ошибка сервера. Попробуйте ещё раз.'},e.status||500); }
});
server.listen(port,argument('--host')||process.env.HOST||'0.0.0.0',()=>console.log(`Лютик открыт: http://localhost:${port}`));
function stop(){server.close(()=>{db.close();process.exit(0);});}
process.on('SIGTERM',stop);process.on('SIGINT',stop);
