"""One release check for Gridbreaker: runs the required ship gates in fail-fast order.

Usage:
  python -X utf8 .verify/release_check.py

Steps:
  1. deploy-copy  (.verify/checks/check_deploy_copy.py)  — docs/gridbreaker/ matches index.html, no extra/missing files
  2. build-match  (.verify/checks/check_build_matches.py) — fresh build.py output matches shipped index.html and docs/gridbreaker/
  3. menus        (.verify/checks/check_menus.py)         — title, pause, guide, resize, end screen, touch-after-keys
  4. e2e          (games/energy-pilot/test_game.py)       — all 6 eras, weapons, drops, enemies, surge, caps/degradation, viewports
  5. bot-run      (.verify/checks/gridbreaker_run.py)     — full natural phone bot run through all 6 eras to a win
"""
import os, shutil, subprocess, sys, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    tmp = tempfile.mkdtemp(prefix='gb-release-check-')
    steps = [
        ('deploy-copy', [sys.executable, '-u', '-X', 'utf8', os.path.join(ROOT, '.verify', 'checks', 'check_deploy_copy.py')]),
        ('build-match', [sys.executable, '-u', '-X', 'utf8', os.path.join(ROOT, '.verify', 'checks', 'check_build_matches.py')]),
        ('menus', [sys.executable, '-u', '-X', 'utf8', os.path.join(ROOT, '.verify', 'checks', 'check_menus.py')]),
        ('e2e', [sys.executable, '-u', '-X', 'utf8', os.path.join(ROOT, 'games', 'energy-pilot', 'test_game.py'), os.path.join(tmp, 'test-shots')]),
        ('bot-run', [sys.executable, '-u', '-X', 'utf8', os.path.join(ROOT, '.verify', 'checks', 'gridbreaker_run.py'), os.path.join(tmp, 'bot-run')]),
    ]
    t_all = time.monotonic()
    failed = None
    for name, cmd in steps:
        print(f'\n=== [{name}] ===', flush=True)
        t0 = time.monotonic()
        r = subprocess.run(cmd, cwd=ROOT)
        dt = time.monotonic() - t0
        print(f'=== [{name}] exit={r.returncode} ({dt:.1f}s) ===', flush=True)
        if r.returncode != 0:
            failed = name
            break
    total = time.monotonic() - t_all
    if failed:
        print(f'\nRELEASE_CHECK_FAILED {failed} ({total:.1f}s); artifacts kept at {tmp}', flush=True)
        return 1
    shutil.rmtree(tmp, ignore_errors=True)
    print(f'\nRELEASE_CHECK_OK ({total:.1f}s)', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
