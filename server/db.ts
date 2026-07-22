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
CREATE TABLE IF NOT EXISTS user_savings_funds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  account_id INTEGER NOT NULL,
  opening_balance_paise INTEGER NOT NULL DEFAULT 0 CHECK(opening_balance_paise>=0),
  monthly_target_paise INTEGER NOT NULL DEFAULT 0 CHECK(monthly_target_paise>=0),
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','archived')),
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(account_id) REFERENCES user_accounts(id)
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
CREATE TABLE IF NOT EXISTS user_investment_valuations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  investment_id INTEGER NOT NULL,
  date TEXT NOT NULL,
  value_paise INTEGER NOT NULL CHECK(value_paise>=0),
  notes TEXT DEFAULT '',
  through_transaction_id INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(investment_id) REFERENCES user_investments(id) ON DELETE CASCADE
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
CREATE TABLE IF NOT EXISTS user_loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  lender TEXT NOT NULL,
  principal_paise INTEGER NOT NULL CHECK(principal_paise>0),
  opening_paid_paise INTEGER NOT NULL DEFAULT 0 CHECK(opening_paid_paise>=0),
  emi_paise INTEGER NOT NULL DEFAULT 0 CHECK(emi_paise>=0),
  interest_rate REAL NOT NULL DEFAULT 0,
  debit_account_id INTEGER NOT NULL,
  receive_account_id INTEGER,
  payment_method TEXT NOT NULL DEFAULT 'manual' CHECK(payment_method IN ('manual','autopay')),
  payment_day INTEGER,
  start_date TEXT NOT NULL,
  end_date TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')),
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(owner_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY(debit_account_id) REFERENCES user_accounts(id),
  FOREIGN KEY(receive_account_id) REFERENCES user_accounts(id)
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

// Version 2 migrations are additive so an installed user's login and ledger survive upgrades.
const columns=(table:string)=>new Set((db.prepare(`PRAGMA table_info(${table})`).all() as any[]).map(column=>column.name));
const addColumn=(table:string,name:string,definition:string)=>{if(!columns(table).has(name))db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`)};
addColumn('user_accounts','institution',"TEXT DEFAULT ''");
addColumn('user_accounts','last_four',"TEXT DEFAULT ''");
addColumn('user_accounts','created_at','TEXT');
addColumn('user_transactions','to_account_id','INTEGER REFERENCES user_accounts(id)');
addColumn('user_transactions','goal_id','INTEGER REFERENCES user_goals(id)');
addColumn('user_transactions','savings_fund_id','INTEGER REFERENCES user_savings_funds(id)');
addColumn('user_transactions','debt_id','INTEGER REFERENCES user_debts(id)');
addColumn('user_transactions','loan_id','INTEGER REFERENCES user_loans(id)');
addColumn('user_transactions','investment_id','INTEGER REFERENCES user_investments(id)');
addColumn('user_transactions','principal_paise','INTEGER');
addColumn('user_goals','account_id','INTEGER REFERENCES user_accounts(id)');
addColumn('user_goals','status',"TEXT NOT NULL DEFAULT 'active'");
addColumn('user_goals','completed_at','TEXT');
addColumn('user_goals','notes',"TEXT DEFAULT ''");
addColumn('user_debts','account_id','INTEGER REFERENCES user_accounts(id)');
addColumn('user_debts','started_at','TEXT');
addColumn('user_investments','account_id','INTEGER REFERENCES user_accounts(id)');
addColumn('user_investments','payout_account_id','INTEGER REFERENCES user_accounts(id)');
addColumn('user_investments','sip_paise','INTEGER NOT NULL DEFAULT 0');
addColumn('user_investments','interest_rate','REAL NOT NULL DEFAULT 0');
addColumn('user_investments','maturity_date','TEXT');
addColumn('user_investments','status',"TEXT NOT NULL DEFAULT 'active'");
addColumn('user_investments','created_at','TEXT');
addColumn('user_investment_valuations','through_transaction_id','INTEGER NOT NULL DEFAULT 0');
db.prepare("UPDATE user_accounts SET type=lower(replace(type,' ','_'))").run();
db.prepare("UPDATE user_accounts SET created_at=COALESCE(created_at,CURRENT_TIMESTAMP)").run();
db.exec('CREATE INDEX IF NOT EXISTS idx_user_transactions_goal ON user_transactions(owner_id,goal_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_user_transactions_savings_fund ON user_transactions(owner_id,savings_fund_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_user_transactions_debt ON user_transactions(owner_id,debt_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_user_transactions_loan ON user_transactions(owner_id,loan_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_user_transactions_investment ON user_transactions(owner_id,investment_id)');
db.exec('CREATE INDEX IF NOT EXISTS idx_user_investment_valuations ON user_investment_valuations(owner_id,investment_id,date)');

const expenseCategories=['Housing','Utilities','Groceries','Dining','Transport','Healthcare','Education','Insurance','Shopping','Entertainment','Travel','Subscriptions','Taxes','EMI payments','Miscellaneous'];
const incomeCategories=['Salary','Business income','Freelance income','Rent','Interest','Dividends','Bonuses','Gifts','Refunds','Other income'];

export const initialiseUser=db.transaction((userId:number)=>{
  const account=db.prepare('INSERT INTO user_accounts(owner_id,name,type,opening_balance_paise) VALUES(?,?,?,0)');
  account.run(userId,'Cash','cash');
  const category=db.prepare('INSERT INTO user_categories(owner_id,name,type) VALUES(?,?,?)');
  incomeCategories.forEach(name=>category.run(userId,name,'income'));
  expenseCategories.forEach(name=>category.run(userId,name,'expense'));
  db.prepare("INSERT INTO user_settings(user_id,key,value) VALUES(?, 'currency', 'INR')").run(userId);
});

db.prepare("DELETE FROM sessions WHERE datetime(expires_at) < datetime('now')").run();
