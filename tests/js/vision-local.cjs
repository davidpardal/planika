const assert=require('node:assert/strict');
const els={}, get=id=>els[id]??={value:'',validity:{valid:true},dispatchEvent(){},closest(){return null},reportValidity(){return true}};
global.document={getElementById:get};
get('pf').elements={namedItem:get};
global.window={LanguageModel:{availability:async()=>'available',create:async()=>({prompt:async()=>JSON.stringify({title:'Artista Uno + Artista Dos',venue:'Sala Central',city:'Bilbao',start:'2027-01-02',time:'13:30',doors:'13:00'}),destroy(){}})}};
require('../../site/import-plan.js');
get('localVision').checked=true;
get('poster').files=[{size:1024,type:'image/jpeg'}];
get('poster').onchange().then(()=>{
 assert.equal(get('time').value,'13:30');
 assert.match(get('importStatus').textContent,/13:00/);
 assert.equal(get('start').value,'2027-01-02');
 assert.equal(get('venue').value,'Sala Central');
 assert.equal(get('title').value,'Artista Uno + Artista Dos');
});