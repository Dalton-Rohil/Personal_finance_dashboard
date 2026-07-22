export type MoneyRow={type:string;amountPaise:number};
const incomeTypes=new Set(['income','refund','investment_dividend']);
const expenseTypes=new Set(['expense','fund_spend']);
export function summarise(rows:MoneyRow[]){
  const income=rows.filter(r=>incomeTypes.has(r.type)).reduce((s,r)=>s+r.amountPaise,0);
  const expenses=rows.filter(r=>expenseTypes.has(r.type)).reduce((s,r)=>s+r.amountPaise,0);
  return {income,expenses,cashFlow:income-expenses,savingsRate:income?Math.round(((income-expenses)/income)*1000)/10:0};
}
export const fromRupees=(value:number)=>Math.round(value*100);
export const toRupees=(paise:number)=>paise/100;
