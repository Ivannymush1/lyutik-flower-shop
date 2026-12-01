// Выполните: npm run admin -- ваш-email. Пароль создаётся случайно, в Git не попадает.
import { randomBytes } from 'node:crypto';
import { db, passwordHash } from './store.mjs';
const email = (process.argv[2] || '').trim().toLowerCase();
if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Укажите email: npm run admin -- admin@lyutik.local');
  process.exit(1);
}
const password = randomBytes(15).toString('base64url');
db.prepare(`INSERT INTO users(name,email,password,role) VALUES(?,?,?,'admin')
  ON CONFLICT(email) DO UPDATE SET password=excluded.password,role='admin'`)
  .run('Администратор', email, await passwordHash(password));
const user = db.prepare('SELECT id FROM users WHERE email=?').get(email);
db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
console.log(`Администратор готов.\nEmail: ${email}\nПароль: ${password}\nСохраните пароль у себя. На сайте нажмите «Войти».`);
db.close();
