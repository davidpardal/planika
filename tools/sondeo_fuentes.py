"""Sondeo de fuentes: comprueba qué agendas exponen API/feeds. Escribe resultados en sondeo.json."""
import json, re, concurrent.futures as cf, requests
UA = {"User-Agent": "Mozilla/5.0 (compatible; PlanikaBot/1.0; +https://planikaapp.com)"}
REGIONAL = [
 "https://agendacultural.castillalamancha.es/", "https://agendacultural.castillalamancha.es/rss.xml",
 "https://agendacultural.castillalamancha.es/jsonapi", "https://agendacultural.castillalamancha.es/sitemap.xml",
 "https://agendacultural.castillalamancha.es/toledo", "https://agendacultural.castillalamancha.es/recital-de-piano-martin-garcia",
 "https://agendacultural.castillalamancha.es/recital-de-piano-martin-garcia?_format=json",
 "https://www.agendacultural.org/", "https://www.agendacultural.org/rss.xml", "https://www.agendacultural.org/jsonapi",
 "https://www.agendacultural.org/sitemap.xml", "https://www.agendacultural.org/eventos",
 "https://agendacultural.diputacionalicante.es/", "https://agendacultural.diputacionalicante.es/wp-json/",
 "https://agendacultural.diputacionalicante.es/wp-json/tribe/events/v1/events?per_page=2",
 "https://agendacultural.diputacionalicante.es/feed/", "https://agendacultural.diputacionalicante.es/?ical=1",
 "https://datosabiertos.castillalamancha.es/", "https://www.alicante.es/es/agenda",
]
DOMAINS = """aytoguadalajara.es huesca.es ayto-caceres.es cuenca.es avila.es ayuntavila.com santander.es segovia.es zamora.es soria.es
aytopalencia.es ourense.gal talavera.org gijon.es ponferrada.org aytoburgos.es aytobadajoz.es logrono.es santacruzdetenerife.es
lugo.gal ciudadreal.es oviedo.es tarragona.cat ayto-alcorcon.es ayto-coslada.es leganes.org aytoplasencia.es castello.es
ssreyes.org lasrozas.es valencia.es rivasciudad.es benidorm.org doshermanas.es ayuntamientoparla.es fuengirola.org reus.cat
aviles.es elejido.es toledo.es albacete.es aytojaen.es huelva.es cadiz.es jerez.es vigo.org getafe.es mostoles.es
ayto-alcaladehenares.es badalona.cat sabadell.cat pontevedra.gal ferrol.gal marbella.es ayto-torrejon.es alcobendas.org
pozuelodealarcon.org majadahonda.org gandia.org torrevieja.es aytolalaguna.es laspalmasgc.es telde.es estepona.es
algeciras.es mataro.cat aytosalamanca.es aytoleon.es valladolid.es aytoalmeria.es granada.org cordoba.es lorca.es
fuenlabrada.es alcala.es arona.org sanlucardebarrameda.es elpuertodesantamaria.es motril.es linares.es""".split()
PATHS = ["/wp-json/tribe/events/v1/events?per_page=1", "/?ical=1", "/feed/", "/rss.xml"]

def get(url):
    try:
        r = requests.get(url, headers=UA, timeout=20, allow_redirects=True)
        body = r.text[:200000]
        out = {"url": url, "final": r.url, "status": r.status_code, "ctype": r.headers.get("content-type", ""), "len": len(r.content)}
        if "html" in out["ctype"]:
            gen = re.findall(r'<meta[^>]+name=["\']generator["\'][^>]+content=["\']([^"\']+)', body, re.I)
            out["generator"] = gen[:2]
            links = set(re.findall(r'(?:href|src)=["\']([^"\']+)["\']', body))
            out["feeds"] = sorted(l for l in links if re.search(r'rss|feed|ical|\.ics|json|export|calendar|calendario|datos', l, re.I))[:40]
            out["sample_links"] = sorted(links)[:150] if "castillalamancha" in url or "agendacultural" in url else []
            out["head"] = body[:3000] if ("agendacultural" in url) else ""
        else:
            out["head"] = body[:4000]
        if "tribe/events" in url and r.status_code == 200:
            try:
                j = r.json(); out["tribe_total"] = j.get("total"); out["tribe_first"] = (j.get("events") or [{}])[0].get("title")
            except Exception as e:
                out["tribe_err"] = str(e)[:100]
        return out
    except Exception as e:
        return {"url": url, "error": str(e)[:200]}

urls = list(REGIONAL)
for d in DOMAINS:
    for p in PATHS:
        urls.append("https://www." + d + p)
with cf.ThreadPoolExecutor(16) as ex:
    res = list(ex.map(get, urls))
json.dump(res, open("sondeo.json", "w"), ensure_ascii=False, indent=1)
print(sum(1 for r in res if r.get("status") == 200), "ok de", len(res))
