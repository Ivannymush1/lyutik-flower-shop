// Только для GitHub Pages: имитация сервера в браузере. Это НЕ защита админки.
// Реальная регистрация, права и общая база находятся в server.mjs.
const key='lyutik-demo-v1';
let state;
try {state=JSON.parse(localStorage.getItem(key));}catch{}
if(!state)state={products:await (await fetch('catalog.json?v=2')).json(),users:[],user:null,orders:[],nextProduct:9,nextOrder:1};
// Обновляем исходные букеты, сохраняя аккаунты, заказы и ручные изменения.
if (!state.catalogVersion) {
  const originalNames={3:'Лимонный сорбет',4:'Тёплые слова',5:'Письмо из лета',8:'Тихая радость'};
  const fresh=await (await fetch('catalog.json?v=2')).json();
  state.products=state.products.map(product=>{
    const next=fresh.find(p=>p.id===product.id);
    if (!next || product.name!==originalNames[product.id] || product.image!==`bouquet-${product.id}.jpg`) return product;
    return {...product,name:next.name,category:next.category,description:next.description,image:next.image};
  });
  state.catalogVersion=2;
  localStorage.setItem(key,JSON.stringify(state));
}
const save=()=>localStorage.setItem(key,JSON.stringify(state));
const view=u=>u?{id:u.id,name:u.name,email:u.email,role:u.role}:null;
const digest=async password=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(password)))).map(b=>b.toString(16).padStart(2,'0')).join('');
const error=message=>{throw new Error(message);};
function requireUser(admin=false){if(!state.user)error('Сначала войдите в аккаунт.');if(admin&&state.user.role!=='admin')error('Нужен режим администратора.');}
export async function demoRequest(path,method,body={}) {
  let result;
  if(path==='session')return {user:view(state.user)};
  if(path==='products'&&method==='GET')return structuredClone(state.products);
  if(path==='register'||path==='login') {
    const email=(body.email||'').trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||(body.password||'').length<8)error('Введите email и пароль от 8 символов.');
    let user=state.users.find(u=>u.email===email);
    const hash=await digest(body.password);
    if(path==='register') {
      if(user)error('Этот email уже зарегистрирован.');
      if(!body.name?.trim()||!body.consent)error('Введите имя и подтвердите использование данных.');
      user={id:Date.now(),name:body.name.trim(),email,hash,role:'customer'};state.users.push(user);
    }else if(!user||hash!==user.hash)error('Неверный email или пароль.');
    state.user=view(user);result={user:view(user)};
  }else if(path==='logout'){state.user=null;result={ok:true};}
  else if(path==='demo-admin'){state.user={id:0,name:'Демо-администратор',email:'demo@lyutik.local',role:'admin'};result={user:state.user};}
  else if(path==='orders') {
    requireUser();
    if(method==='GET')return structuredClone(state.orders.filter(o=>o.user_id===state.user.id).reverse());
    const items=body.items.map(item=>{
      const p=state.products.find(p=>p.id===item.id);if(!p)error('Букет удалён из каталога.');
      if(!Number.isInteger(item.qty)||item.qty<1||item.qty>99)error('Проверьте количество.');
      return {id:p.id,name:p.name,price:p.price,qty:item.qty};
    });
    if(!items.length)error('Корзина пуста.');
    const subtotal=items.reduce((s,p)=>s+p.price*p.qty,0),fee=body.delivery==='courier'&&subtotal<5000?300:0;
    result={id:state.nextOrder++,user_id:state.user.id,created:new Date().toISOString(),status:'Новый',total:subtotal+fee,details:{...body,items,subtotal,fee,address:body.delivery==='pickup'?'Самовывоз: Цветочная, 7':body.address}};
    state.orders.push(result);
  }else if(path.startsWith('admin/')) {
    requireUser(true);
    if(path==='admin/orders'&&method==='GET')return structuredClone([...state.orders].reverse());
    const orderId=Number(path.match(/^admin\/orders\/(\d+)$/)?.[1]);
    const productId=Number(path.match(/^admin\/products\/(\d+)$/)?.[1]);
    if(orderId){const order=state.orders.find(o=>o.id===orderId);if(!order)error('Заказ не найден.');order.status=body.status;result={ok:true};}
    else if(method==='DELETE'){state.products=state.products.filter(p=>p.id!==productId);result={ok:true};}
    else {
      if(!body.name?.trim()||!body.category?.trim()||!body.description?.trim()||!Number.isInteger(body.price)||body.price<1||body.price>1000000)error('Проверьте название, описание, категорию и цену.');
      if(body.image&&!/^(bouquet-[1-8]\.jpg(?:\?v=\d+)?|favicon\.svg|https:\/\/|data:image\/(png|jpeg|webp|gif);base64,)/.test(body.image))error('Нужна ссылка https или файл изображения.');
      result={...body,id:productId||state.nextProduct++};
      if(productId)state.products=state.products.map(p=>p.id===productId?result:p);else state.products.push(result);
    }
  }else error('Действие не найдено.');
  try {save();}catch {error('Память браузера заполнена. Попробуйте фотографию меньшего размера.');}
  return structuredClone(result);
}
