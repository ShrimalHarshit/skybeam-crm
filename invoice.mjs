import PDFDocument from 'pdfkit'
import {money} from './ledger.mjs'

const black='#171717',gray='#5f5b55',line='#d8d2c7',accent='#ff5925'
const date=s=>new Date(s+'T00:00:00Z').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'})
const clean=s=>String(s??'').replace(/\s+/g,' ').trim()

// Letter paper, with the source quotation's 47.2 pt inset and baseline grid.
export async function renderPDF(i,link,seller){
  const d=new PDFDocument({size:'LETTER',margin:0,info:{Title:i.id,Author:seller.business}})
  const chunks=[]
  const result=new Promise((resolve,reject)=>{
    d.on('data',part=>chunks.push(part))
    d.on('end',()=>resolve(Buffer.concat(chunks)))
    d.on('error',reject)
  })
  for(const name of ['body','bold','mono'])d.registerFont(name,'fonts/'+name+'.ttf')
  d.registerFont('currency','fonts/DejaVuSans.ttf')
  d.registerFont('currencyBold','fonts/DejaVuSans-Bold.ttf')
  const L=47.2,R=564.8,W=R-L
  const kind=i.quote?'Quotation':i.paid?'Receipt':'Invoice'
  const no=String(i.client.number||1).padStart(3,'0')
  function text(str,x,y,size=6.8,font='body',color=black,right=false,width=520){
    str=clean(str)
    if(!str)return 0
    if(str.includes('₹'))font=font==='bold'?'currencyBold':'currency'
    d.font(font).fontSize(size)
    let w=d.widthOfString(str)
    if(w>width){d.fontSize(size*width/w);w=width}
    d.fillColor(color).text(str,right?x-w:x,y,{lineBreak:false,baseline:'alphabetic'})
    return w
  }
  const label=(s,x,y,right=false,col=gray,w=250)=>text(s.toUpperCase(),x,y,6.5,'mono',col,right,w)
  function rule(y,x=L,to=R,c=line){
    d.moveTo(x,y).lineTo(to,y).lineWidth(.64).strokeColor(c).stroke()
  }
  function lines(str,width,size,font='body'){
    d.font(font).fontSize(size)
    const out=[]
    let row=''
    for(const word of clean(str).split(' ')){
      if(row&&d.widthOfString(row+' '+word)>width){out.push(row);row=''}
      for(const c of word){
        if(d.widthOfString(row+c)>width){out.push(row);row=''}
        row+=c
      }
      row+=' '
    }
    if(row.trim())out.push(row.trim())
    return out
  }
  function heading(){
    d.roundedRect(L,21,17,17,5).fill(accent)
    d.circle(L+8.5,29.5,3.1).lineWidth(1.5).stroke('white')
    text(seller.business,69.8,33,10.7,'bold',black,false,330)
    label(kind,R,27.4,true)
    text(i.id,R,37.2,7.3,'bold',black,true)
    text(date(i.paid||i.issued).toUpperCase(),R,47,6.5,'body',black,true)
    label('Client no. '+no,R,56.3,true,accent)
  }
  function nextPage(){
    d.addPage();heading()
  }
  heading()
  const titleWidth=text(kind,L,93,28.2,'bold')
  text('.',L+titleWidth,93,28.2,'bold',accent)
  const brief=lines(i.scope,310,7.3)
  brief.forEach((v,n)=>text(v,L,105.7+10.4*n,7.3,'body',gray))
  let y=127.5+Math.max(0,brief.length-2)*10.4
  const parties=[[seller.business,seller.address,seller.email],[i.client.name,i.client.address,i.client.phone,i.client.email]]
    .map(a=>a.filter(Boolean).flatMap((v,n)=>lines(v,237,6.8,n?'body':'bold').map(s=>[s,n?'body':'bold'])))
  const boxH=54.4+Math.max(0,parties[0].length-3,parties[1].length-3)*9.2
  parties.forEach((rows,n)=>{
    const x=L+n*261.8
    d.roundedRect(x,y,255.8,boxH,8).fill('#f3efe6')
    label(n?'Prepared for':'From',x+8,y+12.7)
    rows.forEach(([s,f],j)=>text(s,x+8,y+26.1+j*9.2,6.8,f))
  })
  y+=boxH+9
  rule(y)
  const info=[['Project',i.name],[i.quote?'Valid until':i.paid?'Paid on':'Due date',date(i.paid||i.due)],[i.timeline?'Timeline':i.quote?'Currency':'Payment',i.timeline||(i.quote?'INR':i.paid?i.method:i.label)]]
  const groups=info.map(([k,v])=>[k,lines(v,155,8.5,'bold')])
  groups.forEach(([k,a],n)=>{
    const x=L+174.5*n
    label(k,x,y+12)
    a.forEach((s,j)=>text(s,x,y+24.7+j*10,8.5,'bold'))
  })
  y+=34+(Math.max(...groups.map(g=>g[1].length))-1)*10
  rule(y)
  const rows=i.items?.length?i.items:[{name:i.name,detail:i.quote?'Project fee':i.label,amount:i.total}]
  function table(){
    label('Scope & investment',L,y+14.8)
    label('#',L,y+28)
    label('Deliverable',67.6,y+28)
    label('Amount (₹)',R,y+28,true)
    y+=36
    rule(y,L,R,black)
  }
  table()
  rows.forEach((row,n)=>{
    const details=lines(row.detail,380,6.2)
    const height=29+Math.max(0,details.length-1)*8
    if(y+height>716){nextPage();y=71;table()}
    text(String(n+1).padStart(2,'0'),L,y+12,6.7,'mono',gray)
    text(row.name,67.6,y+11.5,6.8,'body',black,false,380)
    text(money(row.amount).slice(1),R,y+11.5,6.8,'currency',black,true)
    details.forEach((s,j)=>text(s,67.6,y+21.2+8*j,6.2,'body',gray))
    y+=height
    rule(y)
  })
  const terms=[i.quote?'This quotation is valid for 14 days from the date of issue.':i.settled?'Paid in full on '+date(i.settled)+'.':i.paid?'Payment received via '+i.method+'. Reference '+i.ref+'.':'Payment for this invoice is due on '+date(i.due)+'.',...seller.terms.split('\n').filter(Boolean)]
  const notes=terms.map(v=>lines(v,498,6.5))
  const stages=i.schedule?i.schedule.split('\n').filter(Boolean).map(v=>{const [k,...rest]=v.split(' ');return [k,rest.join(' ')]}):
    [[money(i.total),'Project fee'],[money(i.amount),i.quote?'Quoted total':i.paid?'Amount received':'This invoice'],[date(i.paid||i.due),i.quote?'Valid until':i.paid?'Paid on':'Due date']]
  const colW=523.5/stages.length
  const stageLines=stages.map(([v,s])=>[v,lines(s,colW-9,7.1)])
  const extra=Math.max(0,...stageLines.map(a=>a[1].length-1))*9
  if(y+extra+193+notes.flat().length*10>755){nextPage();y=74}
  d.roundedRect(373,y+6,191.8,28,7).fill(black)
  label(i.quote?'Total':i.paid?'Amount paid':i.settled?'Invoice total':'Amount due',382,y+22.8,false,'#eeeeee')
  text(money(i.amount),551,y+22.8,10.2,'bold','white',true,92)
  if(!i.quote){
    text(i.label+'  ·  '+money(i.total)+' project fee',L,y+17,7.3,'bold',black,false,312)
    if(!i.paid&&link){
      text('Open payment page',L,y+29,7,'bold',accent)
      d.link(L,y+19,85,14,link)
    }else text('Paid in full for this invoice',L,y+29,7,'bold',accent)
  }
  label('Payment schedule',L,y+48)
  stageLines.forEach(([v,a],n)=>{
    const x=L+colW*n
    rule(y+56,x,x+colW-5.9,n?black:accent)
    text(v,x,y+68,6.8,'bold',black,false,colW-9)
    a.forEach((s,j)=>text(s,x,y+78.5+j*9,7.1,'body',gray))
  })
  y+=95+extra
  label('Terms',L,y)
  y+=13.5
  notes.forEach(a=>{
    d.circle(L+3,y-2,.95).fill(gray)
    a.forEach(s=>{text(s,L+10,y,6.5,'body',gray);y+=10})
  })
  y+=37
  rule(y,L,294.5,black);rule(y,317.5,R,black)
  label('Accepted by (client)',L,y+11)
  label('For '+seller.business,317.5,y+11,false,gray,245)
  rule(y+24)
  label(seller.business+' · Client file '+no,L,y+36,false,gray,300)
  label('Thank you for your trust',R,y+36,true)
  d.end()
  return result
}
