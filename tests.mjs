import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:net';

test('Регистрация, права, цены, каталог и сохранение в SQLite',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'lyutik-test-'));
  const reservation=createServer();await new Promise(r=>reservation.listen(0,'127.0.0.1',r));
  const port=reservation.address().port;await new Promise(r=>reservation.close(r));
  let child;
  async function start(){
    child=spawn(process.execPath,['server.mjs'],{cwd:new URL('.',import.meta.url),env:{...process.env,PORT:String(port),DATA_DIR:dir},stdio:['ignore','pipe','pipe']});
    await new Promise((resolve,reject)=>{child.stdout.once('data',resolve);child.once('exit',code=>reject(new Error('Сервер завершился: '+code)));child.once('error',reject);});
  }
  async function stop(){if(child&&child.exitCode===null){child.kill('SIGTERM');await new Promise(r=>child.once('exit',r));}}
  async function request(path,method='GET',data,cookie=''){
    const r=await fetch(`http://127.0.0.1:${port}/api/${path}`,{method,headers:{'Content-Type':'application/json',Cookie:cookie},body:data?JSON.stringify(data):undefined});
    return {status:r.status,data:await r.json(),cookie:r.headers.get('set-cookie')?.split(';')[0]};
  }
  let alice,bob,productId,orderId;
  try{
    await start();
    await t.test('Регистрация не позволяет назначить себе роль администратора',async()=>{
      alice=await request('register','POST',{name:'Тест А',email:'alice@example.test',password:'test-password-only',consent:true,role:'admin'});
      assert.equal(alice.status,200);assert.equal(alice.data.user.role,'customer');assert.ok(alice.cookie);
      assert.equal((await request('admin/products','POST',{},alice.cookie)).status,403);
      assert.equal((await request('admin/orders')).status,401);
      assert.equal((await request('register','POST',{name:'Повтор',email:'alice@example.test',password:'test-password-only',consent:true})).status,409);
      assert.equal((await request('login','POST',{email:'alice@example.test',password:'wrong-password'})).status,401);
    });
    await t.test('Цена заказа считается по базе, заказ виден только владельцу и админу',async()=>{
      const date=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Kaliningrad'});
      const order=await request('orders','POST',{name:'Получатель',phone:'+79000000000',date,delivery:'courier',address:'Тестовая улица, 7',payment:'card',items:[{id:1,qty:1,price:1}],total:1},alice.cookie);
      assert.equal(order.status,201);assert.equal(order.data.total,2790);orderId=order.data.id;
      bob=await request('register','POST',{name:'Тест Б',email:'bob@example.test',password:'test-password-only',consent:true});
      assert.equal((await request('orders','GET',undefined,bob.cookie)).data.length,0);
      assert.equal((await request('orders','POST',{items:[{id:1,qty:-1}]},alice.cookie)).status,400);
    });
    await t.test('Создание, изменение и удаление товара доступны администратору',async()=>{
      const db=new DatabaseSync(join(dir,'shop.sqlite'));db.prepare("UPDATE users SET role='admin' WHERE email=?").run('alice@example.test');db.close();
      const p={name:'Тестовый букет',category:'Тест',price:1200,description:'Для автоматической проверки.',image:'bouquet-1.jpg',tag:'Тест'};
      const result=await request('admin/products','POST',p,alice.cookie);assert.equal(result.status,201);productId=result.data.id;
      assert.equal((await request('admin/products/'+productId,'PUT',{...p,image:'javascript:alert(1)'},alice.cookie)).status,400);
      assert.equal((await request('admin/products/'+productId,'PUT',{...p,price:1500,image:'data:image/png;base64,iVBORw0KGgo='},alice.cookie)).status,200);
      assert.equal((await request('admin/orders/'+orderId,'PUT',{status:'Собираем'},alice.cookie)).status,200);
      assert.equal((await request('admin/orders/'+orderId,'PUT',{status:'Несуществующий'},alice.cookie)).status,400);
      assert.equal((await request('admin/orders','GET',undefined,alice.cookie)).data[0].status,'Собираем');
    });
    await t.test('После перезапуска сохраняются пользователи, сессии, товары и заказы',async()=>{
      await stop();await start();
      assert.equal((await request('session','GET',undefined,alice.cookie)).data.user.role,'admin');
      assert.equal((await request('products')).data.find(p=>p.id===productId).price,1500);
      assert.equal((await request('orders','GET',undefined,alice.cookie)).data[0].status,'Собираем');
      assert.equal((await request('admin/products/'+productId,'DELETE',undefined,alice.cookie)).status,200);
      assert.equal((await request('products')).data.length,8);
    });
    await t.test('Неизвестные страницы и внутренние файлы закрыты; выход завершает сессию',async()=>{
      for(const path of ['/no-such-page','/server.mjs','/data/shop.sqlite','/assets/nope.js'])assert.equal((await fetch(`http://127.0.0.1:${port}${path}`)).status,404);
      const csrf=await fetch(`http://127.0.0.1:${port}/api/logout`,{method:'POST',headers:{Origin:'https://another-site.example',Cookie:alice.cookie}});assert.equal(csrf.status,403);
      assert.equal((await request('logout','POST',{},alice.cookie)).status,200);
      assert.equal((await request('session','GET',undefined,alice.cookie)).data.user,null);
    });
  }finally{await stop();await rm(dir,{recursive:true,force:true});}
});
