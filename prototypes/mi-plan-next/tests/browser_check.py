"""Prueba en navegador real (Chromium headless) de dist/index.html: errores de consola, los 8 escenarios desde el
panel, recorrido táctil en móvil y capturas. Necesita `pip install playwright` y un Chromium/Chrome.
Uso: python3 prototypes/mi-plan-next/tests/browser_check.py [carpeta_capturas]"""
import os, sys, json
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
URL = 'file://' + os.path.join(os.path.dirname(HERE), 'dist', 'index.html')
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'capturas')
os.makedirs(OUT, exist_ok=True)
errors, failures = [], []

def launch(p):
    for kw in ({}, {'executable_path': '/usr/bin/google-chrome'}):
        try: return p.chromium.launch(**kw)
        except Exception: pass
    raise SystemExit('No hay Chromium')

def watch(page, tag):
    page.on('console', lambda m: m.type == 'error' and errors.append(f'[{tag}] {m.text}'))
    page.on('pageerror', lambda e: errors.append(f'[{tag}] {e}'))
    page.on('request', lambda r: not r.url.startswith(('file:', 'data:', 'blob:')) and errors.append(f'[{tag}] petición externa: {r.url}'))

def shot(page, name): page.screenshot(path=os.path.join(OUT, name + '.png'))

with sync_playwright() as p:
    b = launch(p)
    # ---------- escritorio: los 8 escenarios desde el panel
    page = b.new_page(viewport={'width': 1440, 'height': 940})
    watch(page, 'desktop')
    page.goto(URL); page.wait_for_timeout(300)
    shot(page, '00-escritorio-inicio')
    for n in range(1, 9):
        page.click(f'[data-p="scenario"][data-id="{n}"]'); page.wait_for_timeout(150)
        page.click('[data-p="all"]'); page.wait_for_timeout(500)
        checks = page.eval_on_selector_all('.sp-checks li', 'els => els.map(e => [e.className, e.textContent])')
        bad = [t for c, t in checks if c != 'ok']
        print(f'Escenario {n}:', 'OK' if checks and not bad else 'FALLA', len(checks), 'comprobaciones')
        if not checks or bad: failures.append((n, bad or 'sin comprobaciones'))
        shot(page, f'1{n}-escenario-{n}')
    # conflicto resuelto a mano desde la interfaz (escenario 5, sin el último paso)
    page.click('[data-p="reset"]'); page.wait_for_timeout(100)
    page.click('[data-p="scenario"][data-id="5"]')
    for _ in range(5): page.click('[data-p="next"]'); page.wait_for_timeout(120)
    page.wait_for_timeout(300)
    shot(page, '20-conflicto-detectado')
    n_conf = page.locator('#ph-alex-new .conf').count()
    print('Conflictos mostrados en la interfaz:', n_conf)
    if n_conf < 1: failures.append(('conflicto-ui', n_conf))
    while page.locator('#ph-alex-new [data-act="resolve"][data-v="mine"]').count():
        page.locator('#ph-alex-new [data-act="resolve"][data-v="mine"]').first.click(); page.wait_for_timeout(120)
    page.wait_for_timeout(2500)
    st = page.evaluate("PlanikaDemoUI.sim().devices['alex-new'].syncState()")
    print('Tras resolver a mano:', st)
    if st != 'synced': failures.append(('conflicto-resuelto', st))
    page.close()

    # ---------- móvil: recorrido táctil
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
    m = ctx.new_page(); watch(m, 'movil')
    m.goto(URL); m.wait_for_timeout(300)
    shot(m, '30-movil-mis-planes')
    m.locator('#ph-alex-phone [data-act="open-plan"]').first.tap(); m.wait_for_timeout(200)
    shot(m, '31-movil-plan')
    m.locator('#ph-alex-phone [data-act="insights"]').tap(); m.wait_for_timeout(200)
    shot(m, '32-movil-asistente')
    m.locator('#ph-alex-phone .sheet [data-act="apply-all"], #ph-alex-phone .sheet [data-act="apply-sug"]').first.tap(); m.wait_for_timeout(200)
    m.locator('#ph-alex-phone .sheet-x').tap(); m.wait_for_timeout(100)
    m.locator('#ph-alex-phone [data-act="tab"][data-v="calendar"]').tap(); m.wait_for_timeout(150)
    shot(m, '33-movil-calendario')
    m.locator('#ph-alex-phone [data-act="tab"][data-v="proposals"]').tap(); m.wait_for_timeout(150)
    shot(m, '34-movil-propuestas')
    m.locator('#ph-alex-phone [data-act="share"]').first.tap(); m.wait_for_timeout(150)
    m.locator('#ph-alex-phone [data-form="invite"] button').tap(); m.wait_for_timeout(150)
    shot(m, '35-movil-compartir')
    m.locator('#ph-alex-phone .sheet-x').tap()
    # nuevo plan + actividad propia sin conexión
    m.locator('#panelBtn').tap(); m.wait_for_timeout(250)
    shot(m, '36-movil-panel')
    m.locator('[data-p="online"][data-dev="alex-phone"]').tap(); m.wait_for_timeout(100)
    m.locator('[data-p="close"]').tap(); m.wait_for_timeout(250)
    m.locator('#ph-alex-phone [data-act="go"][data-to="plans"]').first.tap(); m.wait_for_timeout(100)
    m.locator('#ph-alex-phone [data-act="new-plan"]').first.tap(); m.wait_for_timeout(150)
    m.fill('#ph-alex-phone input[name="name"]', 'Prueba sin conexión'); m.locator('#ph-alex-phone .sheet button.primary').tap(); m.wait_for_timeout(150)
    m.locator('#ph-alex-phone .fab').tap(); m.wait_for_timeout(150)
    m.locator('#ph-alex-phone [data-act="add-tab"][data-v="own"]').tap(); m.wait_for_timeout(100)
    m.fill('#ph-alex-phone input[name="title"]', 'Café con Marta'); m.fill('#ph-alex-phone input[name="start"]', '10:00')
    m.locator('#ph-alex-phone .sheet button.primary').tap(); m.wait_for_timeout(250)
    shot(m, '37-movil-sin-conexion')
    pend = m.evaluate("PlanikaDemoUI.sim().devices['alex-phone'].pendingCount()")
    print('Pendientes sin conexión:', pend)
    if pend < 2: failures.append(('offline-pending', pend))
    m.locator('#panelBtn').tap(); m.wait_for_timeout(250)
    m.locator('[data-p="online"][data-dev="alex-phone"]').tap(); m.wait_for_timeout(2200)
    st = m.evaluate("PlanikaDemoUI.sim().devices['alex-phone'].syncState()")
    print('Al volver la conexión:', st)
    if st != 'synced': failures.append(('offline-sync', st))
    m.locator('[data-p="close"]').tap(); m.wait_for_timeout(300)
    shot(m, '38-movil-sincronizado')
    # exportar .ics (se enseña para copiar aunque la descarga esté bloqueada) y editar una actividad
    m.locator('#ph-alex-phone [data-act="share"]').first.tap(); m.wait_for_timeout(150)
    m.locator('#ph-alex-phone [data-act="ics"]').tap(); m.wait_for_timeout(200)
    ics = m.locator('#ph-alex-phone .sheet textarea').input_value()
    print('ICS en pantalla:', ics.startswith('BEGIN:VCALENDAR'))
    if not ics.startswith('BEGIN:VCALENDAR'): failures.append(('ics', ics[:40]))
    m.locator('#ph-alex-phone .sheet-x').tap(); m.wait_for_timeout(100)
    m.locator('#ph-alex-phone [data-act="item"]').first.tap(); m.wait_for_timeout(150)
    m.fill('#ph-alex-phone textarea[name="note"]', 'Reservar mesa'); m.locator('#ph-alex-phone [data-form="item"] button.primary').tap(); m.wait_for_timeout(200)
    note = m.evaluate("Object.values(PlanikaDemoUI.sim().devices['alex-phone'].plans().find(p => p.name === 'Prueba sin conexión').items).map(i => i.note).join()")
    print('Nota guardada:', note)
    if 'Reservar mesa' not in note: failures.append(('nota', note))
    shot(m, '38b-movil-nota')
    # cuenta, papelera, versiones
    m.locator('#ph-alex-phone [data-act="go"][data-to="account"]').tap(); m.wait_for_timeout(150)
    shot(m, '39-movil-cuenta')
    # sin desbordamiento horizontal
    over = m.evaluate("[...document.querySelectorAll('#ph-alex-phone .screen *')].filter(e => e.getBoundingClientRect().right > window.innerWidth + 1).map(e => e.className).slice(0,5)")
    print('Desbordes horizontales:', over)
    if over: failures.append(('overflow', over))
    # objetivos táctiles
    small = m.evaluate("[...document.querySelectorAll('#ph-alex-phone button')].filter(b => { const r = b.getBoundingClientRect(); return r.width && (r.height < 32 || r.width < 32); }).map(b => b.textContent.trim().slice(0,20)).slice(0,8)")
    print('Botones < 32 px:', small)
    ctx.close(); b.close()

print('\nErrores de consola / peticiones externas:', len(errors))
for e in errors[:20]: print(' ', e)
print('Fallos:', failures)
sys.exit(1 if errors or failures else 0)
