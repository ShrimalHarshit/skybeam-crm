import nodemailer from 'nodemailer'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {createHmac} from 'node:crypto'
import {fresh,client,project,invoice,account,day} from './ledger.mjs'

const example={title:'Portfolio',scope:'Responsive site',total:10000000,stage:'In progress',newClient:{name:'Example',email:'accounts@example.com'}}
const half={amount:5000000,due:day(7),label:'Deposit'}
test('Deposit reserves only its portion of the agreed fee',()=>{
  const db=fresh()
  const p=project(db,example)
  const i=invoice(db,{...half,project:p.id})
  assert.equal(account(db,p.id).available,5000000)
  assert.throws(()=>invoice(db,{...half,project:p.id,amount:5000001}))
  assert.throws(()=>project(db,{...example,id:p.id,total:200}))
  assert.throws(()=>invoice(db,{...half,project:p.id,amount:-1}))
  client(db,{id:p.client,name:'Updated',email:'changed@example.com'})
  assert.equal(i.client.name,'Example')
  i.status='Void'
  assert.equal(account(db,p.id).available,p.total)
})
test('Authenticated checkout, payment verification, webhook deduplication and email outbox',async t=>{
  process.env.PORT='0'
  process.env.HOST='127.0.0.1'
  process.env.DATA_DIR=mkdtempSync(tmpdir()+'/skybeam-test-')
  process.env.SETUP_CODE='one-time-unit-test-code'
  const real=globalThis.fetch,emails=[]
  const original=nodemailer.createTransport
  nodemailer.createTransport=opts=>({
    verify:async()=>{if(opts.auth.pass==='wrong')throw Error()},
    sendMail:async msg=>{emails.push(msg);return {accepted:[msg.to.address]}}
  })
  let order=0,captured
  globalThis.fetch=async (url,opts)=>{
    if(url.endsWith('orders?count=1'))return Response.json({items:[]})
    if(url.endsWith('/v1/orders'))return Response.json({...JSON.parse(opts.body),id:'order_'+(++order)})
    if(url.includes('/v1/payments/'))return Response.json(captured)
    throw Error('Unexpected call')
  }
  const {server}=await import('./server.mjs')
  if(!server.listening)await once(server,'listening')
  t.after(()=>{server.close();globalThis.fetch=real;nodemailer.createTransport=original})
  let cookie=''
  const call=(path,body,headers={})=>real('http://127.0.0.1:'+server.address().port+'/'+path,{method:body?'POST':'GET',headers:{origin:'https://example.com',cookie,'content-type':'application/json',...headers},body:body?JSON.stringify(body):undefined})
  async function ok(path,b){
    const r=await call(path,b)
    const data=await r.json()
    assert.equal(r.status,200,JSON.stringify(data))
    return data
  }
  assert.equal((await call('api/state')).status,401)
  const setup={business:'Example Studio',address:'Nashik',email:'studio@example.com',terms:'',password:'example-password-12345',url:'https://example.com'}
  assert.equal((await call('api/setup',{...setup,code:'bad'})).status,403)
  const login=await call('api/setup',{...setup,code:process.env.SETUP_CODE})
  assert.equal(login.status,200)
  assert.equal((await call('api/setup',{...setup,code:process.env.SETUP_CODE})).status,409)
  cookie=login.headers.get('set-cookie').split(';')[0]
  await ok('api/settings',{section:'skip',step:'razorpay'})
  await ok('api/settings',{section:'skip',step:'smtp'})
  assert.equal((await ok('api/state')).clients.length,0)
  const p=await ok('api/project',example)
  const i=await ok('api/invoice',{...half,project:p.id})
  const pay='pay/'+i.key
  assert.equal((await call(pay+'/order',{})).status,400)
  assert.equal((await call('api/email',{key:i.key})).status,400)
  await ok('api/settings',{section:'razorpay',id:'rzp_live_unitFixture',secret:'checkout-secret',webhook:'webhook-secret'})
  const smtp={section:'smtp',user:'user',host:'smtp.example.com',port:465,security:'tls',from:'billing@example.com'}
  assert.equal((await call('api/settings',{...smtp,pass:'wrong'})).status,400)
  await ok('api/settings',{...smtp,pass:'smtp-secret'})
  const state=JSON.stringify(await ok('api/state'))
  for(const s of ['smtp-secret','checkout-secret','webhook-secret'])assert.ok(!state.includes(s))
  await ok('api/email',{key:i.key})
  assert.equal(emails.length,1)
  assert.match(emails[0].text,new RegExp(pay))
  assert.equal((await call(pay+'/pdf')).headers.get('content-type'),'application/pdf')
  assert.equal(emails[0].attachments[0].content.subarray(0,4).toString(),'%PDF')
  const o=await ok(pay+'/order',{amount:1})
  assert.equal(o.amount,half.amount)
  assert.equal((await ok(pay+'/order',{})).order_id,o.order_id)
  assert.equal((await call('api/manual',{key:i.key,ref:'alternate'})).status,409)
  const hash=(s,m)=>createHmac('sha256',s).update(m).digest('hex')
  captured={id:'pay_123',status:'captured',amount:o.amount,currency:'INR',order_id:o.order_id}
  const event={event:'payment.captured',payload:{payment:{entity:captured}}}
  const hook=()=>call('api/webhook',event,{'x-razorpay-signature':hash('webhook-secret',JSON.stringify(event))})
  const body={razorpay_payment_id:captured.id,razorpay_order_id:o.order_id}
  assert.equal((await call(pay+'/verify',body)).status,403)
  assert.equal((await call('api/webhook',event)).status,401)
  captured.amount=1
  assert.equal((await hook()).status,409)
  captured.amount=o.amount
  body.razorpay_signature=hash('checkout-secret',o.order_id+'|'+captured.id)
  captured.status='authorized'
  assert.equal((await call(pay+'/verify',body)).status,409)
  captured.status='captured'
  await ok(pay+'/verify',body)
  assert.equal((await hook()).status,200)
  assert.equal((await hook()).status,200)
  await new Promise(r=>setTimeout(r,200))
  assert.equal(emails.length,2)
  assert.match(emails[1].subject,/Receipt/)
  assert.equal((await ok(pay+'/info')).remaining,5000000)
  const next=await ok('api/invoice',{...half,project:p.id,label:'Balance'})
  captured.order_id=(await ok('pay/'+next.key+'/order',{})).order_id
  captured.id='pay_456'
  assert.equal((await hook()).status,200)
  assert.equal((await ok(pay+'/info')).remaining,0)
  await new Promise(r=>setTimeout(r,200))
  assert.equal(emails.length,3)
})
