const assert=require('node:assert/strict');
const els={},get=id=>els[id]??={value:'',validity:{valid:true},dispatchEvent(){},closest(){return null},reportValidity(){return true},append(t){this.textContent+=t}};
global.document={getElementById:get};
global.window={PlanikaPublication:{today:()=>'2027-01-02'}};
get('pf').elements={namedItem:get};
require('../../site/import-plan.js');
get('sourceUrl').value='https://helldorado.net/evento/example/?utm_source=test';
global.fetch=async (url,options)=>{
 if(url.startsWith('c/'))return new Response('');
 assert.equal(JSON.parse(options.body).url,'https://helldorado.net/evento/example/');
 return Response.json({title:'Grupo A + Grupo B',venue:'Helldorado',city:'Vitoria-Gasteiz',time:'13:30',doors:'13:00',partial:'2 enero',price:'14€',category:'musica'});
};
get('readLink').onclick().then(()=>{
 for(const [k,v] of Object.entries({title:'Grupo A + Grupo B',venue:'Helldorado',time:'13:30',start:'2027-01-02',province_code:'01',price:'Anticipada 14€ + gastos'}))assert.equal(get(k).value,v);
 assert.match(get('importStatus').textContent,/13:00/);
});