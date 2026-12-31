import { randomBytes } from 'node:crypto'
export const token=()=>randomBytes(24).toString('hex')
export function check(condition,message,status=400){
  if(!condition)throw Object.assign(new Error(message),{status})
}
export const money=n=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:n%100?2:0}).format(n/100)
export const day=(offset=0)=>new Date(Date.now()+19800000+86400000*offset).toISOString().slice(0,10)
function field(s,label,max,optional=false){
  check(typeof s==='string'&&(optional||s.trim())&&s.trim().length<=max,'Check '+label)
  return s.trim()
}
export function amount(n){
  check(Number.isSafeInteger(n)&&n>=100&&n<=10000000000,'Enter an amount between ₹1 and ₹10 crore')
  return n
}
export function account(db,id){
  const p=db.projects.find(p=>p.id===id)
  check(p,'Project not found')
  const invoices=db.invoices.filter(i=>i.project===id&&i.status!=='Void')
  const billed=invoices.reduce((a,i)=>a+i.amount,0)
  return {p,billed,available:p.total-billed}
}
export function client(db,b){
  const name=field(b.name,'client name',80), email=field(b.email,'email',160).toLowerCase()
  check(/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email),'Enter a valid email')
  check(!db.clients.some(c=>c.email===email&&c.id!==b.id),'This email already belongs to another client')
  const data={name,email,phone:field(b.phone||'','phone',32,true),address:field(b.address||'','billing address',180,true)}
  if(b.id){
    const c=db.clients.find(c=>c.id===b.id)
    check(c,'Client not found')
    return Object.assign(c,data)
  }
  const c={...data,id:token(),number:db.clients.length+1}
  db.clients.unshift(c)
  return c
}
export function project(db,b){
  const data={title:field(b.title,'project title',100),scope:field(b.scope,'work description',800),total:amount(b.total),stage:b.stage}
  data.timeline=field(b.timeline||'','timeline',32,true)
  data.items=(b.items||[]).map(x=>({name:field(x.name,'deliverable',80),detail:field(x.detail||'','item description',140,true),amount:amount(x.amount)}))
  check(data.items.length<=12,'Use up to 12 line items.')
  check(!data.items.length||data.items.reduce((a,x)=>a+x.amount,0)===data.total,'Deliverable amounts must equal the agreed project fee.')
  data.schedule=field(b.schedule||'','payment schedule',220,true)
  check(data.schedule.split('\n').length<=4,'Enter up to four payment stages.')
  check(['Planned','In progress','Completed','On hold'].includes(data.stage),'Select a project stage')
  if(b.id){
    const {p,billed}=account(db,b.id)
    check(data.total>=billed,'The agreed fee cannot be less than the amount invoiced')
    check(data.total===billed||data.total-billed>=100,'Leave at least ₹1 unbilled or match the invoiced total')
    return Object.assign(p,data)
  }
  const owner=b.newClient?client(db,b.newClient):db.clients.find(c=>c.id===b.client)
  check(owner,'Select a client')
  const p={...data,client:owner.id,id:token()}
  db.projects.unshift(p)
  return p
}
export function invoice(db,b){
  const {p,available}=account(db,b.project)
  const value=amount(b.amount)
  check(value<=available,'Only '+money(available)+' remains to invoice')
  check(value===available||available-value>=100,'Leave at least ₹1 for a future invoice or request the full balance')
  const due=field(b.due,'due date',10)
  check(/^\d{4}-\d\d-\d\d$/.test(due)&&Number.isFinite(Date.parse(due))&&new Date(due).toISOString().slice(0,10)===due,'Choose a valid due date')
  const label=field(b.label,'invoice description',100)
  const item={id:'SB-'+String(db.counter++).padStart(4,'0'),key:token(),project:p.id,name:p.title,scope:p.scope,total:p.total,
    items:p.items,timeline:p.timeline,schedule:p.schedule,client:{...db.clients.find(c=>c.id===p.client)},label,amount:value,issued:day(),due,status:'Open'}
  db.invoices.unshift(item)
  return item
}
export function settle(db,i,method,ref,when=day()){
  if(i.status==='Paid'&&i.ref===ref)return false
  check(i.status==='Open','Invoice is closed',409)
  check(!db.invoices.some(x=>x.ref===ref),'Payment reference already recorded',409)
  Object.assign(i,{status:'Paid',paid:when,method,ref})
  return true
}
export function fresh(){
  return {clients:[],projects:[],invoices:[],counter:1,mail:[]}
}
