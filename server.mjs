import http from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync,mkdirSync} from 'node:fs'
import {createHmac,timingSafeEqual,createHash} from 'node:crypto'
import {check,day,money,token,account,client,project,invoice,settle,fresh} from './ledger.mjs'
import {renderPDF} from './invoice.mjs'

import {settingsStore,transport} from './setup.mjs'
const env=process.env
const port=Number(env.PORT||3100)
const mount=(env.BASE_PATH||'').replace(/\/$/,'')
check(!mount||/^\/[a-zA-Z0-9_-]+$/.test(mount),'Use a single URL path segment.')
const dir=env.DATA_DIR||'data'
mkdirSync(dir,{recursive:true,mode:0o700})
const sql=new DatabaseSync(dir+'/live.sqlite')
sql.exec('CREATE TABLE IF NOT EXISTS ledger (id INTEGER PRIMARY KEY, content TEXT NOT NULL)')
const row=sql.prepare('SELECT content FROM ledger WHERE id=1').get()
let db=row?JSON.parse(row.content):fresh()
const save=()=>sql.prepare('INSERT OR REPLACE INTO ledger VALUES(1,?)').run(JSON.stringify(db))
if(!row)save()
const sessions=new Map(),pending=new Set(),mailing=new Set()
const digest=s=>createHash('sha256').update(s).digest()
const equal=(a,b)=>typeof a==='string'&&timingSafeEqual(digest(a),digest(b))
const signed=(key,str)=>createHmac('sha256',key).update(str).digest('hex')
const store=settingsStore(sql,dir)
const config=()=>store.config
const url=()=>config().url
const checkout=()=>config()?.razorpay
const sender=i=>i.seller||config().profile
const documentFor=i=>renderPDF(i,url()+'/pay/'+i.key,sender(i))
function byToken(k){
  const i=db.invoices.find(i=>i.key===k&&i.status!=='Void')
  check(i,'This payment link is unavailable.',404)
  return i
}
function balance(i){
  const received=db.invoices.filter(x=>x.project===i.project&&x.status==='Paid').reduce((s,x)=>s+x.amount,0)
  const fee=db.projects.find(p=>p.id===i.project).total
  return {received,fee,remaining:fee-received}
}
function publicInfo(i){
  const snapshot=balance(i)
  return {paymentEnabled:!!checkout(),seller:sender(i).business,...snapshot,invoice:{id:i.id,key:i.key,client:{name:i.client.name},name:i.name,amount:i.amount,status:i.status,paid:i.paid,due:i.due,label:i.label,scope:i.scope}}
}
function queue(i,receipt){
  const type=receipt?'Receipt':'Invoice'
  const subject=type+' '+i.id+' · '+sender(i).business
  const text='Hi '+i.client.name+',\n\n'+(receipt?'We received '+money(i.amount)+' for ':'Please pay '+money(i.amount)+' for ')+i.name+' ('+i.label+').'+
    (receipt?' Thank you! Remaining project balance: '+money(balance(i).remaining)+'.':' Payment is due on '+i.due+'.')+'\n\n'+(receipt?'View your paid invoice':'View invoice and pay')+': '+url()+'/pay/'+i.key+'\n\n'+sender(i).business
  const message={id:token(),invoice:i.id,to:i.client.email,subject,text,type,status:config().smtp?'Queued':'Unsent',created:Date.now(),attempts:0}
  db.mail.unshift(message)
  return message
}
async function deliver(msg){
  if(!config()?.smtp||mailing.has(msg.id)||msg.status==='Sent'||msg.status==='Cancelled')return
  mailing.add(msg.id)
  try{
    msg.attempts++
    const smtp=config().smtp
    const i=byToken(db.invoices.find(v=>v.id===msg.invoice).key)
    const attachment=await documentFor(i)
    if(msg.status==='Cancelled')return
    await transport(smtp).sendMail({from:{name:sender(i).business,address:smtp.from},to:{address:msg.to,name:i.client.name},
      subject:msg.subject,text:msg.text,messageId:'<'+msg.id+'@'+smtp.from.split('@')[1]+'>',
      attachments:[{filename:msg.type+'-'+i.id+'.pdf',content:attachment,contentType:'application/pdf'}]})
    msg.status='Sent'
  }catch{if(msg.status!=='Cancelled')msg.status='Failed'}
  finally{mailing.delete(msg.id);save()}
}
function cancelRequests(i){
  for(const m of db.mail)if(m.invoice===i.id&&m.type==='Invoice'&&['Queued','Failed','Unsent'].includes(m.status))m.status='Cancelled'
}
function paid(i,method,ref){
  if(!settle(db,i,method,ref))return
  cancelRequests(i)
  const msg=queue(i,true)
  save()
  void deliver(msg)
}
setInterval(()=>{
  for(const m of db.mail)if(['Queued','Failed'].includes(m.status)&&m.attempts<5)void deliver(m)
},60000).unref()
async function razor(path,payload){
  const res=await fetch('https://api.razorpay.com/v1/'+path,{method:payload?'POST':'GET',headers:{Authorization:'Basic '+Buffer.from(checkout().id+':'+checkout().secret).toString('base64'),'Content-Type':'application/json'},
    body:payload?JSON.stringify(payload):undefined,signal:AbortSignal.timeout(15000)})
  check(res.ok,'Razorpay is unavailable. Please try again.',502)
  return res.json()
}
async function order(i){
  check(checkout()&&i.status==='Open','Online payments are unavailable.')
  if(!i.order){
    check(!pending.has(i.id),'Checkout is being prepared. Try again.',409)
    pending.add(i.id)
    try{
      const o=await razor('orders',{amount:i.amount,currency:'INR',receipt:i.id+'-'+i.key.slice(0,8)})
      check(o.id&&o.amount===i.amount&&o.currency==='INR','Order mismatch')
      i.order=o.id
      save()
    }finally{pending.delete(i.id)}
  }
  return {key:checkout().id,order_id:i.order,amount:i.amount,currency:'INR'}
}
function captured(i,p){
  check(i&&i.order&&p?.order_id===i.order&&p.id&&p.amount===i.amount&&p.currency==='INR'&&p.status==='captured','Payment has not been confirmed.',409)
  paid(i,'Razorpay',p.id)
}
function webhook(raw,sig){
  check(checkout()&&equal(sig,signed(checkout().webhook,raw)),'Invalid signature',401)
  const event=JSON.parse(raw)
  if(['payment.captured','order.paid'].includes(event.event)){
    const p=event.payload.payment.entity
    const i=db.invoices.find(i=>i.order&&i.order===p.order_id)
    if(i)captured(i,p)
  }
}
const attempts=[]
function asset(name){
  const bytes=readFileSync('web/'+name)
  if(name!=='index.html'||!mount)return bytes
  return Buffer.from(bytes.toString().replace('<base href="/">','<base href="'+mount+'/">'))
}
const files={'/':['index.html','text/html'],'/style.css':['style.css','text/css'],'/app.js':['app.js','text/javascript'],'/mark.svg':['mark.svg','image/svg+xml'],'/inter.woff2':['inter.woff2','font/woff2'],'/space.woff2':['space.woff2','font/woff2']}
export const server=http.createServer(async(req,res)=>{
  const send=(obj,status=200,type='application/json')=>{
    res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY','X-Robots-Tag':'noindex,nofollow'})
    res.end(Buffer.isBuffer(obj)?obj:JSON.stringify(obj))
  }
  try{
    const path=new URL(req.url,'http://localhost').pathname
    const post=req.method==='POST'
    check(post||req.method==='GET','Method unsupported',405)
    if(!post&&Object.hasOwn(files,path)){
      const [name,type]=files[path]
      return send(asset(name),200,type)
    }
    let raw=''
    if(post){
      req.setEncoding('utf8')
      for await(const chunk of req){raw+=chunk;check(raw.length<64000,'Request too large',413)}
      if(path==='/api/webhook'){
        webhook(raw,req.headers['x-razorpay-signature'])
        return send({ok:true})
      }
      check(req.headers['content-type']?.startsWith('application/json')&&req.headers['sec-fetch-site']!=='cross-site','Invalid origin',403)
      if(config()&&req.headers.origin)check(req.headers.origin===new URL(url()).origin,'Invalid site origin',403)
    }
    const b=post?JSON.parse(raw):{}
    check(b&&typeof b==='object','Invalid data')
    if(path==='/api/bootstrap'&&!post)return send({setup:!config()})
    const pay=config()&&path.match(/^\/pay\/([a-f0-9]{48})(?:\/(pdf|invoice|order|verify|info))?$/)
    if(pay){
      const i=byToken(pay[1])
      if(!post&&!pay[2])return send(asset('index.html'),200,'text/html')
      if(!post&&pay[2]==='info')return send(publicInfo(i))
      if(!post&&pay[2]==='invoice'&&i.paid){
        res.setHeader('Content-Disposition','attachment; filename="Invoice-'+i.id+'.pdf"')
        return send(await renderPDF({...i,paid:null,settled:i.paid},null,sender(i)),200,'application/pdf')
      }
      if(!post&&pay[2]==='pdf'){
        res.setHeader('Content-Disposition','attachment; filename="'+(i.paid?'Receipt-':'Invoice-')+i.id+'.pdf"')
        return send(await documentFor(i),200,'application/pdf')
      }
      if(post&&pay[2]==='order')return send(await order(i))
      if(post&&pay[2]==='verify'){
        check(i.order&&/^pay_[A-Za-z0-9]+$/.test(b.razorpay_payment_id)&&b.razorpay_order_id===i.order&&equal(b.razorpay_signature,signed(checkout().secret,i.order+'|'+b.razorpay_payment_id)),'Invalid checkout signature',403)
        const payment=await razor('payments/'+b.razorpay_payment_id)
        check(payment.id===b.razorpay_payment_id,'Payment ID mismatch')
        captured(i,payment)
        return send(publicInfo(i))
      }
      check(false,'Invalid payment action',404)
    }
    const sid=req.headers.cookie?.match(/(?:^|; )sky_session=([a-f0-9]+)/)?.[1]
    if(post&&['/api/login','/api/setup'].includes(path)){
      while(attempts.length&&attempts[0]<Date.now()-60000)attempts.shift()
      check(attempts.length<10,'Too many attempts. Wait a minute.',429)
      attempts.push(Date.now())
      if(path==='/api/setup'){
        check(typeof b.url==='string'&&b.url.replace(/\/$/,'')===req.headers.origin+mount,'Open the CRM at its public address to complete setup.')
        store.setup(b)
      }else check(store.passwordMatch(b.password),'Incorrect password',401)
      const id=token()
      sessions.set(id,Date.now()+28800000)
      res.setHeader('Set-Cookie','sky_session='+id+'; HttpOnly; '+(url().startsWith('https:')?'Secure; ':'')+'SameSite=Strict; Path='+mount+'/; Max-Age=28800')
      return send({ok:true})
    }
    check(config()&&sessions.get(sid)>Date.now(),'Sign in required',401)
    if(!post&&path==='/api/state')return send({...db,...store.safe(),today:day()})
    if(post&&path==='/api/settings'){
      await store.change(b,pending.size||db.invoices.some(i=>i.order&&i.status==='Open'))
      return send(store.safe())
    }
    const quote=path.match(/^\/api\/quote\/([a-f0-9]{48})$/)
    if(!post&&quote){
      const {p}=account(db,quote[1])
      const owner=db.clients.find(c=>c.id===p.client)
      const doc={...p,id:'QT-'+day().slice(0,4)+'-'+String(db.projects.length-db.projects.indexOf(p)).padStart(3,'0'),quote:true,name:p.title,issued:day(),due:day(14),client:owner,amount:p.total}
      res.setHeader('Content-Disposition','attachment; filename="'+doc.id+'.pdf"')
      return send(await renderPDF(doc,null,config().profile),200,'application/pdf')
    }
    check(post,'Not found',404)
    let result={ok:true}
    if(path==='/api/logout'){
      sessions.delete(sid)
      res.setHeader('Set-Cookie','sky_session=; HttpOnly; SameSite=Strict; Path='+mount+'/; Max-Age=0')
    }
    else if(path==='/api/client')result=client(db,b)
    else if(path==='/api/project')result=project(db,b)
    else if(path==='/api/invoice'){result=invoice(db,b);result.seller=config().profile}
    
    else{
      const i=byToken(b.key)
      if(path==='/api/reconcile'){
        check(i.order,'No Razorpay order')
        const list=await razor('orders/'+i.order+'/payments')
        captured(i,list.items.find(p=>p.status==='captured'))
        return send({ok:true})
      }
      if(path==='/api/email'){
        check(config().smtp,'Connect SMTP in Settings to send email.')
        const msg=queue(i,i.status==='Paid')
        save()
        await deliver(msg)
        return send(msg)
      }
      if(path==='/api/retry'){
        const msg=db.mail.find(m=>m.invoice===i.id&&m.id===b.id&&['Failed','Unsent'].includes(m.status))
        check(msg&&config().smtp,'Connect SMTP to send email.')
        await deliver(msg)
        return send(msg)
      }
      check(i.status==='Open'&&!i.order&&!pending.has(i.id),'Invoice is locked because checkout has started or payment was received.',409)
      if(path==='/api/void'){i.status='Void';cancelRequests(i)}
      else if(path==='/api/manual'){
        check(typeof b.ref==='string'&&b.ref.trim()&&b.ref.length<=80,'Add a unique transfer reference')
        paid(i,'Bank transfer',b.ref.trim())
      }else check(false,'Unknown action',404)
    }
    save()
    send(result)
  }catch(e){
    if(!e.status)console.error(e.name)
    send({error:e.status?e.message:'Cannot process request. Please try again.'},e.status||500)
  }
})
server.listen(port,env.HOST||'127.0.0.1',()=>console.log('Skybeam CRM · port '+port))
