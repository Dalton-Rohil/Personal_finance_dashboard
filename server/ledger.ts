export type LedgerAccount={id:number;type:string;opening_balance_paise:number;[key:string]:unknown};
export type LedgerTransaction={id?:number;type:string;amount_paise:number;account_id?:number|null;to_account_id?:number|null;goal_id?:number|null;savings_fund_id?:number|null;[key:string]:unknown};
export type LedgerGoal={id:number;saved_paise:number;account_id?:number|null;[key:string]:unknown};
export type LedgerFund={id:number;opening_balance_paise:number;account_id:number;[key:string]:unknown};

const credits=new Set(['income','refund','loan_received','loan_repayment_received','investment_withdrawal','investment_dividend','debt_borrowed']);
const debits=new Set(['expense','debt_repayment','loan_given','loan_repayment_made','investment_contribution']);

const accountDelta=(account:LedgerAccount,amount:number,direction:'credit'|'debit')=>{
  const creditCard=account.type.toLowerCase()==='credit_card';
  if(direction==='credit')return creditCard?-amount:amount;
  return creditCard?amount:-amount;
};

export function calculateLedger(accounts:LedgerAccount[],transactions:LedgerTransaction[],goals:LedgerGoal[],funds:LedgerFund[]=[]){
  const balances=new Map(accounts.map(account=>[account.id,Number(account.opening_balance_paise||0)]));
  const accountById=new Map(accounts.map(account=>[account.id,account]));
  const allocated=new Map(accounts.map(account=>[account.id,0]));
  const goalProgress=new Map(goals.map(goal=>[goal.id,Number(goal.saved_paise||0)]));
  const fundBalances=new Map(funds.map(fund=>[fund.id,Number(fund.opening_balance_paise||0)]));

  for(const goal of goals){
    if(goal.account_id)allocated.set(goal.account_id,(allocated.get(goal.account_id)||0)+Number(goal.saved_paise||0));
  }
  for(const fund of funds)allocated.set(fund.account_id,(allocated.get(fund.account_id)||0)+Number(fund.opening_balance_paise||0));

  for(const transaction of transactions){
    const amount=Number(transaction.amount_paise||0);
    const account=transaction.account_id?accountById.get(transaction.account_id):undefined;
    if(transaction.type==='transfer'){
      if(account)balances.set(account.id,(balances.get(account.id)||0)+accountDelta(account,amount,'debit'));
      const destination=transaction.to_account_id?accountById.get(transaction.to_account_id):undefined;
      if(destination)balances.set(destination.id,(balances.get(destination.id)||0)+accountDelta(destination,amount,'credit'));
      continue;
    }
    if(transaction.type==='savings_contribution'||transaction.type==='goal_contribution'){
      if(transaction.goal_id)goalProgress.set(transaction.goal_id,(goalProgress.get(transaction.goal_id)||0)+amount);
      if(transaction.account_id)allocated.set(transaction.account_id,(allocated.get(transaction.account_id)||0)+amount);
      continue;
    }
    if(transaction.type==='goal_withdrawal'){
      if(transaction.goal_id)goalProgress.set(transaction.goal_id,Math.max(0,(goalProgress.get(transaction.goal_id)||0)-amount));
      if(transaction.account_id)allocated.set(transaction.account_id,Math.max(0,(allocated.get(transaction.account_id)||0)-amount));
      continue;
    }
    if(transaction.type==='fund_contribution'){
      if(transaction.savings_fund_id)fundBalances.set(transaction.savings_fund_id,(fundBalances.get(transaction.savings_fund_id)||0)+amount);
      if(transaction.account_id)allocated.set(transaction.account_id,(allocated.get(transaction.account_id)||0)+amount);
      continue;
    }
    if(transaction.type==='fund_spend'){
      if(transaction.savings_fund_id)fundBalances.set(transaction.savings_fund_id,Math.max(0,(fundBalances.get(transaction.savings_fund_id)||0)-amount));
      if(transaction.account_id)allocated.set(transaction.account_id,Math.max(0,(allocated.get(transaction.account_id)||0)-amount));
      if(account)balances.set(account.id,(balances.get(account.id)||0)+accountDelta(account,amount,'debit'));
      continue;
    }
    if(account&&credits.has(transaction.type))balances.set(account.id,(balances.get(account.id)||0)+accountDelta(account,amount,'credit'));
    if(account&&debits.has(transaction.type))balances.set(account.id,(balances.get(account.id)||0)+accountDelta(account,amount,'debit'));
  }

  return {
    accounts:accounts.map(account=>{
      const current=balances.get(account.id)||0;
      const allocation=account.type.toLowerCase()==='credit_card'?0:(allocated.get(account.id)||0);
      return {...account,current_balance_paise:current,allocated_paise:allocation,available_balance_paise:current-allocation};
    }),
    goals:goals.map(goal=>({...goal,current_saved_paise:goalProgress.get(goal.id)||0})),
    savingsFunds:funds.map(fund=>({...fund,current_balance_paise:fundBalances.get(fund.id)||0})),
  };
}
