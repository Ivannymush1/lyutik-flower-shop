// База данных создаётся автоматически. Node.js 24: дополнительные пакеты не нужны.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';

export const root = dirname(fileURLToPath(import.meta.url));
const directory = process.env.DATA_DIR || join(root, 'data');
mkdirSync(directory, { recursive: true });
export const db = new DatabaseSync(join(directory, 'shop.sqlite'));
db.exec(`PRAGMA journal_mode=WAL;
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'customer'
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, category TEXT NOT NULL,
    price INTEGER NOT NULL, description TEXT NOT NULL, image TEXT NOT NULL, tag TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id),
    created TEXT NOT NULL, status TEXT NOT NULL, total INTEGER NOT NULL, details TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);
if (!db.prepare("SELECT value FROM settings WHERE key='seeded'").get()) {
  const insert = db.prepare('INSERT INTO products(id,name,category,price,description,image,tag) VALUES(?,?,?,?,?,?,?)');
  db.exec('BEGIN');
  try {
    for (const p of JSON.parse(readFileSync(join(root, 'catalog.json'), 'utf8'))) {
      insert.run(p.id, p.name, p.category, p.price, p.description, p.image, p.tag);
    }
    db.prepare("INSERT INTO settings VALUES('seeded','yes')").run();
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
// Новые композиции заменяют только исходные, не отредактированные владельцем карточки.
if (!db.prepare("SELECT value FROM settings WHERE key='catalog-v2'").get()) {
  const originalNames={3:'Лимонный сорбет',4:'Тёплые слова',5:'Письмо из лета',8:'Тихая радость'};
  const update=db.prepare('UPDATE products SET name=?,category=?,description=?,image=? WHERE id=? AND name=? AND image=?');
  db.exec('BEGIN');
  try {
    for (const p of JSON.parse(readFileSync(join(root,'catalog.json'),'utf8'))) {
      if (originalNames[p.id]) update.run(p.name,p.category,p.description,p.image,p.id,originalNames[p.id],`bouquet-${p.id}.jpg`);
    }
    db.prepare("INSERT INTO settings VALUES('catalog-v2','yes')").run();
    db.exec('COMMIT');
  } catch(e) { db.exec('ROLLBACK');throw e; }
}
const derive = promisify(scrypt);
export const tokenHash = value => createHash('sha256').update(value).digest('hex');
export async function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt, 64);
  return `${salt}:${key.toString('hex')}`;
}
export async function passwordMatches(password, saved) {
  const [salt, hex] = saved.split(':');
  const key = await derive(password, salt, 64);
  return timingSafeEqual(key, Buffer.from(hex, 'hex'));
}
export function publicUser(user) {
  return user ? { id: user.id, name: user.name, email: user.email, role: user.role } : null;
}
