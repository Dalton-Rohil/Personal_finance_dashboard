import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
const dir=process.env.NOIR_DATA_DIR||path.resolve('data'); fs.mkdirSync(dir,{recursive:true});
export const db=new Database(path.join(dir,'finance.db'));
db.pragma('journal_mode = WAL'); db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS people (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,initials TEXT NOT NULL,color TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS accounts (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,type TEXT NOT NULL,opening_balance_paise INTEGER NOT NULL DEFAULT 0,active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,type TEXT NOT NULL,icon TEXT,UNIQUE(name,type));
CREATE TABLE IF NOT EXISTS transactions (id INTEGER PRIMARY KEY AUTOINCREMENT,date TEXT NOT NULL,type TEXT NOT NULL,category_id INTEGER,amount_paise INTEGER NOT NULL CHECK(amount_paise>=0),account_id INTEGER,description TEXT NOT NULL,notes TEXT DEFAULT '',tags TEXT DEFAULT '',recurring INTEGER NOT NULL DEFAULT 0,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(category_id) REFERENCES categories(id),FOREIGN KEY(account_id) REFERENCES accounts(id));
CREATE TABLE IF NOT EXISTS transaction_people (transaction_id INTEGER NOT NULL,person_id INTEGER NOT NULL,PRIMARY KEY(transaction_id,person_id),FOREIGN KEY(transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,FOREIGN KEY(person_id) REFERENCES people(id));
CREATE TABLE IF NOT EXISTS budgets (id INTEGER PRIMARY KEY AUTOINCREMENT,month TEXT NOT NULL,category_id INTEGER NOT NULL,person_id INTEGER,amount_paise INTEGER NOT NULL CHECK(amount_paise>=0),UNIQUE(month,category_id,person_id));
CREATE TABLE IF NOT EXISTS goals (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,person_id INTEGER,target_paise INTEGER NOT NULL,saved_paise INTEGER NOT NULL DEFAULT 0,target_date TEXT,color TEXT DEFAULT '#F2A65A');
CREATE TABLE IF NOT EXISTS investments (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,type TEXT NOT NULL,person_id INTEGER,institution TEXT,invested_paise INTEGER NOT NULL,current_paise INTEGER NOT NULL,purchase_date TEXT NOT NULL,notes TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS debts (id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('debt','lent','borrowed')),person_id INTEGER,original_paise INTEGER NOT NULL,outstanding_paise INTEGER NOT NULL,interest_rate REAL DEFAULT 0,due_date TEXT,status TEXT DEFAULT 'active',notes TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS closed_months (month TEXT PRIMARY KEY,closed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
`);
const count=(db.prepare('SELECT COUNT(*) c FROM people').get() as {c:number}).c;
if(!count){
 const addPerson=db.prepare('INSERT INTO people(name,initials,color) VALUES(?,?,?)');
 [['Arjun','AK','#F2A65A'],['Mira','MK','#B8A1FF'],['Rohan','RK','#69D2C0'],['Tara','TK','#FF8A90']].forEach(p=>addPerson.run(...p));
 const addAccount=db.prepare('INSERT INTO accounts(name,type,opening_balance_paise) VALUES(?,?,?)'); addAccount.run('Family Current','Bank',18000000); addAccount.run('Household Cash','Cash',250000);
 const addCat=db.prepare('INSERT INTO categories(name,type) VALUES(?,?)');
 ['Salary','Freelance','Interest'].forEach(x=>addCat.run(x,'income')); ['Housing','Groceries','Utilities','Transport','Dining','Healthcare','Education','Shopping','Entertainment','EMI payments'].forEach(x=>addCat.run(x,'expense'));
 const tx=db.prepare('INSERT INTO transactions(date,type,category_id,amount_paise,account_id,description,recurring) VALUES(?,?,?,?,?,?,?)');
 const link=db.prepare('INSERT INTO transaction_people VALUES(?,?)'); const cats=db.prepare('SELECT id,name FROM categories').all() as {id:number,name:string}[]; const map=Object.fromEntries(cats.map(c=>[c.name,c.id]));
 const samples=[['2026-07-01','income','Salary',18500000,'Monthly salary',1,1],['2026-07-02','expense','Housing',4200000,'Apartment rent',1,1],['2026-07-04','expense','Groceries',1285000,'Monthly provisions',0,2],['2026-07-06','expense','Utilities',465000,'Electricity & internet',1,3],['2026-07-10','income','Freelance',3200000,'Brand consultation',0,2],['2026-07-12','expense','Dining',385000,'Sunday lunch',0,4],['2026-06-01','income','Salary',18000000,'Monthly salary',1,1],['2026-06-03','expense','Housing',4200000,'Apartment rent',1,1],['2026-06-08','expense','Groceries',1160000,'Monthly provisions',0,2]] as const;
 samples.forEach(s=>{const r=tx.run(s[0],s[1],map[s[2]],s[3],1,s[4],s[5]); link.run(r.lastInsertRowid,s[6]);});
 db.prepare('INSERT INTO budgets(month,category_id,amount_paise) VALUES(?,?,?)').run('2026-07',map.Groceries,1800000);
 db.prepare('INSERT INTO goals(name,person_id,target_paise,saved_paise,target_date) VALUES(?,?,?,?,?)').run('Emergency reserve',1,12000000,7600000,'2026-12-31');
 db.prepare('INSERT INTO investments(name,type,person_id,institution,invested_paise,current_paise,purchase_date) VALUES(?,?,?,?,?,?,?)').run('Index portfolio','Mutual fund',1,'Zerodha',8500000,9360000,'2025-04-01');
 db.prepare('INSERT INTO debts(name,kind,person_id,original_paise,outstanding_paise,interest_rate,due_date) VALUES(?,?,?,?,?,?,?)').run('Home renovation loan','debt',1,5000000,3250000,9.4,'2027-02-01');
 db.prepare("INSERT OR IGNORE INTO settings VALUES('currency','INR'),('appName','Noir Ledger')").run();
}
