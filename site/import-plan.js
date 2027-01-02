(() => {
  const get = id => document.getElementById(id);
  const fields = get('pf').elements;
  const status = get('importStatus');
  const source = get('sourceText');
  const clean = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
  const pad = n => String(n).padStart(2,'0');
  function suggest(data) {
    let count = 0;
    for (const [key,value] of Object.entries(data)) {
      const field = fields.namedItem(key);
      if (!field || field.disabled || field.value || !value || typeof value !== 'string') continue;
      field.value = value.trim().slice(0,field.maxLength > 0 ? field.maxLength : undefined);
      if (!field.value || !field.validity.valid || field.value.length < field.minLength) {
        field.value = '';
        continue;
      }
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.dispatchEvent(new Event('change',{bubbles:true}));
      if (field.closest('details')) field.closest('details').open = true;
      count++;
    }
    status.textContent = count ? 'Campos completados: '+count+'. Revisa los datos y completa lo que falte.' :
      'No hemos encontrado datos nuevos. Puedes rellenar el formulario a mano.';
  }
  function parse(raw) {
    const lines = raw.split(/\n/).map(x=>x.trim()).filter(Boolean);
    const s = clean(raw);
    const label = name => lines.find(x=>clean(x).startsWith(name+':'))?.split(':').slice(1).join(':').trim();
    const months = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
    const date = s.match(/\b(\d{1,2})[./-](\d{1,2})[./-](20\d\d)\b/) ||
      s.match(/\b(\d{1,2}) (?:de )?([a-z]+) (?:de )?(20\d\d)\b/);
    const time = s.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
    const city = label('ciudad') || label('municipio') || lines.find(x=>/^(vitoria-gasteiz|bilbao|donostia|madrid|barcelona)$/i.test(x));
    const province = {'vitoria-gasteiz':'01',bilbao:'48',donostia:'20',madrid:'28',barcelona:'08'}[clean(city||'')];
    const title = label('titulo') || lines.find(x=>/[a-záéíóú]{3}/i.test(x) && !/:|@|www\.|\d{4}/i.test(x));
    suggest({title,city,province_code:province,venue:label('lugar')||label('sala'),
      start:date && date[3]+'-'+pad(+date[2]||months.indexOf(date[2])+1)+'-'+pad(date[1]),
      time:time && pad(time[1])+':'+time[2], price:s.match(/\bgratis\b|\b\d+(?:[,.]\d{1,2})?\s*€/)?.[0],
      category:/\b(concierto|musica|dj)\b/.test(s)?'musica':/\b(teatro|danza)\b/.test(s)?'escena':'',
      url:raw.match(/https:\/\/[^\s<>"]+/i)?.[0],description:label('descripcion') || (raw.length>=20?raw:'')});
  }
  get('readText').onclick = () => parse(source.value);
  get('readLink').onclick = async function () {
    const link = get('sourceUrl');
    if (!link.reportValidity()) return;
    const url = new URL(link.value);
    if (url.protocol !== 'https:' || url.username || url.password) {
      status.textContent='Usa un enlace público que empiece por https://';
      return;
    }
    this.disabled = true;
    status.textContent='Buscando datos del evento…';
    try {
      const response = await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8000)});
      if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) throw Error();
      const html = await response.text();
      const events = [];
      function visit(o) {
        if (Array.isArray(o)) return o.forEach(visit);
        if (!o || typeof o !== 'object') return;
        if ([o['@type']].flat().some(t=>typeof t==='string' && /Event$/.test(t))) events.push(o);
        else visit(o['@graph']);
      }
      for (const m of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
        try { visit(JSON.parse(m[1])); } catch {}
      }
      if (events.length !== 1) throw Error();
      const e = events[0], place = e.location, address = place?.address;
      const d = typeof e.startDate==='string' ? e.startDate : '';
      suggest({url:url.href,title:e.name,description:e.description,city:address?.addressLocality,
        venue:place?.name,address:address?.streetAddress,start:d.slice(0,10),time:d.slice(11,16)});
    } catch {
      suggest({url:url.href});
      status.textContent='No hemos podido leer un único evento en esa web. Pega el texto o usa el cartel. Revisa el enlace en el formulario.';
    } finally { this.disabled=false; }
  };
  get('poster').onchange = async function () {
    const file = this.files[0];
    if (!file) return;
    this.value='';
    if (file.size>8000000 || !/^image\/(jpeg|png|webp)$/.test(file.type)) {
      status.textContent='Selecciona una imagen JPG, PNG o WebP de hasta 8 MB.';
      return;
    }
    this.disabled=true;
    status.textContent='Leyendo el cartel en tu dispositivo… Puede tardar unos segundos.';
    let worker, timer;
    try {
      const run = async () => {
        if (!window.Tesseract) await new Promise((resolve,reject)=>{
          const script=document.createElement('script');
          script.src='https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
          script.onload=resolve;
          script.onerror=reject;
          document.head.append(script);
        });
        worker=await window.Tesseract.createWorker('spa');
        return (await worker.recognize(file)).data.text.trim();
      };
      const raw=await Promise.race([run(),new Promise((_,reject)=>{timer=setTimeout(reject,60000);})]);
      if (!raw) throw Error();
      source.value=raw;
      source.closest('details').open=true;
      parse(raw);
    } catch {
      status.textContent='No se ha podido leer el cartel. Pega el texto o rellena los campos a mano.';
    } finally {
      clearTimeout(timer);
      worker?.terminate();
      this.disabled=false;
    }
  };
})();