import {randomBytes,scryptSync,timingSafeEqual,createCipheriv,createDecipheriv} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs'
import nodemailer from 'nodemailer'
import {check} from './ledger.mjs'

function secretFile(file,length){
  if(!existsSync(file))writeFileSync(file,randomBytes(length).toString('hex'),{mode:0o600,flag:'wx'})
  return readFileSync(file,'utf8').trim()
}
const short=(s,max=180)=>typeof s==='string'&&s.trim()&&s.length<=max&&!/[\r\n\0]/.test(s)
const email=s=>short(s)&&/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(s)
function profile(b){
  check(short(b.business,65)&&short(b.address,150)&&email(b.email),'Enter your business name, address and billing email.')
  check(typeof b.terms==='string'&&b.terms.length<=700,'Terms must contain at most 700 characters.')
  return {business:b.business.trim(),address:b.address.trim(),email:b.email.trim(),terms:b.terms.trim()}
}
export function transport(s){
  return nodemailer.createTransport({
    host:s.host,port:s.port,secure:s.secure,requireTLS:!s.secure,
    auth:{user:s.user,pass:s.pass},tls:{minVersion:'TLSv1.2',rejectUnauthorized:true},
    connectionTimeout:10000,greetingTimeout:10000,socketTimeout:20000,
    disableFileAccess:true,disableUrlAccess:true
  })
}
export function settingsStore(sql,dir){
  sql.exec('CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY, payload TEXT NOT NULL)')
  const row=sql.prepare('SELECT payload FROM settings WHERE id=1').get()
  const file=dir+'/settings.key'
  if(row&&!process.env.SETTINGS_KEY&&!existsSync(file))throw Error('Restore settings.key from backup before starting.')
  const key=Buffer.from(process.env.SETTINGS_KEY||secretFile(file,32),'hex')
  check(key.length===32,'SETTINGS_KEY must be 64 hexadecimal characters.')
  let settings=null,code
  const setupFile=dir+'/setup-code.txt'
  if(row){
    const [iv,tag,body]=row.payload.split('.').map(v=>Buffer.from(v,'base64'))
    const dec=createDecipheriv('aes-256-gcm',key,iv)
    dec.setAuthTag(tag)
    settings=JSON.parse(Buffer.concat([dec.update(body),dec.final()]).toString())
  }else{
    code=process.env.SETUP_CODE||secretFile(setupFile,12)
    check(code.length>=16,'SETUP_CODE must have at least 16 characters.')
    console.log('First launch: open the CRM and enter '+(process.env.SETUP_CODE?'your SETUP_CODE.':'the one-time code stored in '+setupFile+' (on a private server console run: cat '+setupFile+').'))
  }
  function store(next){
    const iv=randomBytes(12)
    const cipher=createCipheriv('aes-256-gcm',key,iv)
    const data=Buffer.concat([cipher.update(JSON.stringify(next)),cipher.final()])
    sql.prepare('INSERT OR REPLACE INTO settings VALUES (1,?)').run([iv,cipher.getAuthTag(),data].map(b=>b.toString('base64')).join('.'))
    settings=next
  }
  const passwordMatch=p=>settings&&typeof p==='string'&&p.length<256&&timingSafeEqual(scryptSync(p,settings.salt,64),Buffer.from(settings.password,'hex'))
  function setup(b){
    check(!settings,'Setup has already been completed.',409)
    check(typeof b.code==='string'&&b.code.trim()===code,'Check your one-time setup code.',403)
    check(short(b.password,200)&&b.password.length>=14,'Use a password with at least 14 characters.')
    let u
    try{u=new URL(b.url)}catch{check(false,'Check the public CRM URL.')}
    check((u.protocol==='https:'||(['localhost','127.0.0.1'].includes(u.hostname)&&u.protocol==='http:'))&&!u.username&&!u.password&&!u.search&&!u.hash&&/^[/a-zA-Z0-9_-]+$/.test(u.pathname),'Use the HTTPS address of your CRM.')
    const salt=randomBytes(24).toString('hex')
    store({salt,password:scryptSync(b.password,salt,64).toString('hex'),profile:profile(b),url:u.href.replace(/\/$/,''),step:'razorpay'})
    code=null
    if(existsSync(setupFile))unlinkSync(setupFile)
  }
  async function change(b,pendingOrders){
    const current=settings
    const next={...current}
    if(b.section==='profile')next.profile=profile(b)
    else if(b.section==='skip'){
      check(current.step&&b.step===current.step,'Refresh the setup page.')
    }else if(b.section==='razorpay'){
      const {id,secret,webhook}=b
      check(/^rzp_live_[a-zA-Z0-9]+$/.test(id)&&short(secret)&&short(webhook)&&webhook.length>=8,'Enter your live key ID, API secret and webhook secret.')
      check(!pendingOrders||id===current.razorpay?.id,'Settle existing Razorpay orders before changing your key ID.')
      let ok=false
      try{
        const r=await fetch('https://api.razorpay.com/v1/orders?count=1',{headers:{Authorization:'Basic '+Buffer.from(id+':'+secret).toString('base64')},signal:AbortSignal.timeout(12000)})
        ok=r.ok
        await r.body?.cancel()
      }catch{}
      check(ok,'Razorpay verification failed. Check your live credentials and network.')
      next.razorpay={id,secret,webhook}
    }else if(b.section==='smtp'){
      const {host,user,pass,from}=b,port=Number(b.port)
      check(short(host)&&/^[a-zA-Z0-9.-]+$/.test(host)&&Number.isInteger(port)&&port>0&&port<=65535&&short(user)&&short(pass,512)&&email(from),'Check the SMTP server, port, credentials and sender.')
      const smtp={host,port,user,pass,from,secure:b.security==='tls'}
      try{await transport(smtp).verify()}catch{check(false,'SMTP login failed. Check host, port, encryption, username and app password.')}
      next.smtp=smtp
    }else check(false,'Unknown settings section.')
    if(current.step&&(b.section===current.step||b.section==='skip'))next.step=current.step==='razorpay'?'smtp':null
    check(settings===current,'Settings changed. Refresh and try again.',409)
    store(next)
  }
  const safe=()=>({profile:settings.profile,step:settings.step,url:settings.url,
    paymentEnabled:!!settings.razorpay,emailEnabled:!!settings.smtp,
    smtp:settings.smtp?{host:settings.smtp.host,port:settings.smtp.port,secure:settings.smtp.secure,from:settings.smtp.from,user:settings.smtp.user}:null,
    keyId:settings.razorpay?.id})
  return {setup,change,passwordMatch,safe,get config(){return settings}}
}
