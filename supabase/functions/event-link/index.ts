const headers={'Access-Control-Allow-Origin':'https://planikaapp.com','Access-Control-Allow-Headers':'apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS'};
const rules:Record<string,RegExp>={
 'helldorado.net':/^\/evento\/[\w-]+\/?$/,
 'www.helldorado.net':/^\/evento\/[\w-]+\/?$/,
 'www.eventbrite.es':/^\/e\/[\w%-]+\/?$/,
 'www.eventbrite.com':/^\/e\/[\w%-]+\/?$/,
 'www.ticketmaster.es':/^\/event\/[\w%/-]+$/,
 'entradium.com':/^\/(?:es\/)?events\/[\w%-]+\/?$/,
 'www.entradium.com':/^\/(?:es\/)?events\/[\w%-]+\/?$/,
 'www.songkick.com':/^\/concerts\/[\w%-]+\/?$/,
 'www.dice.fm':/^\/event\/[\w%-]+\/?$/,
 'dice.fm':/^\/event\/[\w%-]+\/?$/,
 'www.bandsintown.com':/^\/e\/[\w%-]+\/?$/
};
const plain=(x:unknown)=>typeof x==='string'?x.replace(/<[^>]*>/g,' ').replace(/&amp;/gi,'&').replace(/&#0*8364;|&euro;/gi,'€').replace(/&nbsp;/gi,' ').replace(/&#0?39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim().slice(0,600):'';
const memo=new Map<string,{until:number,data:unknown}>();
let minute=0,requests=0;
Deno.serve(async(req:Request)=>{
 const reply=(d:unknown,status=200)=>Response.json(d,{status,headers});
 if(req.method==='OPTIONS')return new Response(null,{headers});
 if(req.method!=='POST'||req.headers.get('apikey')!=='sb_publishable_1gASlwY1wubC872dD5SJMw_4txaahRF'||req.headers.get('origin')!==headers['Access-Control-Allow-Origin'])return reply({},403);
 try{
  const size=Number(req.headers.get('content-length'));
  if(!size||size>2048)return reply({},413);
  let u=new URL((await req.json()).url);
  const check=(v:URL)=>v.protocol==='https:'&&!v.port&&!v.username&&!v.password&&rules[v.hostname]?.test(v.pathname)&&!/%(?:2f|5c|25|3f|23)/i.test(v.pathname);
  if(!check(u))return reply({},400);
  u.search='';u.hash='';
  const key=u.href, cached=memo.get(key);
  if(cached && cached.until>Date.now())return reply(cached.data);
  const m=Math.floor(Date.now()/60000);
  if(m!==minute){minute=m;requests=0;}
  if(++requests>30)return reply({},429);
  const signal=AbortSignal.timeout(8500);
  let html='';
  for(let i=0;i<3;i++){
   const r=await fetch(u,{redirect:'manual',signal,headers:{Accept:'text/html','User-Agent':'Planika/1.0 (+https://planikaapp.com/)'}});
   if(r.status>=300&&r.status<400){
    await r.body?.cancel();
    const next=new URL(r.headers.get('location')||'',u);
    if(!check(next)||next.hostname.replace(/^www\./,'')!==u.hostname.replace(/^www\./,''))return reply({},422);
    next.search='';next.hash='';u=next;continue;
   }
   if(!r.ok||!r.headers.get('content-type')?.includes('text/html')||!r.body)return reply({},422);
   const reader=r.body.getReader(), decoder=new TextDecoder();
   let n=0;
   while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;
    if(n>2000000){await reader.cancel();return reply({},413);}
    html+=decoder.decode(value,{stream:true});
   }
   html+=decoder.decode();break;
  }
  const events:any[]=[];
  function visit(o:any,depth=0){
   if(!o||depth>8)return;
   if(Array.isArray(o))return o.forEach(x=>visit(x,depth+1));
   if([o['@type']].flat().some(t=>typeof t==='string'&&/Event$/.test(t)))events.push(o);
   else for(const k of ['@graph','mainEntity','itemListElement','item'])visit(o[k],depth+1);
  }
  for(const x of html.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)){
   try{visit(JSON.parse(x[1]));}catch{}
  }
  if(events.length>1)return reply({},409);
  const e=events[0]||{},place=[e.location].flat()[0],a=place?.address,offer=[e.offers].flat()[0];
  const d=plain(e.startDate);
  const out={title:plain(e.name),start:d.slice(0,10),time:d.slice(11,16),city:plain(a?.addressLocality),venue:plain(place?.name),address:plain(a?.streetAddress),description:plain(e.description),price:offer?.priceCurrency==='EUR'&&/^\d+([.,]\d+)?$/.test(String(offer.price))?String(offer.price)+' €':'',category:e['@type']==='MusicEvent'?'musica':'',doors:'',partial:'',tickets_url:''};
  if(u.hostname.endsWith('helldorado.net')){
   const body=plain(html.replace(/<(script|style|head)\b[^>]*>[\s\S]*?<\/\1>/gi,' ').split(/<body\b[^>]*>/i).pop()?.split(/<h1\b/i)[0]?.slice(-1400));
   const h=html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>([\s\S]{0,3000})/i);
   const lead=plain(h?.[1]),rest=plain(h?.[2]),support=rest.split(/\b(?:ATEAK|PUERTAS|SHOW|APERTURA)\b/i)[0];
   if(lead&&/SHOW/i.test(rest))out.title=lead+(support&&support.length<100?' + '+support.trim():'');
   out.venue='Helldorado';out.city='Vitoria-Gasteiz';out.category='musica';
   out.time=rest.match(/SHOW\s*:?\s*(\d\d[:.]\d\d)/i)?.[1]?.replace('.',':')||out.time;
   out.doors=rest.match(/(?:ATEAK|PUERTAS)\s*:?\s*(\d\d[:.]\d\d)/i)?.[1]?.replace('.',':')||'';
   out.partial=body.match(/\b\d{1,2}\s+(?:de\s+)?(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)\b/i)?.[0]||'';
   out.price=plain(html.slice(html.search(/Anticipada/i),html.search(/Anticipada/i)+250)).match(/Anticipada[^0-9]{0,20}(\d+(?:[,.]\d+)?\s*€)/i)?.[1]||out.price;
   out.tickets_url=html.match(/href=["'](https:\/\/www\.musikaze\.net\/[^"']+)["']/i)?.[1]?.replace(/&amp;|&#0*38;/g,'&')||'';
   if(out.title)out.description=out.title+' en Helldorado, Vitoria-Gasteiz.'+(out.doors?' Apertura de puertas a las '+out.doors+'.':'')+(out.time?' Concierto a las '+out.time+'.':'');
  }
  if(!out.title)return reply({},422);
  if(memo.size>=100)memo.clear();
  memo.set(key,{until:Date.now()+600000,data:out});
  return reply(out);
 }catch{return reply({},422);}
});