"""The leaderboard in a real browser against the real service and the Firestore emulator.
Run from services/scores: npm run e2e. Pictures go to _bbassets/leaderboard/."""
import hashlib, json, os, subprocess, urllib.request
from playwright.sync_api import sync_playwright
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, '_bbassets', 'leaderboard'); os.makedirs(OUT, exist_ok=True)
assert os.environ.get('FIRESTORE_EMULATOR_HOST'), 'run it with: npm run e2e (in services/scores)'
PORT = '8091'
URL = f'http://127.0.0.1:{PORT}'
FILE = 'file:///' + os.path.join(ROOT, 'games', 'energy-pilot', 'index.html').replace(os.sep, '/')
bad, errs = [], []


def ok(name, cond, detail=''):
    print('PASS' if cond else 'FAIL', name, detail)
    if not cond:
        bad.append(name)


def service():
    p = subprocess.Popen(['node', os.path.join(ROOT, 'services', 'scores', 'server.js')], env={**os.environ, 'PORT': PORT}, stdout=subprocess.PIPE, text=True)
    assert 'port' in p.stdout.readline()
    return p


def seed(n, name, score):
    body = json.dumps({'player': f'{n:032x}', 'name': name, 'score': score}).encode()
    urllib.request.urlopen(urllib.request.Request(URL + '/v1/scores', body, {'content-type': 'application/json', 'x-forwarded-for': f'10.1.0.{n}'})).read()


# Someone who has the phone player's score already and is listed first: equal scores go by the hash of the id, highest first
ME = f'{77:032x}'
hashed = lambda n: hashlib.sha256(f'{n:032x}'.encode()).hexdigest()
TIE = next(n for n in range(100, 200) if hashed(n) > hashed(77))


END = "o => GB._game.scene.getScene('TitleScene').scene.start('EndScene', Object.assign({ win: false, era: 'ny', score: 123456, grades: { ny: 'B' } }, o))"
ACTIVE = "() => GB._game.scene.getScenes(true).map(s => s.sys.settings.key).join()"
LABELS = "k => GB._game.scene.getScene(k).menuItems.map(i => i.btn.str)"
srv = service()
try:
    for n, (name, score) in enumerate([('Nguyễn', 900000), ('Tesla', 500000), ('Ada', 100000)], 1):
        seed(n, name, score)
    with sync_playwright() as pw:
        try:
            b = pw.chromium.launch(args=['--mute-audio'])
        except Exception:
            b = pw.chromium.launch(channel='chrome', args=['--use-angle=d3d11', '--enable-gpu', '--mute-audio'])

        def open_page(url, phone=False):
            c = b.new_context(viewport={'width': 393, 'height': 852} if phone else {'width': 1440, 'height': 900}, has_touch=phone, is_mobile=phone, device_scale_factor=2 if phone else 1)
            p = c.new_page()
            p.set_default_timeout(60000)
            p.calls = []
            p.on('request', lambda r: p.calls.append(r.method) if '/v1/scores' in r.url else None)
            p.on('pageerror', lambda e: errs.append(str(e)))
            p.goto(url)
            p.wait_for_function("() => window.GB && GB._game && GB._game.scene.isActive('TitleScene')", timeout=240000)
            p.wait_for_timeout(600)
            return p

        def press(p, scene, label, phone):
            """A real click or tap on a canvas button."""
            x, y = p.evaluate("([k, l]) => { const i = GB._game.scene.getScene(k).menuItems.find(i => i.btn.str === l).btn.rect, r = document.querySelector('canvas').getBoundingClientRect(), g = GB.GEO; return [r.x + ((i.x - g.CX) / g.VW + 0.5) * r.width, r.y + i.y / g.H * r.height]; }", [scene, label])
            p.touchscreen.tap(x, y) if phone else p.mouse.click(x, y)

        for phone in (False, True):
            tag = 'phone' if phone else 'desktop'
            p = open_page(URL + '/', phone)
            ok(f'{tag}: no request before the player asks', p.calls == [], p.calls)
            p.screenshot(path=f'{OUT}/{tag}-title.png')
            press(p, 'TitleScene', 'TOP SCORES', phone)
            p.locator('#board li').first.wait_for()
            ok(f'{tag}: the title shows the board, best first', p.locator('#board li').first.inner_text().split() == ['1', 'Nguyễn', '900,000'], p.locator('#board li').first.inner_text())
            ok(f'{tag}: no form without a run', not p.locator('#board form').is_visible())
            p.locator('#board .close').click()
            p.wait_for_timeout(300)
            ok(f'{tag}: closing leaves the title as it was', p.locator('#board').count() == 0 and p.evaluate(ACTIVE) == 'TitleScene')

            if phone:
                seed(TIE, 'Tie', 600000)
                p.evaluate("id => localStorage.setItem('gb_player', id)", ME)
            p.evaluate(END, {'score': 600000 if phone else 123456})
            p.wait_for_function("() => GB._game.scene.isActive('EndScene')"); p.wait_for_timeout(500)
            p.screenshot(path=f'{OUT}/{tag}-end.png')
            press(p, 'EndScene', 'POST SCORE', phone)
            p.locator('#board li').first.wait_for()
            p.locator('#board input').click()
            p.keyboard.type('x')
            p.keyboard.press('Enter')
            p.wait_for_function("() => /2 TO 12/.test(document.querySelector('#board p').textContent)")
            ok(f'{tag}: a refused name says why and can be fixed', p.locator('#board .go').is_enabled())
            p.locator('#board input').fill('')
            p.keyboard.type('Map wasd 1' if not phone else 'Lan')   # letters that are also game keys
            p.screenshot(path=f'{OUT}/{tag}-form.png')
            p.keyboard.press('Enter')
            p.locator('#board li.me').wait_for()
            mine = p.locator('#board li.me').inner_text().split()
            ok(f'{tag}: the posted run is marked, also behind an equal score', mine == (['3', 'Lan', '600,000'] if phone else ['3', 'Map', 'wasd', '1', '123,456']), mine)
            p.screenshot(path=f'{OUT}/{tag}-posted.png')
            box = p.locator('#board .box').bounding_box()
            size = p.viewport_size
            ok(f'{tag}: the panel fits the screen', box['x'] >= 0 and box['y'] >= 0 and box['x'] + box['width'] <= size['width'] and box['y'] + box['height'] <= size['height'], box)
            p.keyboard.press('Escape'); p.wait_for_timeout(300)
            ok(f'{tag}: taps and typing never reached the game', p.evaluate(ACTIVE) == 'EndScene', p.evaluate(ACTIVE))
            if not phone:
                p.evaluate(END.replace('TitleScene', 'EndScene'), {'unlimitedLives': True}); p.wait_for_timeout(500)
                labels = p.evaluate(LABELS, 'EndScene')
                ok('endless lives: the board can be read, not posted to', 'TOP SCORES' in labels and 'POST SCORE' not in labels, labels)
            p.context.close()

        # The service goes away in the middle of a visit
        p = open_page(URL + '/')
        srv.kill(); srv.wait()
        press(p, 'TitleScene', 'TOP SCORES', False)
        p.wait_for_function("() => /NO ANSWER/.test(document.querySelector('#board p').textContent)")
        ok('service down: the panel says so', True)
        p.keyboard.press('Escape'); p.wait_for_timeout(200)
        press(p, 'TitleScene', 'START RUN', False)
        p.wait_for_function("() => GB._game.scene.isActive('PlayScene')")
        ok('service down: the game starts', True)
        p.context.close()

        # The file on its own, no address set
        p = open_page(FILE)
        if p.evaluate("() => !GB.SCORES_URL"):
            labels = p.evaluate(LABELS, 'TitleScene')
            ok('no address: no button and no request', 'TOP SCORES' not in labels and p.calls == [], labels)
        b.close()
finally:
    srv.kill()
ok('no page errors', not errs, errs[:3])
print('LEADERBOARD_OK' if not bad else f'LEADERBOARD_BAD {bad}')
raise SystemExit(1 if bad else 0)
