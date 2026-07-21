type Row=Record<string,any>;
type BrowserState={people:Row[];accounts:Row[];categories:Row[];transactions:Row[];goals:Row[];investments:Row[];debts:Row[];budgets:Row[];settings:Row;closedMonths:string[]};

const KEY='noir-ledger-browser-v1';
const categories=['Salary','Freelance','Interest'].map((name,i)=>({id:i+1,name,type:'income'})).concat(['Housing','Groceries','Utilities','Transport','Dining','Healthcare','Education','Shopping','Entertainment','EMI payments'].map((name,i)=>({id:i+4,name,type:'expense'})));
const cat=(name:string)=>categories.find(x=>x.name===name)!.id;
const seed:BrowserState={
  people:[{id:1,name:'Arjun Kumar',initials:'AK',color:'#F2A65A',active:1},{id:2,name:'Mira Kapoor',initials:'MK',color:'#B8A1FF',active:1},{id:3,name:'Rohan Kumar',initials:'RK',color:'#69D2C0',active:1},{id:4,name:'Tara Kumar',initials:'TK',color:'#FF8A90',active:1}],
  accounts:[{id:1,name:'Family Current',type:'Bank',opening_balance_paise:18000000,active:1},{id:2,name:'Household Cash',type:'Cash',opening_balance_paise:250000,active:1}],
  categories,
  transactions:[
    {id:1,date:'2026-07-01',type:'income',category_id:cat('Salary'),amount_paise:18500000,account_id:1,description:'Monthly salary',notes:'',tags:'salary',recurring:1,personIds:[1]},
    {id:2,date:'2026-07-02',type:'expense',category_id:cat('Housing'),amount_paise:4200000,account_id:1,description:'Apartment rent',notes:'',tags:'home',recurring:1,personIds:[1]},
    {id:3,date:'2026-07-04',type:'expense',category_id:cat('Groceries'),amount_paise:1285000,account_id:1,description:'Monthly provisions',notes:'',tags:'family',recurring:0,personIds:[2]},
    {id:4,date:'2026-07-06',type:'expense',category_id:cat('Utilities'),amount_paise:465000,account_id:1,description:'Electricity & internet',notes:'',tags:'bills',recurring:1,personIds:[3]},
    {id:5,date:'2026-07-10',type:'income',category_id:cat('Freelance'),amount_paise:3200000,account_id:1,description:'Brand consultation',notes:'',tags:'work',recurring:0,personIds:[2]},
    {id:6,date:'2026-07-12',type:'expense',category_id:cat('Dining'),amount_paise:385000,account_id:2,description:'Sunday lunch',notes:'',tags:'family',recurring:0,personIds:[4]},
    {id:7,date:'2026-06-01',type:'income',category_id:cat('Salary'),amount_paise:18000000,account_id:1,description:'Monthly salary',notes:'',tags:'salary',recurring:1,personIds:[1]},
    {id:8,date:'2026-06-03',type:'expense',category_id:cat('Housing'),amount_paise:4200000,account_id:1,description:'Apartment rent',notes:'',tags:'home',recurring:1,personIds:[1]},
    {id:9,date:'2026-06-08',type:'expense',category_id:cat('Groceries'),amount_paise:1160000,account_id:1,description:'Monthly provisions',notes:'',tags:'family',recurring:0,personIds:[2]}
  ],
  goals:[{id:1,name:'Emergency reserve',person_id:1,person:'Arjun Kumar',target_paise:12000000,saved_paise:7600000,target_date:'2026-12-31',color:'#F2A65A'}],
  investments:[{id:1,name:'Index portfolio',type:'Mutual fund',person_id:1,person:'Arjun Kumar',institution:'Zerodha',invested_paise:8500000,current_paise:9360000,purchase_date:'2025-04-01',notes:''}],
  debts:[{id:1,name:'Home renovation loan',kind:'debt',person_id:1,person:'Arjun Kumar',original_paise:5000000,outstanding_paise:3250000,interest_rate:9.4,due_date:'2027-02-01',status:'active',notes:''}],
  budgets:[{id:1,month:'2026-07',category_id:cat('Groceries'),category:'Groceries',person_id:null,amount_paise:1800000}],
  settings:{currency:'INR',appName:'Noir Ledger'},closedMonths:[]
};

const load=():BrowserState=>{try{return JSON.parse(localStorage.getItem(KEY)||'null')||structuredClone(seed)}catch{return structuredClone(seed)}};
const save=(state:BrowserState)=>localStorage.setItem(KEY,JSON.stringify(state));
const json=(value:any,status=200)=>Promise.resolve(new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}}));
const body=async(init?:RequestInit)=>init?.body?JSON.parse(String(init.body)):{};
const enriched=(state:BrowserState):Row[]=>state.transactions.map(t=>({...t,category:state.categories.find(c=>c.id===Number(t.category_id))?.name||null,account:state.accounts.find(a=>a.id===Number(t.account_id))?.name||null,people:(t.personIds||[]).map((id:number)=>state.people.find(p=>p.id===id)?.name).filter(Boolean).join(', ')} as Row)).sort((a,b)=>b.date.localeCompare(a.date)||b.id-a.id);
const bootstrap=(state:BrowserState)=>{const transactions=enriched(state);const summary=transactions.reduce((a,t)=>{if(['income','refund','loan_repayment_received'].includes(t.type))a.income+=t.amount_paise;if(t.type==='expense')a.expenses+=t.amount_paise;return a},{income:0,expenses:0,cashFlow:0,savingsRate:0});summary.cashFlow=summary.income-summary.expenses;summary.savingsRate=summary.income?Math.round(summary.cashFlow/summary.income*1000)/10:0;return{...state,transactions,summary}};
const csv=(state:BrowserState)=>{const esc=(v:any)=>`"${String(v??'').replaceAll('"','""')}"`;return['Date,Type,Category,Amount,Account,People,Description',...enriched(state).map(t=>[t.date,t.type,t.category,(t.amount_paise/100).toFixed(2),t.account,t.people,t.description].map(esc).join(','))].join('\n')};
const backup=(state:BrowserState)=>JSON.stringify({version:1,createdAt:new Date().toISOString(),storage:'browser',data:state},null,2);
const download=(content:string,name:string,type:string)=>{const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};

export function installBrowserApi(){
  if(import.meta.env.VITE_BROWSER_MODE!=='true')return;
  document.documentElement.dataset.storage='browser';
  const nativeFetch=window.fetch.bind(window);
  window.fetch=async(input:RequestInfo|URL,init?:RequestInit)=>{
    const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,location.href);
    if(!url.pathname.startsWith('/api/'))return nativeFetch(input,init);
    const state=load(),method=(init?.method||'GET').toUpperCase();
    if(url.pathname==='/api/bootstrap')return json(bootstrap(state));
    if(url.pathname==='/api/transactions'&&method==='POST'){
      const b=await body(init);if(!b.date||!b.type||!b.description||!(Number(b.amount)>0))return json({error:'Date, description, type and a positive amount are required.'},400);
      if(state.closedMonths.includes(b.date.slice(0,7)))return json({error:'This month is closed. Reopen it before editing.'},409);
      const id=Math.max(0,...state.transactions.map(t=>t.id))+1;state.transactions.push({id,date:b.date,type:b.type,category_id:Number(b.categoryId)||null,amount_paise:Math.round(Number(b.amount)*100),account_id:Number(b.accountId)||null,description:b.description,notes:b.notes||'',tags:b.tags||'',recurring:b.recurring?1:0,personIds:(b.people||[]).map(Number),created_at:new Date().toISOString(),updated_at:new Date().toISOString()});save(state);return json({id},201);
    }
    const txMatch=url.pathname.match(/^\/api\/transactions\/(\d+)$/);if(txMatch){const id=Number(txMatch[1]),index=state.transactions.findIndex(t=>t.id===id);if(index<0)return json({error:'Not found'},404);if(method==='DELETE'){const[old]=state.transactions.splice(index,1);save(state);return json(old)}if(method==='PUT'){const b=await body(init);state.transactions[index]={...state.transactions[index],date:b.date,type:b.type,category_id:Number(b.categoryId)||null,amount_paise:Math.round(Number(b.amount)*100),account_id:Number(b.accountId)||null,description:b.description,notes:b.notes||'',tags:b.tags||'',recurring:b.recurring?1:0,personIds:(b.people||[]).map(Number),updated_at:new Date().toISOString()};save(state);return json({ok:true})}}
    if(url.pathname==='/api/people'&&method==='POST'){const b=await body(init);if(!b.name?.trim())return json({error:'Name is required'},400);const id=Math.max(0,...state.people.map(p=>p.id))+1,name=b.name.trim();state.people.push({id,name,initials:name.split(/\s+/).map((x:string)=>x[0]).join('').slice(0,2).toUpperCase(),color:b.color||'#F2A65A',active:1});save(state);return json({id},201)}
    const personMatch=url.pathname.match(/^\/api\/people\/(\d+)$/);if(personMatch){const id=Number(personMatch[1]),index=state.people.findIndex(p=>p.id===id);if(index<0)return json({error:'Not found'},404);if(method==='PUT'){const b=await body(init);state.people[index]={...state.people[index],name:b.name,color:b.color,active:b.active?1:0};save(state);return json({ok:true})}if(method==='DELETE'){if(state.transactions.some(t=>t.personIds?.includes(id)))return json({error:'Deactivate this person because they have financial history.'},409);state.people.splice(index,1);save(state);return json({ok:true})}}
    const monthMatch=url.pathname.match(/^\/api\/months\/(\d{4}-\d{2})\/toggle$/);if(monthMatch&&method==='POST'){const month=monthMatch[1],index=state.closedMonths.indexOf(month);index<0?state.closedMonths.push(month):state.closedMonths.splice(index,1);save(state);return json({closed:index<0})}
    if(url.pathname==='/api/export.csv')return Promise.resolve(new Response(csv(state),{headers:{'Content-Type':'text/csv','Content-Disposition':'attachment; filename="noir-ledger-transactions.csv"'}}));
    if(url.pathname==='/api/backup')return Promise.resolve(new Response(backup(state),{headers:{'Content-Type':'application/json','Content-Disposition':'attachment; filename="noir-ledger-backup.json"'}}));
    return json({error:'Unsupported browser-local endpoint'},404);
  };
  document.addEventListener('click',event=>{const target=event.target as HTMLElement|null;const anchor=target?.closest('a');if(!anchor)return;const path=new URL(anchor.href,location.href).pathname;if(path==='/api/export.csv'||path==='/api/backup'){event.preventDefault();const state=load();path.endsWith('.csv')?download(csv(state),'noir-ledger-transactions.csv','text/csv'):download(backup(state),'noir-ledger-backup.json','application/json')}});
}
