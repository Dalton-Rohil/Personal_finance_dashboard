import express from'express';
import fs from'node:fs';
import path from'node:path';
import{db}from'./db.ts';
import{summarise}from'./calculations.ts';
import{calculateLedger}from'./ledger.ts';
import{auth,checkRateLimit,clearFailures,clearSession,createSession,createUser,hashPin,recordFailure,requireAdmin,requireAuth,validPin,validUsername,verifyPin}from'./auth.ts';

const app=express();
app.disable('x-powered-by');
app.use(express.json({limit:'2mb'}));
app.use(auth);

const publicUser=(user:any)=>({id:user.id,username:user.username,displayName:user.display_name,role:user.role,mustChangePin:!!user.must_change_pin});
const txSelect=`SELECT t.*,c.name category,a.name account,d.name to_account,g.name goal,f.name savings_fund,i.name investment,b.name debt,l.name loan FROM user_transactions t LEFT JOIN user_categories c ON c.id=t.category_id AND c.owner_id=t.owner_id LEFT JOIN user_accounts a ON a.id=t.account_id AND a.owner_id=t.owner_id LEFT JOIN user_accounts d ON d.id=t.to_account_id AND d.owner_id=t.owner_id LEFT JOIN user_goals g ON g.id=t.goal_id AND g.owner_id=t.owner_id LEFT JOIN user_savings_funds f ON f.id=t.savings_fund_id AND f.owner_id=t.owner_id LEFT JOIN user_investments i ON i.id=t.investment_id AND i.owner_id=t.owner_id LEFT JOIN user_debts b ON b.id=t.debt_id AND b.owner_id=t.owner_id LEFT JOIN user_loans l ON l.id=t.loan_id AND l.owner_id=t.owner_id WHERE t.owner_id=?`;
const owns=(table:string,id:number,userId:number)=>!!db.prepare(`SELECT 1 FROM ${table} WHERE id=? AND owner_id=?`).get(id,userId);
const accountTypes=new Set(['bank','cash','credit_card']);
const investmentTypes=new Set(['stock_portfolio','mutual_fund','fixed_deposit','recurring_deposit','bond','other']);
const debtBalance=(debt:any,userId:number,excludeTransactionId?:number)=>{
  const paid=db.prepare("SELECT COALESCE(SUM(amount_paise),0) paid FROM user_transactions WHERE owner_id=? AND debt_id=? AND type IN ('debt_repayment','loan_repayment_received') AND (? IS NULL OR id<>?)").get(userId,debt.id,excludeTransactionId??null,excludeTransactionId??null) as any;
  return Math.max(0,Number(debt.outstanding_paise||0)-Number(paid.paid||0));
};
const loanBalance=(loan:any,userId:number,excludeTransactionId?:number)=>{
  const paid=db.prepare("SELECT COALESCE(SUM(COALESCE(principal_paise,amount_paise)),0) paid FROM user_transactions WHERE owner_id=? AND loan_id=? AND type='loan_repayment_made' AND (? IS NULL OR id<>?)").get(userId,loan.id,excludeTransactionId??null,excludeTransactionId??null) as any;
  return Math.max(0,Number(loan.principal_paise||0)-Number(loan.opening_paid_paise||0)-Number(paid.paid||0));
};
const syncLinkedStatuses=(userId:number,debtId?:number|null,loanId?:number|null)=>{
  if(debtId){const debt=db.prepare('SELECT * FROM user_debts WHERE id=? AND owner_id=?').get(debtId,userId) as any;if(debt)db.prepare('UPDATE user_debts SET status=? WHERE id=? AND owner_id=?').run(debtBalance(debt,userId)<=0?'settled':'active',debt.id,userId)}
  if(loanId){const loan=db.prepare('SELECT * FROM user_loans WHERE id=? AND owner_id=?').get(loanId,userId) as any;if(loan)db.prepare('UPDATE user_loans SET status=? WHERE id=? AND owner_id=?').run(loanBalance(loan,userId)<=0?'closed':'active',loan.id,userId)}
};

app.get('/api/auth/status',(req,res)=>res.json({setupRequired:!(db.prepare('SELECT 1 FROM users LIMIT 1').get()),user:req.user?publicUser(req.user):null}));
app.post('/api/auth/setup',(req,res)=>{try{if(db.prepare('SELECT 1 FROM users LIMIT 1').get())return res.status(409).json({error:'Master account already exists'});const{username,displayName,pin}=req.body;if(!validUsername(username||''))return res.status(400).json({error:'Username must be 3–24 letters, numbers, dots, dashes, or underscores.'});if(!displayName?.trim())return res.status(400).json({error:'Your name is required.'});if(!validPin(pin||''))return res.status(400).json({error:'PIN must contain exactly six digits.'});const id=createUser(username,displayName.trim(),pin,'admin');createSession(res,id);res.status(201).json({ok:true})}catch(e){res.status(400).json({error:(e as Error).message.includes('UNIQUE')?'That username is already taken.':(e as Error).message})}});
app.post('/api/auth/login',(req,res)=>{const username=String(req.body.username||'').toLowerCase(),pin=String(req.body.pin||''),key=`${req.ip}:${username}`;if(!checkRateLimit(key))return res.status(429).json({error:'Too many attempts. Try again in 15 minutes.'});const user=db.prepare('SELECT * FROM users WHERE username=?').get(username) as any;if(!user||!user.active||!validPin(pin)||!verifyPin(pin,user.pin_salt,user.pin_hash)){recordFailure(key);return res.status(401).json({error:'Incorrect username or PIN.'})}clearFailures(key);createSession(res,user.id);res.json({user:publicUser(user)})});
app.post('/api/auth/logout',(req,res)=>{clearSession(req,res);res.json({ok:true})});
app.post('/api/auth/change-pin',requireAuth,(req,res)=>{const{currentPin,newPin}=req.body;if(!validPin(newPin||''))return res.status(400).json({error:'New PIN must contain exactly six digits.'});const user=db.prepare('SELECT pin_hash,pin_salt FROM users WHERE id=?').get(req.user!.id) as any;if(!verifyPin(String(currentPin||''),user.pin_salt,user.pin_hash))return res.status(401).json({error:'Current PIN is incorrect.'});const{salt,hash}=hashPin(newPin);db.prepare('UPDATE users SET pin_hash=?,pin_salt=?,must_change_pin=0 WHERE id=?').run(hash,salt,req.user!.id);res.json({ok:true})});

app.get('/api/admin/users',requireAuth,requireAdmin,(_req,res)=>res.json(db.prepare('SELECT id,username,display_name displayName,role,active,must_change_pin mustChangePin,created_at createdAt FROM users ORDER BY role DESC,display_name').all()));
app.post('/api/admin/users',requireAuth,requireAdmin,(req,res)=>{try{const count=(db.prepare('SELECT COUNT(*) count FROM users WHERE active=1').get() as any).count;if(count>=5)return res.status(409).json({error:'This private ledger supports a maximum of five active accounts.'});const{username,displayName,pin}=req.body;if(!validUsername(username||''))return res.status(400).json({error:'Username must be 3–24 letters, numbers, dots, dashes, or underscores.'});if(!displayName?.trim())return res.status(400).json({error:'Display name is required.'});if(!validPin(pin||''))return res.status(400).json({error:'Temporary PIN must contain exactly six digits.'});const id=createUser(username,displayName.trim(),pin,'user',true);res.status(201).json({id})}catch(e){res.status(400).json({error:(e as Error).message.includes('UNIQUE')?'That username is already taken.':(e as Error).message})}});
app.put('/api/admin/users/:id',requireAuth,requireAdmin,(req,res)=>{const id=Number(req.params.id);if(id===req.user!.id)return res.status(400).json({error:'You cannot deactivate the signed-in master account.'});const result=db.prepare("UPDATE users SET active=? WHERE id=? AND role='user'").run(req.body.active?1:0,id);if(!result.changes)return res.status(404).json({error:'User not found'});db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);res.json({ok:true})});
app.delete('/api/admin/users/:id',requireAuth,requireAdmin,(req,res)=>{const id=Number(req.params.id),user=db.prepare("SELECT username FROM users WHERE id=? AND role='user'").get(id) as any;if(!user)return res.status(404).json({error:'User not found'});if(req.body.confirmUsername!==user.username)return res.status(400).json({error:'Type the exact username to permanently delete this account and its data.'});db.prepare('DELETE FROM users WHERE id=?').run(id);res.json({ok:true})});

app.use('/api',requireAuth);
app.get('/api/bootstrap',(req,res)=>{
  const id=req.user!.id;
  const transactions=db.prepare(txSelect+' ORDER BY t.date DESC,t.id DESC').all(id) as any[];
  const accountRows=db.prepare('SELECT * FROM user_accounts WHERE owner_id=? ORDER BY active DESC,id').all(id) as any[];
  const goalRows=db.prepare('SELECT * FROM user_goals WHERE owner_id=? ORDER BY status,name').all(id) as any[];
  const fundRows=db.prepare('SELECT * FROM user_savings_funds WHERE owner_id=? ORDER BY status,name').all(id) as any[];
  const ledger=calculateLedger(accountRows,transactions,goalRows,fundRows);
  const debts=(db.prepare('SELECT * FROM user_debts WHERE owner_id=? ORDER BY status,name').all(id) as any[]).map(debt=>{const current=debtBalance(debt,id);return {...debt,current_outstanding_paise:current,computed_status:current<=0?'settled':debt.status}});
  const loans=(db.prepare('SELECT * FROM user_loans WHERE owner_id=? ORDER BY status,name').all(id) as any[]).map(loan=>{const current=loanBalance(loan,id);return {...loan,current_outstanding_paise:current,paid_paise:loan.principal_paise-current,computed_status:current<=0?'closed':loan.status}});
  const investmentValuations=db.prepare('SELECT * FROM user_investment_valuations WHERE owner_id=? ORDER BY date DESC,id DESC').all(id) as any[];
  const investments=(db.prepare('SELECT * FROM user_investments WHERE owner_id=? ORDER BY status,name').all(id) as any[]).map(investment=>{
    const activity=transactions.filter(transaction=>transaction.investment_id===investment.id),contributed=activity.filter(transaction=>transaction.type==='investment_contribution').reduce((sum,transaction)=>sum+transaction.amount_paise,0),withdrawn=activity.filter(transaction=>transaction.type==='investment_withdrawal').reduce((sum,transaction)=>sum+transaction.amount_paise,0),payout=activity.filter(transaction=>transaction.type==='investment_dividend').reduce((sum,transaction)=>sum+transaction.amount_paise,0),latest=investmentValuations.find(valuation=>valuation.investment_id===investment.id),valuationDate=latest?.date||investment.purchase_date,valuationTransactionId=Number(latest?.through_transaction_id||0),afterValuation=(transaction:any)=>transaction.date>valuationDate||(transaction.date===valuationDate&&Number(transaction.id)>valuationTransactionId);
    const laterContributions=activity.filter(transaction=>transaction.type==='investment_contribution'&&transaction.tags!=='investment-opening'&&afterValuation(transaction)).reduce((sum,transaction)=>sum+transaction.amount_paise,0),laterWithdrawals=activity.filter(transaction=>transaction.type==='investment_withdrawal'&&afterValuation(transaction)).reduce((sum,transaction)=>sum+transaction.amount_paise,0),invested=Math.max(0,Number(investment.invested_paise||0)+contributed-withdrawn),current=Math.max(0,Number(latest?.value_paise??investment.current_paise??0)+laterContributions-laterWithdrawals);
    return {...investment,total_invested_paise:invested,current_value_paise:current,gain_paise:current-invested,payout_paise:payout,latest_valuation_date:latest?.date||null};
  });
  const summary=summarise(transactions.map(t=>({type:t.type,amountPaise:t.amount_paise})));
  res.json({user:publicUser(req.user),accounts:ledger.accounts,categories:db.prepare('SELECT * FROM user_categories WHERE owner_id=? ORDER BY type,name').all(id),transactions,goals:ledger.goals,savingsFunds:ledger.savingsFunds,investments,investmentValuations,debts,loans,budgets:db.prepare('SELECT b.*,c.name category FROM user_budgets b JOIN user_categories c ON c.id=b.category_id WHERE b.owner_id=?').all(id),settings:Object.fromEntries((db.prepare('SELECT key,value FROM user_settings WHERE user_id=?').all(id) as any[]).map(x=>[x.key,x.value])),summary});
});

app.post('/api/accounts',(req,res)=>{try{
  const id=req.user!.id,b=req.body,type=String(b.type||'bank').toLowerCase(),name=String(b.name||'').trim();
  if(!accountTypes.has(type))return res.status(400).json({error:'Choose bank account, cash, or credit card.'});
  if(!name)return res.status(400).json({error:'Account name is required.'});
  if(type==='cash'&&db.prepare("SELECT 1 FROM user_accounts WHERE owner_id=? AND type='cash'").get(id))return res.status(409).json({error:'Your Cash account already exists.'});
  const opening=Math.round(Number(b.openingBalance||0)*100);
  if(!Number.isFinite(opening))return res.status(400).json({error:'Enter a valid opening balance.'});
  const result=db.prepare('INSERT INTO user_accounts(owner_id,name,type,opening_balance_paise,institution,last_four,active,created_at) VALUES(?,?,?,?,?,?,1,CURRENT_TIMESTAMP)').run(id,name,type,opening,String(b.institution||'').trim(),String(b.lastFour||'').replace(/\D/g,'').slice(-4));
  res.status(201).json({id:result.lastInsertRowid});
}catch(e){res.status(400).json({error:(e as Error).message})}});

app.put('/api/accounts/:id',(req,res)=>{try{
  const id=req.user!.id,account=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=?').get(req.params.id,id) as any;
  if(!account)return res.status(404).json({error:'Account not found'});
  const b=req.body,type=account.type==='cash'?'cash':String(b.type||account.type).toLowerCase(),name=account.type==='cash'?'Cash':String(b.name||account.name).trim();
  if(b.active===false&&db.prepare("SELECT 1 FROM user_goals WHERE owner_id=? AND account_id=? AND status='active' LIMIT 1").get(id,account.id))return res.status(409).json({error:'Move or complete goals linked to this account before archiving it.'});
  if(b.active===false&&db.prepare("SELECT 1 FROM user_savings_funds WHERE owner_id=? AND account_id=? AND status='active' LIMIT 1").get(id,account.id))return res.status(409).json({error:'Move or archive monthly funds linked to this account before archiving it.'});
  if(b.active===false&&db.prepare("SELECT 1 FROM user_debts WHERE owner_id=? AND account_id=? AND status='active' LIMIT 1").get(id,account.id))return res.status(409).json({error:'Settle or move debts linked to this account before archiving it.'});
  if(b.active===false&&db.prepare("SELECT 1 FROM user_loans WHERE owner_id=? AND (debit_account_id=? OR receive_account_id=?) AND status='active' LIMIT 1").get(id,account.id,account.id))return res.status(409).json({error:'Close or move loans linked to this account before archiving it.'});
  if(b.active===false&&db.prepare("SELECT 1 FROM user_investments WHERE owner_id=? AND (account_id=? OR payout_account_id=?) AND status='active' LIMIT 1").get(id,account.id,account.id))return res.status(409).json({error:'Move investments linked to this account before archiving it.'});
  if(!accountTypes.has(type)||!name)return res.status(400).json({error:'Enter a valid account name and type.'});
  const opening=Math.round(Number(b.openingBalance??account.opening_balance_paise/100)*100);
  const result=db.prepare('UPDATE user_accounts SET name=?,type=?,opening_balance_paise=?,institution=?,last_four=?,active=? WHERE id=? AND owner_id=?').run(name,type,opening,String(b.institution??account.institution).trim(),String(b.lastFour??account.last_four).replace(/\D/g,'').slice(-4),b.active===undefined?account.active:(b.active?1:0),account.id,id);
  res.json({ok:!!result.changes});
}catch(e){res.status(400).json({error:(e as Error).message})}});

app.delete('/api/accounts/:id',(req,res)=>{
  const id=req.user!.id,account=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=?').get(req.params.id,id) as any;
  if(!account)return res.status(404).json({error:'Account not found'});
  if(account.type==='cash')return res.status(400).json({error:'Cash is a permanent account. Update its balance instead.'});
  db.prepare('UPDATE user_accounts SET active=0 WHERE id=? AND owner_id=?').run(account.id,id);
  res.json({ok:true});
});

app.post('/api/goals',(req,res)=>{try{
  const id=req.user!.id,b=req.body,name=String(b.name||'').trim(),target=Math.round(Number(b.targetAmount)*100),starting=Math.round(Number(b.startingAmount||0)*100),accountId=Number(b.accountId);
  if(!name||!(target>0)||starting<0)return res.status(400).json({error:'Goal name and a positive target are required.'});
  const account=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=? AND active=1').get(accountId,id) as any;
  if(!account||account.type==='credit_card')return res.status(400).json({error:'Choose an active bank or cash account for this goal.'});
  const result=db.prepare("INSERT INTO user_goals(owner_id,name,target_paise,saved_paise,target_date,color,account_id,status,notes) VALUES(?,?,?,?,?,'#F2A65A',?,'active',?)").run(id,name,target,starting,b.targetDate||null,accountId,String(b.notes||''));
  res.status(201).json({id:result.lastInsertRowid});
}catch(e){res.status(400).json({error:(e as Error).message})}});

app.put('/api/goals/:id',(req,res)=>{try{
  const id=req.user!.id,b=req.body,goal=db.prepare('SELECT * FROM user_goals WHERE id=? AND owner_id=?').get(req.params.id,id) as any;
  if(!goal)return res.status(404).json({error:'Goal not found'});
  const accountId=Number(b.accountId??goal.account_id),account=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=? AND active=1').get(accountId,id) as any;
  if(!account||account.type==='credit_card')return res.status(400).json({error:'Choose an active bank or cash account for this goal.'});
  const target=Math.round(Number(b.targetAmount??goal.target_paise/100)*100),starting=Math.round(Number(b.startingAmount??goal.saved_paise/100)*100);
  db.transaction(()=>{
    db.prepare('UPDATE user_goals SET name=?,target_paise=?,saved_paise=?,target_date=?,account_id=?,notes=? WHERE id=? AND owner_id=?').run(String(b.name||goal.name).trim(),target,starting,b.targetDate||null,accountId,String(b.notes??goal.notes),goal.id,id);
    if(accountId!==goal.account_id)db.prepare('UPDATE user_transactions SET account_id=? WHERE owner_id=? AND goal_id=?').run(accountId,id,goal.id);
  })();
  res.json({ok:true});
}catch(e){res.status(400).json({error:(e as Error).message})}});

app.post('/api/goals/:id/toggle',(req,res)=>{
  const id=req.user!.id,goal=db.prepare('SELECT status FROM user_goals WHERE id=? AND owner_id=?').get(req.params.id,id) as any;
  if(!goal)return res.status(404).json({error:'Goal not found'});
  const complete=goal.status!=='completed';
  db.prepare("UPDATE user_goals SET status=?,completed_at=? WHERE id=? AND owner_id=?").run(complete?'completed':'active',complete?new Date().toISOString():null,req.params.id,id);
  res.json({status:complete?'completed':'active'});
});

app.delete('/api/goals/:id',(req,res)=>{
  const id=req.user!.id;
  if(!owns('user_goals',Number(req.params.id),id))return res.status(404).json({error:'Goal not found'});
  if(db.prepare('SELECT 1 FROM user_transactions WHERE owner_id=? AND goal_id=? LIMIT 1').get(id,req.params.id))return res.status(409).json({error:'This goal has contributions. Mark it complete instead of deleting it.'});
  db.prepare('DELETE FROM user_goals WHERE id=? AND owner_id=?').run(req.params.id,id);res.json({ok:true});
});

app.post('/api/savings-funds',(req,res)=>{try{
  const id=req.user!.id,b=req.body,name=String(b.name||'').trim(),opening=Math.round(Number(b.openingBalance||0)*100),monthly=Math.round(Number(b.monthlyTarget||0)*100),accountId=Number(b.accountId);
  if(!name||opening<0||monthly<0||!Number.isFinite(opening)||!Number.isFinite(monthly))return res.status(400).json({error:'Enter a fund name and valid amounts.'});
  const account=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=? AND active=1').get(accountId,id) as any;
  if(!account||account.type==='credit_card')return res.status(400).json({error:'Choose an active bank or cash account for this fund.'});
  const result=db.prepare("INSERT INTO user_savings_funds(owner_id,name,account_id,opening_balance_paise,monthly_target_paise,status,notes) VALUES(?,?,?,?,?,'active',?)").run(id,name,accountId,opening,monthly,String(b.notes||''));
  res.status(201).json({id:result.lastInsertRowid});
}catch(e){res.status(400).json({error:(e as Error).message})}});

app.put('/api/savings-funds/:id',(req,res)=>{try{
  const id=req.user!.id,b=req.body,fund=db.prepare('SELECT * FROM user_savings_funds WHERE id=? AND owner_id=?').get(req.params.id,id) as any;
  if(!fund)return res.status(404).json({error:'Monthly fund not found'});
  const accountId=Number(b.accountId??fund.account_id),account=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=? AND active=1').get(accountId,id) as any;
  if(!account||account.type==='credit_card')return res.status(400).json({error:'Choose an active bank or cash account for this fund.'});
  const opening=Math.round(Number(b.openingBalance??fund.opening_balance_paise/100)*100),monthly=Math.round(Number(b.monthlyTarget??fund.monthly_target_paise/100)*100),name=String(b.name||fund.name).trim();
  if(!name||opening<0||monthly<0||!Number.isFinite(opening)||!Number.isFinite(monthly))return res.status(400).json({error:'Enter a fund name and valid amounts.'});
  db.transaction(()=>{
    db.prepare('UPDATE user_savings_funds SET name=?,account_id=?,opening_balance_paise=?,monthly_target_paise=?,notes=? WHERE id=? AND owner_id=?').run(name,accountId,opening,monthly,String(b.notes??fund.notes),fund.id,id);
    if(accountId!==fund.account_id)db.prepare('UPDATE user_transactions SET account_id=? WHERE owner_id=? AND savings_fund_id=?').run(accountId,id,fund.id);
  })();
  res.json({ok:true});
}catch(e){res.status(400).json({error:(e as Error).message})}});

app.post('/api/savings-funds/:id/toggle',(req,res)=>{
  const id=req.user!.id,fund=db.prepare('SELECT status FROM user_savings_funds WHERE id=? AND owner_id=?').get(req.params.id,id) as any;
  if(!fund)return res.status(404).json({error:'Monthly fund not found'});
  const status=fund.status==='active'?'archived':'active';
  db.prepare('UPDATE user_savings_funds SET status=? WHERE id=? AND owner_id=?').run(status,req.params.id,id);
  res.json({status});
});

app.delete('/api/savings-funds/:id',(req,res)=>{
  const id=req.user!.id;
  if(!owns('user_savings_funds',Number(req.params.id),id))return res.status(404).json({error:'Monthly fund not found'});
  if(db.prepare('SELECT 1 FROM user_transactions WHERE owner_id=? AND savings_fund_id=? LIMIT 1').get(id,req.params.id))return res.status(409).json({error:'This fund has activity. Archive it instead of deleting it.'});
  db.prepare('DELETE FROM user_savings_funds WHERE id=? AND owner_id=?').run(req.params.id,id);res.json({ok:true});
});

app.post('/api/investments',(req,res)=>{try{
  const id=req.user!.id,b=req.body,type=String(b.type||''),name=String(b.name||'').trim(),institution=String(b.institution||'').trim(),invested=Math.round(Number(b.investedAmount||0)*100),current=Math.round(Number(b.currentValue||0)*100),sip=Math.round(Number(b.sipAmount||0)*100),accountId=Number(b.accountId),payoutAccountId=Number(b.payoutAccountId||b.accountId),date=String(b.startDate||'');
  if(!investmentTypes.has(type)||!name||!date||invested<0||current<0||sip<0||![invested,current,sip].every(Number.isFinite))return res.status(400).json({error:'Enter an investment name, type, tracking date and valid amounts.'});
  const account=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=? AND active=1').get(accountId,id) as any,payoutAccount=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=? AND active=1').get(payoutAccountId,id) as any;
  if(!account||account.type==='credit_card'||!payoutAccount||payoutAccount.type==='credit_card')return res.status(400).json({error:'Choose active bank or cash accounts for investments and payouts.'});
  const recordInitial=!!b.recordInitialInvestment&&invested>0;
  const result=db.transaction(()=>{
    const investment=db.prepare("INSERT INTO user_investments(owner_id,name,type,institution,invested_paise,current_paise,purchase_date,notes,account_id,payout_account_id,sip_paise,interest_rate,maturity_date,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'active',CURRENT_TIMESTAMP)").run(id,name,type,institution,recordInitial?0:invested,recordInitial?0:current,date,String(b.notes||''),accountId,payoutAccountId,sip,Number(b.interestRate||0),b.maturityDate||null);
    db.prepare('INSERT INTO user_investment_valuations(owner_id,investment_id,date,value_paise,notes,through_transaction_id) VALUES(?,?,?,?,?,0)').run(id,investment.lastInsertRowid,date,current,'Starting value');
    if(recordInitial)db.prepare("INSERT INTO user_transactions(owner_id,date,type,amount_paise,account_id,investment_id,description,notes,tags) VALUES(?,?,?,?,?,?,?,?,?)").run(id,date,'investment_contribution',invested,accountId,investment.lastInsertRowid,`Initial investment · ${name}`,String(b.notes||''),'investment-opening');
    return investment;
  })();
  res.status(201).json({id:result.lastInsertRowid});
}catch(e){res.status(400).json({error:(e as Error).message})}});

app.put('/api/investments/:id',(req,res)=>{try{
  const id=req.user!.id,b=req.body,investment=db.prepare('SELECT * FROM user_investments WHERE id=? AND owner_id=?').get(req.params.id,id) as any;
  if(!investment)return res.status(404).json({error:'Investment not found'});
  const type=String(b.type||investment.type),name=String(b.name||investment.name).trim(),accountId=Number(b.accountId??investment.account_id),payoutAccountId=Number(b.payoutAccountId??investment.payout_account_id??accountId),sip=Math.round(Number(b.sipAmount??investment.sip_paise/100)*100),account=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=? AND active=1').get(accountId,id) as any,payoutAccount=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=? AND active=1').get(payoutAccountId,id) as any;
  if(!investmentTypes.has(type)||!name||sip<0||!account||account.type==='credit_card'||!payoutAccount||payoutAccount.type==='credit_card')return res.status(400).json({error:'Enter valid investment details and active bank or cash accounts.'});
  db.prepare('UPDATE user_investments SET name=?,type=?,institution=?,account_id=?,payout_account_id=?,sip_paise=?,interest_rate=?,maturity_date=?,notes=? WHERE id=? AND owner_id=?').run(name,type,String(b.institution??investment.institution).trim(),accountId,payoutAccountId,sip,Number(b.interestRate??investment.interest_rate),b.maturityDate||null,String(b.notes??investment.notes),investment.id,id);
  res.json({ok:true});
}catch(e){res.status(400).json({error:(e as Error).message})}});

app.post('/api/investments/:id/valuations',(req,res)=>{try{
  const id=req.user!.id,b=req.body,investment=db.prepare('SELECT * FROM user_investments WHERE id=? AND owner_id=?').get(req.params.id,id) as any,value=Math.round(Number(b.value)*100),date=String(b.date||'');
  if(!investment)return res.status(404).json({error:'Investment not found'});
  if(!date||value<0||!Number.isFinite(value))return res.status(400).json({error:'Enter a date and valid portfolio value.'});
  const latestTransaction=db.prepare('SELECT COALESCE(MAX(id),0) id FROM user_transactions WHERE owner_id=? AND investment_id=? AND date<=?').get(id,investment.id,date) as any;
  const result=db.prepare('INSERT INTO user_investment_valuations(owner_id,investment_id,date,value_paise,notes,through_transaction_id) VALUES(?,?,?,?,?,?)').run(id,investment.id,date,value,String(b.notes||''),latestTransaction.id);
  res.status(201).json({id:result.lastInsertRowid});
}catch(e){res.status(400).json({error:(e as Error).message})}});

app.delete('/api/investments/:id',(req,res)=>{
  const id=req.user!.id,investment=db.prepare('SELECT * FROM user_investments WHERE id=? AND owner_id=?').get(req.params.id,id) as any;
  if(!investment)return res.status(404).json({error:'Investment not found'});
  if(req.body.confirmName!==investment.name)return res.status(400).json({error:'Type the exact investment name to permanently delete it and reverse its linked account activity.'});
  db.transaction(()=>{db.prepare('DELETE FROM user_transactions WHERE owner_id=? AND investment_id=?').run(id,investment.id);db.prepare('DELETE FROM user_investments WHERE id=? AND owner_id=?').run(investment.id,id)})();
  res.json({ok:true});
});

app.post('/api/debts',(req,res)=>{try{
  const id=req.user!.id,b=req.body,name=String(b.name||'').trim(),kind=String(b.kind||''),amount=Math.round(Number(b.amount)*100),accountId=Number(b.accountId),date=String(b.date||'');
  if(!name||!['borrowed','lent'].includes(kind)||!(amount>0)||!date)return res.status(400).json({error:'Enter the person or debt name, direction, amount and date.'});
  const account=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=? AND active=1').get(accountId,id) as any;
  if(!account||account.type==='credit_card')return res.status(400).json({error:'Choose the bank or cash account used for this debt.'});
  const result=db.transaction(()=>{
    const debt=db.prepare("INSERT INTO user_debts(owner_id,name,kind,original_paise,outstanding_paise,interest_rate,due_date,status,notes,account_id,started_at) VALUES(?,?,?,?,?,?,?,'active',?,?,?)").run(id,name,kind,amount,amount,Number(b.interestRate||0),b.dueDate||null,String(b.notes||''),accountId,date);
    db.prepare('INSERT INTO user_transactions(owner_id,date,type,amount_paise,account_id,debt_id,description,notes) VALUES(?,?,?,?,?,?,?,?)').run(id,date,kind==='borrowed'?'debt_borrowed':'loan_given',amount,accountId,debt.lastInsertRowid,kind==='borrowed'?`Borrowed from ${name}`:`Lent to ${name}`,String(b.notes||''));
    return debt;
  })();
  res.status(201).json({id:result.lastInsertRowid});
}catch(e){res.status(400).json({error:(e as Error).message})}});

app.put('/api/debts/:id',(req,res)=>{try{
  const id=req.user!.id,b=req.body,debt=db.prepare('SELECT * FROM user_debts WHERE id=? AND owner_id=?').get(req.params.id,id) as any;
  if(!debt)return res.status(404).json({error:'Debt not found'});
  const accountId=Number(b.accountId??debt.account_id),account=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=? AND active=1').get(accountId,id) as any;
  if(!account||account.type==='credit_card')return res.status(400).json({error:'Choose an active bank or cash account.'});
  db.prepare('UPDATE user_debts SET name=?,interest_rate=?,due_date=?,notes=?,account_id=? WHERE id=? AND owner_id=?').run(String(b.name||debt.name).trim(),Number(b.interestRate??debt.interest_rate),b.dueDate||null,String(b.notes??debt.notes),accountId,debt.id,id);
  res.json({ok:true});
}catch(e){res.status(400).json({error:(e as Error).message})}});

app.delete('/api/debts/:id',(req,res)=>{
  const id=req.user!.id,debt=db.prepare('SELECT * FROM user_debts WHERE id=? AND owner_id=?').get(req.params.id,id) as any;
  if(!debt)return res.status(404).json({error:'Debt not found'});
  if(debtBalance(debt,id)>0)return res.status(409).json({error:'Settle the remaining balance before archiving this debt.'});
  db.prepare("UPDATE user_debts SET status='settled' WHERE id=? AND owner_id=?").run(debt.id,id);res.json({ok:true});
});

app.post('/api/loans',(req,res)=>{try{
  const id=req.user!.id,b=req.body,name=String(b.name||'').trim(),lender=String(b.lender||'').trim(),principal=Math.round(Number(b.principal)*100),paid=Math.round(Number(b.alreadyPaid||0)*100),emi=Math.round(Number(b.emiAmount||0)*100),debitAccountId=Number(b.debitAccountId),receiveAccountId=b.creditProceeds?Number(b.receiveAccountId):null;
  if(!name||!lender||!(principal>0)||paid<0||paid>principal||emi<0||!b.startDate)return res.status(400).json({error:'Enter the loan name, lender, valid amounts and start date.'});
  const debitAccount=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=? AND active=1').get(debitAccountId,id) as any;
  if(!debitAccount||debitAccount.type==='credit_card')return res.status(400).json({error:'Choose an active bank or cash account for repayments.'});
  if(receiveAccountId){const receiving=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=? AND active=1').get(receiveAccountId,id) as any;if(!receiving||receiving.type==='credit_card')return res.status(400).json({error:'Choose a valid account to receive the loan.'})}
  const method=b.paymentMethod==='autopay'?'autopay':'manual',day=b.paymentDay?Number(b.paymentDay):null;
  if(day!==null&&(day<1||day>28))return res.status(400).json({error:'Payment day must be between 1 and 28.'});
  const result=db.transaction(()=>{
    const loan=db.prepare("INSERT INTO user_loans(owner_id,name,lender,principal_paise,opening_paid_paise,emi_paise,interest_rate,debit_account_id,receive_account_id,payment_method,payment_day,start_date,end_date,status,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'active',?)").run(id,name,lender,principal,paid,emi,Number(b.interestRate||0),debitAccountId,receiveAccountId,method,day,b.startDate,b.endDate||null,String(b.notes||''));
    if(receiveAccountId)db.prepare('INSERT INTO user_transactions(owner_id,date,type,amount_paise,account_id,loan_id,description,notes) VALUES(?,?,?,?,?,?,?,?)').run(id,b.startDate,'loan_received',principal,receiveAccountId,loan.lastInsertRowid,`${name} loan received`,String(b.notes||''));
    return loan;
  })();
  res.status(201).json({id:result.lastInsertRowid});
}catch(e){res.status(400).json({error:(e as Error).message})}});

app.put('/api/loans/:id',(req,res)=>{try{
  const id=req.user!.id,b=req.body,loan=db.prepare('SELECT * FROM user_loans WHERE id=? AND owner_id=?').get(req.params.id,id) as any;
  if(!loan)return res.status(404).json({error:'Loan not found'});
  const accountId=Number(b.debitAccountId??loan.debit_account_id),account=db.prepare('SELECT * FROM user_accounts WHERE id=? AND owner_id=? AND active=1').get(accountId,id) as any;
  if(!account||account.type==='credit_card')return res.status(400).json({error:'Choose an active repayment account.'});
  const emi=Math.round(Number(b.emiAmount??loan.emi_paise/100)*100),day=b.paymentDay?Number(b.paymentDay):null;
  if(emi<0||(day!==null&&(day<1||day>28)))return res.status(400).json({error:'Enter valid EMI and payment-day values.'});
  db.prepare('UPDATE user_loans SET name=?,lender=?,emi_paise=?,interest_rate=?,debit_account_id=?,payment_method=?,payment_day=?,start_date=?,end_date=?,notes=? WHERE id=? AND owner_id=?').run(String(b.name||loan.name).trim(),String(b.lender||loan.lender).trim(),emi,Number(b.interestRate??loan.interest_rate),accountId,b.paymentMethod==='autopay'?'autopay':'manual',day,b.startDate||loan.start_date,b.endDate||null,String(b.notes??loan.notes),loan.id,id);
  res.json({ok:true});
}catch(e){res.status(400).json({error:(e as Error).message})}});

app.delete('/api/loans/:id',(req,res)=>{
  const id=req.user!.id,loan=db.prepare('SELECT * FROM user_loans WHERE id=? AND owner_id=?').get(req.params.id,id) as any;
  if(!loan)return res.status(404).json({error:'Loan not found'});
  if(req.body.confirmName!==loan.name)return res.status(400).json({error:'Type the exact loan name to permanently delete it and reverse all linked account activity.'});
  db.transaction(()=>{db.prepare('DELETE FROM user_transactions WHERE owner_id=? AND loan_id=?').run(id,loan.id);db.prepare('DELETE FROM user_loans WHERE id=? AND owner_id=?').run(loan.id,id)})();
  res.json({ok:true});
});

const transactionValues=(b:any,id:number,excludeTransactionId?:number)=>{
  if(!b.date||!b.type||!String(b.description||'').trim()||!(Number(b.amount)>0))throw new Error('Date, description, type and a positive amount are required.');
  if(db.prepare('SELECT 1 FROM user_closed_months WHERE owner_id=? AND month=?').get(id,String(b.date).slice(0,7)))throw new Error('This month is closed. Reopen it before editing.');
  if(b.categoryId&&!owns('user_categories',Number(b.categoryId),id))throw new Error('Invalid category');
  if(!b.accountId||!owns('user_accounts',Number(b.accountId),id))throw new Error('Choose a valid account.');
  let toAccountId=b.toAccountId?Number(b.toAccountId):null,goalId=b.goalId?Number(b.goalId):null,fundId=b.savingsFundId?Number(b.savingsFundId):null,investmentId=b.investmentId?Number(b.investmentId):null,debtId=b.debtId?Number(b.debtId):null,loanId=b.loanId?Number(b.loanId):null,principalPaise:null|number=null,accountId=Number(b.accountId),amountPaise=Math.round(Number(b.amount)*100);
  if(b.type==='transfer'){
    if(!toAccountId||!owns('user_accounts',toAccountId,id)||toAccountId===accountId)throw new Error('Choose a different destination account.');
  }else toAccountId=null;
  if(['savings_contribution','goal_contribution','goal_withdrawal'].includes(b.type)){
    const goal=db.prepare('SELECT account_id FROM user_goals WHERE id=? AND owner_id=?').get(goalId,id) as any;
    if(!goal)throw new Error('Choose a valid goal.');
    if(goal.account_id!==accountId)throw new Error('Use the account selected for this goal.');
  }else goalId=null;
  if(['fund_contribution','fund_spend'].includes(b.type)){
    const fund=db.prepare('SELECT account_id,opening_balance_paise FROM user_savings_funds WHERE id=? AND owner_id=?').get(fundId,id) as any;
    if(!fund)throw new Error('Choose a valid monthly fund.');
    if(fund.account_id!==accountId)throw new Error('Use the account selected for this monthly fund.');
    if(b.type==='fund_spend'){
      const activity=db.prepare("SELECT COALESCE(SUM(CASE WHEN type='fund_contribution' THEN amount_paise WHEN type='fund_spend' THEN -amount_paise ELSE 0 END),0) balance FROM user_transactions WHERE owner_id=? AND savings_fund_id=? AND (? IS NULL OR id<>?)").get(id,fundId,excludeTransactionId??null,excludeTransactionId??null) as any;
      if(Math.round(Number(b.amount)*100)>fund.opening_balance_paise+activity.balance)throw new Error('This spend is higher than the available fund balance.');
    }
  }else fundId=null;
  if(['investment_contribution','investment_withdrawal','investment_dividend'].includes(b.type)){
    const investment=db.prepare('SELECT account_id,payout_account_id,status FROM user_investments WHERE id=? AND owner_id=?').get(investmentId,id) as any;
    if(!investment)throw new Error('Choose a valid investment.');
    if(investment.status!=='active')throw new Error('This investment is closed.');
    const expectedAccount=b.type==='investment_contribution'?investment.account_id:(investment.payout_account_id||investment.account_id);
    if(expectedAccount!==accountId)throw new Error(b.type==='investment_contribution'?'Use the funding account selected for this investment.':'Use the payout account selected for this investment.');
  }else investmentId=null;
  if(['debt_borrowed','debt_repayment','loan_given','loan_repayment_received'].includes(b.type)){
    const debt=db.prepare('SELECT * FROM user_debts WHERE id=? AND owner_id=?').get(debtId,id) as any;
    if(!debt)throw new Error('Choose a valid personal debt.');
    const borrowed=debt.kind==='borrowed'||debt.kind==='debt';
    if((b.type==='debt_repayment'&&!borrowed)||(b.type==='loan_repayment_received'&&borrowed))throw new Error('Choose the repayment type that matches this debt.');
    if(['debt_repayment','loan_repayment_received'].includes(b.type)&&amountPaise>debtBalance(debt,id,excludeTransactionId))throw new Error('This payment is higher than the remaining debt balance.');
  }else debtId=null;
  if(['loan_received','loan_repayment_made'].includes(b.type)){
    const loan=db.prepare('SELECT * FROM user_loans WHERE id=? AND owner_id=?').get(loanId,id) as any;
    if(!loan)throw new Error('Choose a valid loan.');
    if(b.type==='loan_repayment_made'){
      principalPaise=b.principalAmount?Math.round(Number(b.principalAmount)*100):amountPaise;
      if(!(principalPaise>0)||principalPaise>amountPaise)throw new Error('Balance reduction must be positive and cannot exceed the payment.');
      if(principalPaise>loanBalance(loan,id,excludeTransactionId))throw new Error('Balance reduction is higher than the outstanding loan principal.');
    }
  }else loanId=null;
  return [b.date,b.type,b.categoryId||null,amountPaise,accountId,toAccountId,goalId,fundId,investmentId,debtId,loanId,principalPaise,String(b.description).trim(),b.notes||'',b.tags||'',b.recurring?1:0];
};

app.post('/api/transactions',(req,res)=>{try{
  const values=transactionValues(req.body,req.user!.id);
  const result=db.prepare('INSERT INTO user_transactions(owner_id,date,type,category_id,amount_paise,account_id,to_account_id,goal_id,savings_fund_id,investment_id,debt_id,loan_id,principal_paise,description,notes,tags,recurring) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(req.user!.id,...values);
  syncLinkedStatuses(req.user!.id,values[9] as number|null,values[10] as number|null);
  res.status(201).json({id:result.lastInsertRowid});
}catch(e){const message=(e as Error).message;res.status(message.includes('closed')?409:400).json({error:message})}});

app.put('/api/transactions/:id',(req,res)=>{try{
  const previous=db.prepare('SELECT debt_id,loan_id FROM user_transactions WHERE id=? AND owner_id=?').get(req.params.id,req.user!.id) as any;
  if(!previous)return res.status(404).json({error:'Transaction not found'});
  const values=transactionValues(req.body,req.user!.id,Number(req.params.id));
  db.prepare('UPDATE user_transactions SET date=?,type=?,category_id=?,amount_paise=?,account_id=?,to_account_id=?,goal_id=?,savings_fund_id=?,investment_id=?,debt_id=?,loan_id=?,principal_paise=?,description=?,notes=?,tags=?,recurring=?,updated_at=CURRENT_TIMESTAMP WHERE id=? AND owner_id=?').run(...values,req.params.id,req.user!.id);
  syncLinkedStatuses(req.user!.id,previous.debt_id,previous.loan_id);syncLinkedStatuses(req.user!.id,values[9] as number|null,values[10] as number|null);
  res.json({ok:true});
}catch(e){const message=(e as Error).message;res.status(message.includes('closed')?409:400).json({error:message})}});
app.delete('/api/transactions/:id',(req,res)=>{const row=db.prepare(txSelect+' AND t.id=?').get(req.user!.id,req.params.id) as any;if(!row)return res.status(404).json({error:'Transaction not found'});if(['debt_borrowed','loan_given','loan_received'].includes(row.type)||row.tags==='investment-opening')return res.status(409).json({error:'This opening entry is managed by its linked record.'});db.prepare('DELETE FROM user_transactions WHERE id=? AND owner_id=?').run(req.params.id,req.user!.id);syncLinkedStatuses(req.user!.id,row.debt_id,row.loan_id);res.json(row)});
app.post('/api/months/:month/toggle',(req,res)=>{const id=req.user!.id,month=req.params.month,exists=db.prepare('SELECT 1 FROM user_closed_months WHERE owner_id=? AND month=?').get(id,month);exists?db.prepare('DELETE FROM user_closed_months WHERE owner_id=? AND month=?').run(id,month):db.prepare('INSERT INTO user_closed_months(owner_id,month) VALUES(?,?)').run(id,month);res.json({closed:!exists})});
app.put('/api/settings',(req,res)=>{const currency=String(req.body.currency||'INR');if(!['INR','USD','GBP'].includes(currency))return res.status(400).json({error:'Unsupported currency'});db.prepare("INSERT INTO user_settings(user_id,key,value) VALUES(?,'currency',?) ON CONFLICT(user_id,key) DO UPDATE SET value=excluded.value").run(req.user!.id,currency);res.json({ok:true})});
app.get('/api/export.csv',(req,res)=>{const rows=db.prepare(txSelect+' ORDER BY t.date').all(req.user!.id) as any[],esc=(v:any)=>`"${String(v??'').replaceAll('"','""')}"`;res.type('text/csv').attachment('noir-ledger-transactions.csv').send(['Date,Type,Category,Amount,Account,Destination,Goal,Monthly Fund,Investment,Debt,Loan,Description',...rows.map(r=>[r.date,r.type,r.category,(r.amount_paise/100).toFixed(2),r.account,r.to_account,r.goal,r.savings_fund,r.investment,r.debt,r.loan,r.description].map(esc).join(','))].join('\n'))});
app.get('/api/backup',(req,res)=>{const id=req.user!.id;res.attachment(`noir-ledger-${req.user!.username}-backup.json`).json({version:5,createdAt:new Date().toISOString(),username:req.user!.username,data:{accounts:db.prepare('SELECT * FROM user_accounts WHERE owner_id=?').all(id),categories:db.prepare('SELECT * FROM user_categories WHERE owner_id=?').all(id),transactions:db.prepare('SELECT * FROM user_transactions WHERE owner_id=?').all(id),budgets:db.prepare('SELECT * FROM user_budgets WHERE owner_id=?').all(id),goals:db.prepare('SELECT * FROM user_goals WHERE owner_id=?').all(id),savingsFunds:db.prepare('SELECT * FROM user_savings_funds WHERE owner_id=?').all(id),investments:db.prepare('SELECT * FROM user_investments WHERE owner_id=?').all(id),investmentValuations:db.prepare('SELECT * FROM user_investment_valuations WHERE owner_id=?').all(id),debts:db.prepare('SELECT * FROM user_debts WHERE owner_id=?').all(id),loans:db.prepare('SELECT * FROM user_loans WHERE owner_id=?').all(id)}})});

const dist=process.env.NOIR_DIST_DIR||path.resolve('dist');
if(fs.existsSync(dist)){app.use(express.static(dist));app.get('/{*splat}',(_req,res)=>res.sendFile(path.join(dist,'index.html')))}
const port=Number(process.env.NOIR_PORT||3001);
app.listen(port,'127.0.0.1',()=>console.log(`Noir Ledger running on http://127.0.0.1:${port}`));
