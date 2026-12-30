"""Verify Era Practice mode on phone (393x852) and desktop (1600x900):
- Hidden on TitleScene when no eras have been reached
- Shown once eras are reached, listing only reached eras
- Natural bot finishes a single practice era (wall -> card pick -> challenge -> boss -> EndScene)
- Practice win does not unlock Blackout Run, and PLAY AGAIN restarts the same practice era
- Saves title, picker, and end screenshots to <out_dir> for visual inspection.

usage: check_practice.py <out_dir>
"""
import functools, http.server, os, sys, threading, time
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, '_bbassets', 'practice-shots')
os.makedirs(OUT, exist_ok=True)


class H(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def run_layout(browser, url, label, vp, touch):
    print(f'== practice {label} {vp["width"]}x{vp["height"]} ==', flush=True)
    ctx = browser.new_context(viewport=vp, device_scale_factor=2 if touch else 1, has_touch=touch, is_mobile=touch)
    p = ctx.new_page()
    errs = []
    p.on('pageerror', lambda e: errs.append(str(e)))
    p.on('console', lambda m: errs.append(m.text) if m.type == 'error' and 'favicon' not in m.text else None)
    p.goto(url, timeout=120000)
    p.wait_for_function("() => window.__GB_TEST__ && GB._game && GB._game.scene.isActive('TitleScene')", timeout=120000)
    p.wait_for_timeout(400)

    # 1. Fresh localStorage: ERA PRACTICE button is absent
    has_btn_fresh = p.evaluate("() => GB._game.scene.getScene('TitleScene').menuItems.some(i => i.btn.label === 'practice')")
    assert not has_btn_fresh, f'{label}: practice button shown before any era reached'

    # 2. Seed reached eras (ny, niagara, denmark) and reload TitleScene
    p.evaluate("() => { localStorage.setItem('gb_reached_eras', JSON.stringify(['ny', 'niagara', 'denmark'])); GB._game.scene.getScene('TitleScene').scene.restart(); }")
    p.wait_for_function("() => GB._game.scene.isActive('TitleScene') && GB._game.scene.getScene('TitleScene').menuItems.some(i => i.btn.label === 'practice')", timeout=30000)
    p.wait_for_timeout(400)
    p.screenshot(path=os.path.join(OUT, f'{label}-title.png'))

    # 3. Open ERA PRACTICE picker and verify only reached eras appear
    p.evaluate("() => GB._game.scene.getScene('TitleScene').menuItems.find(i => i.btn.label === 'practice').cb()")
    p.wait_for_timeout(300)
    p.screenshot(path=os.path.join(OUT, f'{label}-picker.png'))
    keys = p.evaluate("() => GB._game.scene.getScene('TitleScene').children.list.map(o => o.texture && o.texture.key).filter(k => k && k.startsWith('ov_tex_prac_'))")
    for want in ('ov_tex_prac_ny', 'ov_tex_prac_niagara', 'ov_tex_prac_denmark'):
        assert want in keys, f'{label}: missing {want} in {keys}'
    for nope in ('ov_tex_prac_europe', 'ov_tex_prac_vietnam', 'ov_tex_prac_asia'):
        assert nope not in keys, f'{label}: unreached {nope} shown in {keys}'

    # 4. Pick Denmark via keyboard (ArrowDown x2 -> Enter)
    p.keyboard.press('ArrowDown'); p.wait_for_timeout(120)
    p.keyboard.press('ArrowDown'); p.wait_for_timeout(120)
    p.keyboard.press('Enter')
    p.wait_for_function("() => GB._playScene && GB._playScene.scene.isActive() && GB._playScene.bat", timeout=30000)
    st0 = p.evaluate("() => window.__GB_TEST__.getState()")
    assert st0['mode'] == 'practice' and st0['era'] == 'denmark' and st0['modeEras'] == ['denmark'] and st0['rippedOpen'] is True, st0

    # 5. Play Denmark to a win with natural bot (up to 2 attempts, 300s max each)
    TAP = """() => {
      const c = GB._playScene.cardPick, r = document.querySelector('canvas').getBoundingClientRect(), g = GB.GEO;
      if (!c || !GB._playScene.pickReady()) return null;
      const s = c.spots[c.stage === 'swap' ? c.spots.length - 1 : 0];
      return { x: r.x + ((s.x - g.CX) / g.VW + 0.5) * r.width, y: r.y + s.y / g.H * r.height };
    }"""
    won = False
    for attempt in range(2):
        if attempt > 0:
            p.evaluate("() => window.__GB_TEST__.startPractice('denmark')")
            p.wait_for_function("() => GB._playScene && GB._playScene.scene.isActive() && GB._playScene.bat", timeout=30000)
        t0 = time.time()
        beats = []
        last_beat = None
        while time.time() - t0 < 300:
            s = p.evaluate("() => window.__GB_TEST__.getState()")
            if s.get('scene') != 'PlayScene':
                break
            bkey = (s.get('era'), s.get('stageBeat'))
            if bkey != last_beat:
                beats.append((round(time.time() - t0), bkey))
                last_beat = bkey
            if s.get('cardPick'):
                spot = p.evaluate(TAP)
                if spot:
                    if touch:
                        p.touchscreen.tap(spot['x'], spot['y'])
                    else:
                        p.keyboard.press('1')
                    p.wait_for_timeout(400)
                else:
                    p.wait_for_timeout(60)
                continue
            p.evaluate("""() => {
              const g = window.__GB_TEST__;
              const b = g.getBalls().filter(q => q.vy > 0).sort((a, c) => c.y - a.y)[0] || g.getBalls()[0];
              if (b) g.setBatX(b.x + ((Date.now() / 300 | 0) % 3 - 1) * 70);
            }""")
            p.wait_for_timeout(40)
        end = p.evaluate("() => window.__GB_TEST__.getState()")
        print(f'  {label} attempt {attempt + 1}: beats={beats} end_scene={end.get("scene")} win={end.get("win")} mode={end.get("mode")} era={end.get("era")}', flush=True)
        if end.get('scene') == 'EndScene' and end.get('win'):
            won = True
            break
    assert won, f'{label}: bot did not finish practice era'
    assert end.get('mode') == 'practice' and end.get('era') == 'denmark', end
    assert not end.get('blackoutUnlocked'), f'{label}: practice win should not unlock blackout'
    p.wait_for_timeout(400)
    p.screenshot(path=os.path.join(OUT, f'{label}-end.png'))

    # 6. PLAY AGAIN restarts Denmark in practice mode
    p.keyboard.press('Enter')
    p.wait_for_function("() => GB._playScene && GB._playScene.scene.isActive() && GB._playScene.bat", timeout=30000)
    st_again = p.evaluate("() => window.__GB_TEST__.getState()")
    assert st_again['mode'] == 'practice' and st_again['era'] == 'denmark', st_again
    assert not errs, f'{label} errors: {errs}'
    ctx.close()
    print(f'PASS {label} practice', flush=True)


def main():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(H, directory=os.path.join(ROOT, 'games', 'energy-pilot')))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{srv.server_port}/index.html'
    try:
        with sync_playwright() as pw:
            gpu = ['--use-angle=d3d11', '--enable-gpu'] if sys.platform == 'win32' else []
            try:
                b = pw.chromium.launch(args=gpu + ['--autoplay-policy=no-user-gesture-required'])
            except Exception:
                b = pw.chromium.launch(channel='chrome', args=gpu + ['--mute-audio'])
            run_layout(b, url, 'phone', {'width': 393, 'height': 852}, True)
            run_layout(b, url, 'desktop', {'width': 1600, 'height': 900}, False)
            b.close()
    finally:
        srv.shutdown()
    print('PRACTICE_OK', flush=True)


if __name__ == '__main__':
    main()
