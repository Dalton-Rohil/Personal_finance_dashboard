import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const dir=process.env.NOIR_DATA_DIR||path.resolve('data');
fs.mkdirSync(dir,{recursive:true});
export const db=new Database(path.join(dir,'finance.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL COLLATE NOCASE UNIQUE,
  display_name TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('admin','user')),
  active INTEGER NOT NULL DEFAULT 1,
  must_change_pin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS user_settings (
  user_id INTEGER NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY(user_id,key),
  FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS user_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  opening_balance_paise INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS user_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  icon TEXT,
  UNIQUE(owner_id,name,type),
  FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS user_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  type TEXT NOT NULL,
  category_id INTEGER,
  amount_paise INTEGER NOT NULL CHECK(amount_paise>=0),
  account_id INTEGER,
  description TEXT NOT NULL,
  notes TEXT DEFAULT '',
  tags TEXT DEFAULT '',
  recurring INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(category_id) REFERENCES user_categories(id),
  FOREIGN KEY(account_id) REFERENCES user_accounts(id)
);
CREATE TABLE IF NOT EXISTS user_budgets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  month TEXT NOT NULL,
  category_id INTEGER NOT NULL,
  amount_paise INTEGER NOT NULL CHECK(amount_paise>=0),
  UNIQUE(owner_id,month,category_id),
  FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(category_id) REFERENCES user_categories(id)
);
CREATE TABLE IF NOT EXISTS user_goals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  target_paise INTEGER NOT NULL,
  saved_paise INTEGER NOT NULL DEFAULT 0,
  target_date TEXT,
  color TEXT DEFAULT '#F2A65A',
  FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS user_investments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  institution TEXT,
  invested_paise INTEGER NOT NULL,
  current_paise INTEGER NOT NULL,
  purchase_date TEXT NOT NULL,
  notes TEXT DEFAULT '',
  FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS user_debts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('debt','lent','borrowed')),
  original_paise INTEGER NOT NULL,
  outstanding_paise INTEGER NOT NULL,
  interest_rate REAL DEFAULT 0,
  due_date TEXT,
  status TEXT DEFAULT 'active',
  notes TEXT DEFAULT '',
  FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS user_closed_months (
  owner_id INTEGER NOT NULL,
  month TEXT NOT NULL,
  closed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(owner_id,month),
  FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_user_transactions_owner_date ON user_transactions(owner_id,date);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);
`);

const expenseCategories=['Housing','Utilities','Groceries','Dining','Transport','Healthcare','Education','Insurance','Shopping','Entertainment','Travel','Subscriptions','Taxes','EMI payments','Miscellaneous'];
const incomeCategories=['Salary','Business income','Freelance income','Rent','Interest','Dividends','Bonuses','Gifts','Refunds','Other income'];

export const initialiseUser=db.transaction((userId:number)=>{
  const account=db.prepare('INSERT INTO user_accounts(owner_id,name,type,opening_balance_paise) VALUES(?,?,?,0)');
  account.run(userId,'Primary bank','Bank');
  account.run(userId,'Cash','Cash');
  const category=db.prepare('INSERT INTO user_categories(owner_id,name,type) VALUES(?,?,?)');
  incomeCategories.forEach(name=>category.run(userId,name,'income'));
  expenseCategories.forEach(name=>category.run(userId,name,'expense'));
  db.prepare("INSERT INTO user_settings(user_id,key,value) VALUES(?, 'currency', 'INR')").run(userId);
});

db.prepare("DELETE FROM sessions WHERE datetime(expires_at) < datetime('now')").run();
