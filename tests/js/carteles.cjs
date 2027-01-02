const assert = require('node:assert/strict');
const els = {};
const get = id => els[id] ??= {value:'', validity:{valid:true},dispatchEvent(){},closest(){return null},append(){}};
global.document={getElementById:get,createElement:()=>({})};
global.window={PlanikaPublication:{today:()=>'2027-01-02'}};
get('pf').elements={namedItem:get};
global.fetch=async()=>new Response('<article class="card"><h3><a href="../e/test.html">Concierto Prueba Ejemplo</a></h3><div class="when">📅 sáb 2 ene 2027 · 20:00</div><div class="where">Helldorado</div></article>');
require('../../site/import-plan.js');
get('sourceText').value='PRUEBA\nEJEMPLO\nURTARRILAK\n02\nENERO\nSábado\n13:00\nWWW .HELLDORADO.NET';
get('readText').onclick().then(()=>{
 for(const [key,val] of Object.entries({title:'Concierto Prueba Ejemplo',city:'Vitoria-Gasteiz',province_code:'01',venue:'Helldorado',start:'2027-01-02',time:'13:00',category:'musica',url:'https://www.HELLDORADO.NET'})) assert.equal(get(key).value,val);
});