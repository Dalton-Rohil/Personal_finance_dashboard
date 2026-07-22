import{describe,expect,it}from'vitest';
import{calculateLedger}from'./ledger.ts';

describe('manual ledger calculations',()=>{
  const accounts=[
    {id:1,type:'bank',opening_balance_paise:100_000},
    {id:2,type:'cash',opening_balance_paise:10_000},
    {id:3,type:'credit_card',opening_balance_paise:20_000},
  ];

  it('updates bank, cash, transfer, and credit-card balances without double counting',()=>{
    const result=calculateLedger(accounts,[
      {type:'income',amount_paise:50_000,account_id:1},
      {type:'expense',amount_paise:10_000,account_id:1},
      {type:'transfer',amount_paise:5_000,account_id:1,to_account_id:2},
      {type:'expense',amount_paise:8_000,account_id:3},
      {type:'transfer',amount_paise:7_000,account_id:1,to_account_id:3},
    ],[]);
    expect(result.accounts.map(account=>account.current_balance_paise)).toEqual([128_000,15_000,21_000]);
  });

  it('allocates goal money without reducing the real bank balance',()=>{
    const result=calculateLedger(accounts,[
      {type:'savings_contribution',amount_paise:15_000,account_id:1,goal_id:9},
    ],[{id:9,saved_paise:5_000,account_id:1}]);
    expect(result.accounts[0].current_balance_paise).toBe(100_000);
    expect(result.accounts[0].allocated_paise).toBe(20_000);
    expect(result.accounts[0].available_balance_paise).toBe(80_000);
    expect(result.goals[0].current_saved_paise).toBe(20_000);
  });

  it('tracks a monthly fund and debits its real bank only when money is spent',()=>{
    const result=calculateLedger(accounts,[
      {type:'fund_contribution',amount_paise:10_000,account_id:1,savings_fund_id:4},
      {type:'fund_spend',amount_paise:12_000,account_id:1,savings_fund_id:4},
    ],[],[{id:4,opening_balance_paise:20_000,account_id:1}]);
    expect(result.savingsFunds[0].current_balance_paise).toBe(18_000);
    expect(result.accounts[0].current_balance_paise).toBe(88_000);
    expect(result.accounts[0].allocated_paise).toBe(18_000);
    expect(result.accounts[0].available_balance_paise).toBe(70_000);
  });

  it('updates real accounts for borrowing, lending, and repayments',()=>{
    const result=calculateLedger(accounts,[
      {type:'debt_borrowed',amount_paise:50_000,account_id:1,debt_id:2},
      {type:'debt_repayment',amount_paise:10_000,account_id:1,debt_id:2},
      {type:'loan_given',amount_paise:15_000,account_id:1,debt_id:3},
      {type:'loan_repayment_received',amount_paise:5_000,account_id:1,debt_id:3},
      {type:'loan_received',amount_paise:80_000,account_id:1,loan_id:4},
      {type:'loan_repayment_made',amount_paise:8_000,account_id:1,loan_id:4},
    ],[]);
    expect(result.accounts[0].current_balance_paise).toBe(202_000);
  });

  it('debits contributions and credits withdrawals and investment payouts',()=>{
    const result=calculateLedger(accounts,[
      {type:'investment_contribution',amount_paise:30_000,account_id:1,investment_id:2},
      {type:'investment_withdrawal',amount_paise:8_000,account_id:1,investment_id:2},
      {type:'investment_dividend',amount_paise:2_000,account_id:1,investment_id:2},
    ],[]);
    expect(result.accounts[0].current_balance_paise).toBe(80_000);
  });
});
