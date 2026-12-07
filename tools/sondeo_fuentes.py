"""Sondeo 2: guarda muestras de respuesta (cuerpos) en sondeo/ para diseñar importadores."""
import os, re, json, concurrent.futures as cf, requests
UA = {"User-Agent": "Mozilla/5.0 (compatible; PlanikaBot/1.0; +https://planikaapp.com)"}
URLS = {
 "clm_toledo_p0": "https://agendacultural.castillalamancha.es/toledo",
 "clm_toledo_p1": "https://agendacultural.castillalamancha.es/toledo?page=1",
 "clm_albacete": "https://agendacultural.castillalamancha.es/albacete",
 "clm_evento_piano": "https://agendacultural.castillalamancha.es/recital-de-piano-martin-garcia",
 "clm_evento_folia": "https://agendacultural.castillalamancha.es/marina-producciones-la-folia",
 "clm_evento_sansebastian": "https://agendacultural.castillalamancha.es/san-sebastian-2026",
 "clm_proximos7": "https://agendacultural.castillalamancha.es/actividades/proximos-siete-dias",
 "clm_sitemap": "https://agendacultural.castillalamancha.es/sitemap.xml",
 "clm_sitemap_p1": "https://agendacultural.castillalamancha.es/sitemap.xml?page=1",
 "aco_todo_jsonapi": "https://www.agendacultural.org/es/todo/jsonapi",
 "aco_mes_jsonapi": "https://www.agendacultural.org/es/mes/jsonapi",
 "aco_rss_eventos": "https://www.agendacultural.org/es/rss/eventos.rss",
 "aco_evento": "https://www.agendacultural.org/es/ayuntamiento-de-alicante/festititeres-39o-festival-internacional-de-titeres-de-alicante",
 "dipa_month_ical": "https://agendacultural.diputacionalicante.es/events/month/?ical=1",
 "dipa_list_ical": "https://agendacultural.diputacionalicante.es/events/list/?ical=1",
 "dipa_month_2027_01": "https://agendacultural.diputacionalicante.es/events/month/2027-01/?ical=1",
 "getafe_tribe": "https://cultura.getafe.es/wp-json/tribe/events/v1/events?per_page=2",
 "getafe_ical": "https://cultura.getafe.es/?ical=1",
 "toledo_tribe": "https://www.toledo.es/wp-json/tribe/events/v1/events?per_page=2",
 "toledo_ical": "https://www.toledo.es/?ical=1",
 "lpa_cultura": "https://www.lpacultura.com/programs/actividades-culturales-2026",
 "badalona_agenda": "https://agendacultural.badalona.cat/",
}
os.makedirs("sondeo", exist_ok=True)
def get(item):
    k, u = item
    try:
        r = requests.get(u, headers=UA, timeout=30)
        open("sondeo/%s.txt" % k, "w", encoding="utf-8").write(r.text[:400000])
        return {"k": k, "url": u, "final": r.url, "status": r.status_code, "ctype": r.headers.get("content-type", ""), "len": len(r.content)}
    except Exception as e:
        return {"k": k, "url": u, "error": str(e)[:200]}
with cf.ThreadPoolExecutor(8) as ex:
    res = list(ex.map(get, URLS.items()))
json.dump(res, open("sondeo/indice.json", "w"), ensure_ascii=False, indent=1)
