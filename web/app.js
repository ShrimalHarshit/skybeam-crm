const $=s=>document.querySelector(s)
const app=$('#app'),modal=$('#modal'),toast=$('#toast')
const root=new URL(document.baseURI),payPath=location.pathname.slice(root.pathname.length)
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const money=n=>'₹'+(n/100).toLocaleString('en-IN',{minimumFractionDigits:n%100?2:0,maximumFractionDigits:2})
const date=d=>new Date(d+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})
const link=i=>root.href+'pay/'+i.key
const paths={
  Overview:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  Clients:'M3 20v-2a5 5 0 015-5h3a5 5 0 015 5v2M13 7a3.5 3.5 0 11-7 0 3.5 3.5 0 017 0M17 4a3.5 3.5 0 010 6.5M18 14q4 1 3 6',
  Projects:'M3 6q0-2 2-2h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2zM3 10h18',
  Invoices:'M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6M9 12h6',
  plus:'M12 5v14M5 12h14',arrow:'M5 12h14m-6-6 6 6-6 6',close:'M6 6l12 12M6 18 18 6',
  external:'M6 18L18 6M7 6h11v11',search:'M17 10a7 7 0 11-14 0 7 7 0 0114 0M15 15l6 6',
  link:'M10 13a4.7 4.7 0 007 0l3-3a4.5 4.5 0 00-6.4-6.4l-2 2M14 11a4.7 4.7 0 00-7 0l-3 3a4.5 4.5 0 006.4 6.4l2-2',
  more:'M5 12h.2M12 12h.2M19 12h.2',download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  mail:'M3 5h18v14H3zM3 6l9 7 9-7',down:'M6 9l6 6 6-6',clock:'M21 12a9 9 0 11-18 0 9 9 0 0118 0M12 7v5l3 2',
  circle:'M21 12a9 9 0 11-18 0 9 9 0 0118 0M8 12l3 3 5-6',alert:'M21 12a9 9 0 11-18 0 9 9 0 0118 0M12 7v5m0 4v.1',
  wallet:'M21 9H5a2.5 2.5 0 010-5h13v5M3 6v12q0 2 2 2h16V9M21 13h-5v3h5',lock:'M5 10h14v11H5zM8 10V7a4 4 0 018 0v3',
  edit:'M5 15 17 3l4 4L9 19l-6 2zM14 6l4 4',filter:'M3 7h8m4 0h6M3 17h3m4 0h11M11 4v6M10 14v6'
}
const icon=(n,size=17)=>'<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(n==='more'?3.5:1.7)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[n]+'"/></svg>'
const brand='<div class="brand"><img src="mark.svg" alt=""><div>Skybeam Studio<small>by InOrigin</small></div></div>'
let db,tab='Overview',query='',filter='',timer,observer
const btn=(text,action,cls='',id='')=>'<button type="button" class="'+cls+'" data-action="'+action+'" data-id="'+id+'">'+text+'</button>'
const tool=(ico,action,label,id='')=>'<button class="tool" type="button" title="'+label+'" aria-label="'+label+'" data-action="'+action+'" data-id="'+id+'">'+icon(ico,18)+'</button>'
const tag=s=>'<span class="tag '+s.split(' ')[0]+'">'+esc(s)+'</span>'
const sum=(a,k='amount')=>a.reduce((s,v)=>s+v[k],0)
const status=i=>i.status==='Open'?(i.due<db.today?'Overdue':'Pending'):i.status
const paid=a=>sum(a.filter(i=>i.status==='Paid'))
const bills=p=>db.invoices.filter(i=>i.project===p.id&&i.status!=='Void')
const available=p=>p.total-sum(bills(p))
const findP=id=>db.projects.find(p=>p.id===id),findC=id=>db.clients.find(c=>c.id===id),findI=id=>db.invoices.find(i=>i.id===id)
const user=c=>'<div class="client"><span class="avatar tone'+(Array.from(c.name).reduce((a,v)=>a+v.charCodeAt(0),0)%6)+'">'+esc(c.name.split(/[^\p{L}0-9]+/u).filter(Boolean).slice(0,2).map(n=>n[0]).join('').toUpperCase()||c.name[0])+'</span><b>'+esc(c.name)+'</b></div>'
function notice(s){(modal.open?modal:document.body).append(toast);toast.textContent=s;toast.classList.add('show');clearTimeout(timer);timer=setTimeout(()=>toast.classList.remove('show'),3600)}
async function api(path,body){
  const r=await fetch(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
  const data=await r.json()
  if(r.status===401&&path!=='api/login'){login();if(path==='api/state')return null;throw Error('Sign in again')}
  if(!r.ok)throw Error(data.error||'Request failed')
  return data
}
function login(){
  db=null;modal.close()
  app.innerHTML='<main class="public">'+brand+'<form class="box" data-form="login"><h2>Studio sign in</h2><label>Admin password<input type="password" required name="password" autocomplete="current-password"></label><button class="primary">Sign in '+icon('arrow')+'</button></form></main>'
}
const tabs=['Overview','Clients','Projects','Invoices']
async function refresh(){
  db=await api('api/state')
  if(db?.step){configure(db.step,true);window.scrollTo(0,0)}
  else if(db)render()
}
function render(){
  const add=tab==='Clients'?'client':tab==='Projects'?'project':'invoice'
  app.innerHTML='<header><div class="container">'+brand+'<nav>'+tabs.map(t=>btn(icon(t)+t,'tab',tab===t?'selected':'',t)).join('')+'</nav><div class="row">'+tool('mail','mail','Email outbox')+btn('<i></i>'+'Settings'+icon('down',14),'settings','mode')+'</div></div></header>'+
    '<main class="container"><div class="heading"><h1>'+tab+'<em>.</em></h1><div class="row">'+(tab==='Overview'?btn(icon('plus')+'New project','project','secondary'):'')+btn(icon('plus',19)+'New '+add,add,'primary')+'</div></div>'+
    (tab==='Overview'?hero():'')+'<section class="list">'+controls()+'<div id="table"></div></section></main>'
  table()
  draw()
}
function hero(){
  const total=sum(db.projects,'total'),received=paid(db.invoices),overdue=db.invoices.filter(i=>status(i)==='Overdue')
  const stat=(ico,name,val)=>'<div><div class="label">'+icon(ico,16)+name+'</div><strong>'+money(val)+'</strong></div>'
  return '<section class="hero"><div class="intro"><canvas aria-hidden="true"></canvas><div><div class="label"><i></i>Total collected</div><div class="big">'+money(received)+'</div><div class="sub">'+db.invoices.filter(i=>i.status==='Paid').length+' payments <span>·</span> '+db.clients.length+' clients</div></div></div><div class="stats">'+stat('wallet','Project value',total)+stat('clock','Outstanding',total-received)+stat('alert','Overdue',sum(overdue))+'</div></section>'
}
function draw(){
  observer?.disconnect()
  const cv=$('canvas')
  if(!cv)return
  observer=new ResizeObserver(()=>{
    const w=cv.clientWidth,h=cv.clientHeight,scale=Math.min(devicePixelRatio,2)
    cv.width=w*scale;cv.height=h*scale
    const g=cv.getContext('2d');g.scale(scale,scale)
    // Draw a luminous surface as projected rows of LEDs.
    g.globalCompositeOperation='lighter'
    for(let j=0;j<42;j++){
      const v=j/41
      for(let x=0;x<w;x+=6){
        const u=x/w, phase=6.9*u+v*1.88
        const y=h*(.55+.27*Math.sin(phase)+.16*Math.cos(u*10-v*2.9)+.44*(v-.5))
        const a=Math.pow(u,.72)*(.26+.67*Math.pow(Math.cos(v*4.3+2*u),2))
        g.fillStyle='rgba(255,'+Math.floor(60+70*v)+',22,'+a+')'
        g.beginPath();g.arc(x,y,.65+1.08*a,0,7);g.fill()
      }
    }
    g.filter='blur(9px)';g.globalAlpha=.8;g.drawImage(cv,0,0,w,h)
  });observer.observe(cv)
}
const isBills=()=>tab==='Overview'||tab==='Invoices'
function controls(){
  const opts=isBills()?['Pending','Overdue','Paid','Void']:['In progress','Planned','Completed','On hold']
  return '<div class="controls">'+(tab==='Overview'?'<h2>Recent invoices</h2>':'<h2>'+db[tab.toLowerCase()].length+' '+tab.toLowerCase()+'</h2>')+'<div class="row"><label class="search">'+icon('search')+'<input id="query" type="search" placeholder="Search '+(isBills()?'invoices':tab.toLowerCase())+'…" value="'+esc(query)+'"></label>'+(tab==='Clients'?'':'<label class="filter">'+icon('filter',16)+'<select id="filter" aria-label="Filter status"><option value="">All statuses</option>'+opts.map(x=>'<option '+(x===filter?'selected':'')+'>'+x+'</option>').join('')+'</select>'+icon('down',14)+'</label>')+'</div></div>'
}
function table(){
  let rows=[],head=[],action
  const matches=(...s)=>s.join(' ').toLowerCase().includes(query.toLowerCase())
  if(isBills()){
    head=['Invoice','Client','Project','Due date','Amount','Status','']
    action='detail'
    rows=db.invoices.filter(i=>matches(i.id,i.client.name,i.name,i.label)&&(!filter||status(i)===filter)).map(i=>[i.id,'<span class="num">'+i.id+'</span>',user(i.client),esc(i.name),date(i.due),'<b>'+money(i.amount)+'</b>',tag(status(i)),(i.status==='Open'?tool('link','copy','Copy payment link',i.id):'')+tool('more','detail','Invoice details',i.id)])
  }else if(tab==='Clients'){
    head=['Client','Email','Projects','Total fee','Collected','Outstanding','']
    action='customer'
    for(const c of db.clients.filter(c=>matches(c.name,c.email,c.phone))){
      const projects=db.projects.filter(p=>p.client===c.id),total=sum(projects,'total'),got=paid(db.invoices.filter(i=>i.client.id===c.id))
      rows.push([c.id,user(c),esc(c.email),projects.length,money(total),money(got),money(total-got),icon('arrow')])
    }
  }else{
    head=['Project','Client','Agreed fee','Collected','Remaining','Status','']
    action='job'
    for(const p of db.projects){
      const c=findC(p.client),got=paid(bills(p))
      if(matches(p.title,c.name,p.scope)&&(!filter||p.stage===filter))rows.push([p.id,'<b>'+esc(p.title)+'</b>',user(c),money(p.total),money(got),money(p.total-got),tag(p.stage),icon('arrow')])
    }
  }
  const more=tab==='Overview'&&rows.length>5
  $('#table').innerHTML=rows.length?'<table class="'+(isBills()?'bills':'')+'"><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.slice(0,more?5:undefined).map(([id,...cells])=>'<tr tabindex="0" data-action="'+action+'" data-id="'+id+'">'+cells.map((v,n)=>'<td data-label="'+head[n]+'">'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table>'+(more?btn('View all invoices '+icon('arrow'),'tab','view','Invoices'):''):'<div class="empty">'+(query||filter?'No matching records.':'No records yet. Use the button above to get started.')+'</div>'
}
function show(title,body){
  document.body.append(toast);modal.innerHTML='<div class="panel"><div class="between"><h2>'+esc(title)+'</h2>'+tool('close','close','Close')+'</div>'+body+'</div>'
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
function entry(label,name,value='',type='text',max=100,optional=false){
  return '<label>'+label+'<input name="'+name+'" type="'+type+'" maxlength="'+max+'" value="'+esc(value)+'" '+(optional?'':'required')+(type==='number'?' min="1" step="0.01" max="100000000"':'')+'></label>'
}
const select=(label,name,items,selected)=>'<label>'+label+'<select required name="'+name+'">'+items.map(([id,n])=>'<option value="'+esc(id)+'" '+(id===selected?'selected':'')+'>'+esc(n)+'</option>').join('')+'</select></label>'
function form(action,content,label,id=''){
  return '<form data-form="'+action+'" data-id="'+id+'">'+content+'<button class="primary">'+label+icon('arrow')+'</button></form>'
}
function fields(c={}){
  return entry('Client or company','name',c.name,'text',80)+entry('Billing email','email',c.email,'email',160)+entry('Phone (optional)','phone',c.phone,'tel',32,true)+entry('Billing address / GSTIN (optional)','address',c.address,'text',180,true)
}
function projectForm(p={},owner){
  const selected=owner||db.clients[0]?.id||'new'
  const clients=p.id?user(findC(p.client)):select('Client','client',[['new','+ Add a new client'],...db.clients.map(c=>[c.id,c.name+' · '+c.email])],selected)+'<fieldset id="newClient" '+(selected==='new'?'':'disabled hidden')+'>'+fields()+'</fieldset>'
  const options=['Planned','In progress','On hold','Completed']
  show(p.id?'Edit project':'New project',form('project',clients+entry('Project name','title',p.title)+'<label>Scope of work<textarea name="scope" required rows="3" maxlength="800" placeholder="Deliverables and work agreed with the client">'+esc(p.scope)+'</textarea></label><div class="cols">'+entry('Agreed fee (₹)','total',p.total?p.total/100:'','number')+select('Stage','stage',options.map(x=>[x,x]),p.stage||'In progress')+'</div>'+extras(p),p.id?'Save project':'Create project',p.id))
}
function invoiceForm(id){
  const all=db.projects.filter(p=>available(p)>=100)
  if(!all.length)return show('New invoice','<p>Create a project with an unbilled balance first.</p>'+btn('New project','project','primary'))
  const due=new Date(Date.parse(db.today)+7*86400000).toISOString().slice(0,10)
  show('New invoice',form('invoice',select('Project','project',all.map(p=>[p.id,findC(p.client).name+' · '+p.title]),id)+'<div class="strip" id="calc"></div>'+select('Payment request','portion',[['half','50% of project fee'],['rest','Full remaining amount'],['custom','Custom amount']])+entry('Amount (₹)','amount','','number')+entry('Invoice description','label')+entry('Due date','due',due,'date')+'<small>Creating a payment link won’t send an email.</small>','Create payment link'))
  recalc(true)
}
function recalc(reset){
  const f=modal.querySelector('form').elements,p=findP(f.project.value),left=available(p),half=Math.round(p.total/2)
  $('#calc').innerHTML='Project fee &nbsp; '+money(p.total)+'<br>Available to invoice &nbsp; '+money(left)
  f.portion.options[0].disabled=half>left||half<100
  if(reset)f.portion.value=left===p.total&&half>=100&&left-half>=100?'half':'rest'
  const k=f.portion.value
  f.amount.max=left/100; f.amount.readOnly=k!=='custom'
  f.amount.value=k==='custom'?'':(k==='half'?half:left)/100
  f.label.value=k==='half'?'50% deposit':k==='rest'?(left===p.total?'Full project fee':'Final balance'):'Milestone payment'
}

const pair=(key,val)=>'<div class="between pair"><span>'+key+'</span><b>'+val+'</b></div>'
const pdf=i=>'<a class="secondary" href="'+link(i)+'/pdf" target="_blank" rel="noopener">'+icon('download')+(i.paid?'Receipt':'Invoice')+' PDF</a>'+(i.paid?'<a class="secondary" href="'+link(i)+'/invoice" target="_blank" rel="noopener">'+icon('download')+'Invoice PDF</a>':'')
function job(id){
  const p=findP(id),invs=bills(p)
  show(p.title,user(findC(p.client))+'<p>'+esc(p.scope)+'</p>'+tag(p.stage)+pair('Agreed fee',money(p.total))+pair('Paid',money(paid(invs)))+pair('Outstanding',money(p.total-paid(invs)))+pair('Unbilled',money(available(p)))+
    invs.map(i=>btn(i.id+' · '+money(i.amount)+tag(status(i)),'detail','item',i.id)).join('')+'<div class="row actions">'+'<a class="secondary" href="api/quote/'+p.id+'">'+icon('download')+'Quotation PDF</a>'+btn('Edit project','editProject','secondary',id)+(available(p)>=100?btn('New invoice','invoice','primary',id):'')+'</div>')
}
function customer(id){
  const c=findC(id),projects=db.projects.filter(p=>p.client===id)
  show(c.name,'<p>'+[c.email,c.phone,c.address].filter(Boolean).map(esc).join('<br>')+'</p>'+pair('Total work',money(sum(projects,'total')))+pair('Collected',money(paid(projects.flatMap(bills))))+projects.map(p=>btn(esc(p.title)+' · '+money(p.total)+icon('arrow'),'job','item',p.id)).join('')+'<div class="row actions">'+btn('Edit client','client','secondary',id)+btn('New project','project','primary',id)+'</div>')
}
function detail(id){
  const i=findI(id),open=i.status==='Open'
  const m=db.mail.find(x=>x.invoice===id)
  const actions=i.status==='Void'?'':'<div class="row actions">'+btn(icon('link')+'Copy link','copy','primary',id)+'<a class="secondary" target="_blank" rel="noopener" href="'+link(i)+'">Client page '+icon('external')+'</a></div><div class="row actions">'+pdf(i)+btn(icon('mail')+(db.emailEnabled?'Send '+(open?'invoice':'receipt'):'Set up SMTP'),db.emailEnabled?'email':'config','secondary',db.emailEnabled?id:'smtp')+'</div>'+
    (m?btn('Email · '+m.status+icon('arrow'),'message','item',m.id):'')+
    (open&&i.order?btn('Check Razorpay payment','reconcile','item',id):'')+
    (open&&!i.order?'<div class="between actions">'+btn('Record bank transfer','manual','text',id)+btn('Void invoice','void','text danger',id)+'</div>':'')
  show('Invoice '+id,user(i.client)+'<p>'+esc(i.client.email)+'</p>'+tag(status(i))+pair('Project',esc(i.name))+pair('Description',esc(i.label))+pair('Invoice amount',money(i.amount))+pair('Due date',date(i.due))+(i.paid?pair('Paid via',i.method)+pair('Reference',esc(i.ref))+pair('Received',date(i.paid)):'')+actions+btn('View project '+icon('arrow'),'job','item',i.project))
}
function message(id){
  const m=db.mail.find(x=>x.id===id)
  show(m.type+' email',pair('To',esc(m.to))+pair('Status',m.status)+'<h3>'+esc(m.subject)+'</h3><p>'+esc(m.text).replaceAll('\n','<br>')+'</p>'+(db.emailEnabled&&['Unsent','Failed'].includes(m.status)?btn('Send email','retry','secondary',m.id):'')+btn('View invoice','detail','item',m.invoice))
}
const businessFields=(s={})=>entry('Business name','business',s.business||'Skybeam Studio','text',65)+entry('Billing email','email',s.email,'email',170)+entry('Address and tax details','address',s.address,'text',150)+'<label>Document terms (one per line)<textarea name="terms" maxlength="700" rows="3">'+esc(s.terms??'Scope is limited to the deliverables listed. Additional features are quoted separately.')+'</textarea></label>'
function welcome(){
  app.innerHTML='<main class="public setup">'+brand+'<section class="box"><div class="step">01 / 03 &nbsp; · &nbsp; STUDIO</div><h2>Set up your workspace<em>.</em></h2><p>Create the admin account and choose the details that appear on your PDFs.</p>'+
    form('setup',entry('One-time setup code','code','','password',200)+'<small>Find the code in the server’s data/setup-code.txt file or use your configured SETUP_CODE.</small>'+entry('Admin password · 14 or more characters','password','','password',200)+entry('Confirm password','confirm','','password',200)+businessFields()+'<small>CRM address &nbsp; '+esc(root.href)+'</small>','Continue')+'</section></main>'
  app.querySelectorAll('input[type=password]').forEach(el=>el.autocomplete=el.name==='code'?'one-time-code':'new-password')
}
function configure(section,first=false){
  const s=db.smtp||{}
  const razor=section==='razorpay'
  const heading=razor?'Connect Razorpay':section==='smtp'?'Connect SMTP':'Billing profile'
  let fields=businessFields(db.profile)
  if(razor)fields='<p>Use live API credentials from your Razorpay dashboard. Enable automatic capture and subscribe to payment.captured and order.paid.</p><label>Webhook URL<input readonly value="'+esc(db.url)+'/api/webhook"></label>'+entry('Live key ID','id',db.keyId)+entry('Key secret','secret','','password',180)+entry('Webhook secret','webhook','','password',180)
  if(section==='smtp')fields='<p>Send invoices and automatic receipts from your email provider. Use an app password if your provider requires one.</p>'+entry('SMTP host','host',s.host)+
    '<div class="cols">'+entry('Port','port',s.port||587)+select('Encryption','security',[['starttls','STARTTLS'],['tls','TLS']],s.secure?'tls':'starttls')+'</div>'+
    entry('SMTP username','user',s.user,'text',180)+entry('SMTP password','pass','','password',512)+entry('Sender address','from',s.from||db.profile.email,'email',180)
  const body=form('settings','<input type="hidden" name="section" value="'+section+'">'+fields,section==='profile'?'Save details':'Verify and save')
  if(first)app.innerHTML='<main class="public setup">'+brand+'<section class="box"><div class="step">'+(razor?'02 / 03 &nbsp; · &nbsp; PAYMENTS':'03 / 03 &nbsp; · &nbsp; EMAIL')+'</div><h2>'+heading+'<em>.</em></h2>'+body+btn('Skip for now','skip','skip',section)+'<small>You can connect this later in Settings.</small></section></main>'
  else show(heading,body)
}
function settings(){
  show('Settings',pair('Studio',esc(db.profile.business))+btn('Billing profile & PDF terms '+icon('edit'),'config','item','profile')+
  btn('Razorpay '+tag(db.paymentEnabled?'Connected':'Set up'),'config','item','razorpay')+
  btn('SMTP email '+tag(db.emailEnabled?'Connected':'Set up'),'config','item','smtp')+
  '<p>Invoices and bank transfer records work without integrations. For online payments connect Razorpay. For email delivery connect SMTP.</p>'+btn('Sign out','logout','secondary'))
}
function itemRow(x={}){
  return '<div class="lineItem"><div class="between"><input aria-label="Deliverable" placeholder="Deliverable" required maxlength="80" value="'+esc(x.name)+'"><input aria-label="Amount" type="number" min="1" step=".01" required placeholder="Fee (₹)" value="'+(x.amount?x.amount/100:'')+'">'+tool('close','removeItem','Remove deliverable')+'</div><input aria-label="Details" maxlength="140" placeholder="Details (optional)" value="'+esc(x.detail)+'"></div>'
}
function extras(p){
  return '<details class="extras" '+(p.items?.length?'open':'')+'><summary>Deliverables & payment schedule</summary><p>Optional. Fees must add up to the agreed project value.</p><div id="items">'+(p.items||[]).map(itemRow).join('')+'</div>'+btn('+ Add deliverable','addItem','secondary')+entry('Timeline (optional)','timeline',p.timeline,'text',32,true)+'<label>Schedule · up to four stages<textarea maxlength="220" rows="3" name="schedule" placeholder="50% Advance to begin work&#10;30% On approval&#10;20% On final delivery">'+esc(p.schedule)+'</textarea></label></details>'
}
const state=async()=>{await refresh();modal.close()}
async function action(a,id){
  switch(a){
    case 'tab':tab=id;query=filter='';render();window.scrollTo(0,0);break
    case 'close':modal.close();break
    case 'client':show(id?'Edit client':'New client',form('client',fields(findC(id))+(id?'<small>Existing invoices retain the original billing details.</small>':''),'Save client',id));break
    case 'customer':customer(id);break
    case 'project':projectForm({},id);break
    case 'editProject':projectForm(findP(id));break
    case 'job':job(id);break
    case 'invoice':invoiceForm(id);break
    case 'detail':detail(id);break
    case 'copy':{
      const url=link(findI(id))
      try{await navigator.clipboard.writeText(url);notice('Link copied')}
      catch{show('Payment link','<input readonly value="'+url+'">');modal.querySelector('input').select()}
      break
    }
    case 'email':{
      const i=findI(id)
      if(db.emailEnabled&&!confirm('Send this invoice or receipt to '+i.client.email+'?'))return
      const m=await api('api/email',{key:i.key});await refresh();message(m.id);break
    }
    case 'retry':{
      const m=db.mail.find(m=>m.id===id)
      await api('api/retry',{id,key:findI(m.invoice).key});await refresh();message(id);break
    }
    case 'message':message(id);break
    case 'mail':show('Email outbox',db.mail.map(m=>btn(esc(m.invoice+' · '+m.type+' · '+m.to)+'<span>'+m.status+'</span>','message','item',m.id)).join('')||'<p>Invoice emails and automatic payment receipts will appear here.</p>');break
    case 'reconcile':await api('api/reconcile',{key:findI(id).key});await refresh();detail(id);break
    case 'manual':show('Record bank transfer',form('manual','<p>Confirm you received '+money(findI(id).amount)+' in full outside Razorpay. This closes the invoice and creates a receipt.</p>'+entry('Transfer reference','ref','','text',80),'Confirm payment',id));break
    case 'void':if(confirm('Void this invoice and deactivate its link?')){await api('api/void',{key:findI(id).key});await state()}break
    case 'settings':settings();break
    case 'config':configure(id);break
    case 'skip':await api('api/settings',{section:'skip',step:id});await refresh();window.scrollTo(0,0);break
    case 'addItem':if($('#items').children.length<12)$('#items').insertAdjacentHTML('beforeend',itemRow());else notice('Maximum 12 deliverables');break

    case 'logout':await api('api/logout',{});location.reload();break
    case 'checkout':await checkout();break
  }
}
document.addEventListener('click',async e=>{
  if(e.target===modal){modal.close();return}
  const b=e.target.closest('[data-action]')
  if(!b||b.disabled)return
  if(b.dataset.action==='removeItem'){b.closest('.lineItem').remove();return}
  b.disabled=true
  try{await action(b.dataset.action,b.dataset.id)}catch(err){notice(err.message)}finally{b.disabled=false}
})
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('tr'))e.target.click()})
document.addEventListener('input',e=>{if(e.target.id==='query'){query=e.target.value;table()}})
document.addEventListener('change',e=>{
  const el=e.target
  if(el.id==='filter'){filter=el.value;table()}
  if(el.name==='client')$('#newClient').hidden=$('#newClient').disabled=el.value!=='new'
  if(el.name==='project'||el.name==='portion')recalc(el.name==='project')
})
document.addEventListener('submit',async e=>{
  e.preventDefault()
  const f=e.target,{form:k,id}=f.dataset,b=Object.fromEntries(new FormData(f))
  if(id)b.id=id
  if(k==='setup'){
    if(b.password!==b.confirm)return notice('Passwords do not match')
    b.url=root.href
    delete b.confirm
  }
  if(k==='manual')b.key=findI(id).key
  if(k==='invoice')b.amount=Math.round(Number(b.amount)*100)
  if(k==='project'){
    b.total=Math.round(Number(b.total)*100)
    b.items=Array.from(f.querySelectorAll('.lineItem'),row=>{
      const [name,value,detail]=row.querySelectorAll('input')
      return {name:name.value,amount:Math.round(Number(value.value)*100),detail:detail.value}
    })
    if(b.client==='new')b.newClient={name:b.name,email:b.email,phone:b.phone,address:b.address}
  }
  const button=f.querySelector('button')
  button.disabled=true
  try{
    const r=await api('api/'+k,b)
    await refresh()
    if(k==='settings'&&modal.open)modal.close()
    if(k==='project')job(r.id)
    if(k==='client')customer(r.id)
    if(k==='invoice')detail(r.id)
    if(k==='manual')detail(id)
    if(!['login','setup'].includes(k)&&!db?.step)notice(k==='invoice'?'Payment link created':'Saved')
  }catch(err){notice(err.message)}finally{button.disabled=false}
})
let info
async function payment(){
  info=await api(payPath+'/info')
  const {invoice:i,paymentEnabled,seller}=info,done=i.status==='Paid'
  document.title=i.id+' · Skybeam Studio'
  app.innerHTML='<main class="public">'+brand+'<div class="box"><div class="between"><span>'+i.id+'</span>'+tag(done?'Paid':'Pending')+'</div><div class="intro"><canvas></canvas><div><div class="label">'+(done?'Payment received':'Amount due')+'</div><div class="big">'+money(i.amount)+'</div></div></div><h2>'+esc(i.name)+'</h2><p>'+esc(i.scope)+'</p>'+pair('Bill to',esc(i.client.name))+pair('Project value',money(info.fee))+pair(done?'Remaining balance':'Balance after payment',money(done?info.remaining:info.remaining-i.amount))+pair('Invoice',esc(i.label))+pair(done?'Paid on':'Due on',date(i.paid||i.due))+
    (done?'<p>Thank you. Your receipt is available below.</p>':paymentEnabled?btn(icon('lock')+'Pay '+money(i.amount)+' with Razorpay','checkout','primary'):'<p>Online payment is unavailable. Contact the studio to arrange a bank transfer.</p>')+pdf(i)+(seller?'<p>'+esc(seller)+'</p>':'')+'</div></main>'
  draw()
}
async function checkout(){
  if(!window.Razorpay)await new Promise((resolve,reject)=>{
    const s=document.createElement('script')
    s.src='https://checkout.razorpay.com/v1/checkout.js'
    s.onload=resolve;s.onerror=()=>reject(Error('Unable to load Razorpay. Please retry.'))
    document.head.append(s)
  })
  const options=await api(payPath+'/order',{})
  new window.Razorpay({...options,name:'Skybeam Studio',description:info.invoice.id,theme:{color:'#ff5421'},handler:async data=>{
    try{await api(payPath+'/verify',data);await payment()}
    catch{notice('Payment pending verification. Refresh to check before paying again.')}
  }}).open()
}
function start(){
  return payPath?payment():api('api/bootstrap').then(b=>b.setup?welcome():refresh())
}
start().catch(err=>{app.textContent=err.message})
window.addEventListener('focus',()=>{if(db?.step)return;if(modal.open&&modal.querySelector('[data-action=job]')&&modal.querySelector('h2').textContent.startsWith('Invoice SB-')){const id=modal.querySelector('h2').textContent.slice(8);refresh().then(()=>detail(id)).catch(()=>{})}else if(!modal.open&&!$('#query:focus')&&db)refresh().catch(()=>{})})
setInterval(()=>{if(db?.step||document.hidden||modal.open||$('#query:focus'))return;if(db)refresh().catch(()=>{});else if(info?.invoice.status==='Open')payment().catch(()=>{})},60000)

