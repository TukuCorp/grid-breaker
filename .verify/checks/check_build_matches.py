"""Rebuild the game into a temp folder and compare it with games/energy-pilot/index.html and docs/gridbreaker/.
build.py itself stops over 9 MB or 1000 lines a file. Also: nothing private or third-party is committed. Writes nothing in the repo."""
import base64, glob, os, re, shutil, subprocess, sys, tempfile
sys.dont_write_bytecode = True
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
GAME = os.path.join(ROOT, 'games', 'energy-pilot')
WEB_SHIPPED = os.path.join(ROOT, 'docs', 'gridbreaker')
sys.path.insert(0, GAME)
import build


def ffmpeg_matches_shipped():
    """Return True if local ffmpeg has the same Lavf/Lavc version as the shipped music MP3s."""
    mp3s = sorted(glob.glob(os.path.join(WEB_SHIPPED, 'art', 'music-*.mp3')))
    if not mp3s:
        return True
    ffmpeg = shutil.which('ffmpeg')
    if not ffmpeg:
        return False
    raw = open(mp3s[0], 'rb').read()
    m_lavf = re.search(rb'Lavf(\d+\.\d+\.\d+)', raw)
    m_lavc = re.search(rb'Lavc(\d+\.\d+)', raw)
    if not m_lavf:
        return True
    out = subprocess.run([ffmpeg, '-version'], capture_output=True, text=True, encoding='utf-8', errors='replace').stdout
    def lib_ver(name):
        m = re.search(rf'{name}\s+(\d+)\.\s*(\d+)\.\s*(\d+)', out)
        return f'{m.group(1)}.{m.group(2)}.{m.group(3)}' if m else None
    lavf = lib_ver('libavformat')
    lavc = lib_ver('libavcodec')
    if lavf != m_lavf.group(1).decode('ascii'):
        return False
    if m_lavc and (not lavc or not lavc.startswith(m_lavc.group(1).decode('ascii') + '.')):
        return False
    return True


if not ffmpeg_matches_shipped():
    print('NOTE: music not re-encoded (ffmpeg encoder differs from shipped MP3s)')
    def _reuse_shipped_audio(path):
        assert os.path.exists(path), 'missing source audio: ' + path
        stem = os.path.splitext(os.path.basename(path))[0]
        shipped_mp3 = os.path.join(WEB_SHIPPED, 'art', stem + '.mp3')
        assert os.path.exists(shipped_mp3), 'missing shipped audio: ' + shipped_mp3
        return 'data:audio/mpeg;base64,' + base64.b64encode(open(shipped_mp3, 'rb').read()).decode('ascii')
    build.encode_audio = _reuse_shipped_audio

with tempfile.TemporaryDirectory(prefix='gb-verify-build-') as tmp_dir:
    tmp = os.path.join(tmp_dir, 'index.html')
    build.OUT_HTML, build.WEB_DIR = tmp, os.path.join(tmp_dir, 'web')
    build.build()
    shipped_path = os.path.join(GAME, 'index.html')
    shipped = open(shipped_path, 'rb').read()
    fresh = open(tmp, 'rb').read()
    # independent of build.py: each src file's text is embedded verbatim
    for f in sorted(glob.glob(os.path.join(GAME, 'src', '*.js'))):
        txt = open(f, encoding='utf-8').read().replace('\r\n', '\n').encode('utf-8')
        assert txt in shipped, 'not embedded: ' + f
    assert shipped == fresh, 'shipped index.html is not what build.py produces now'
    for d, _, names in os.walk(build.WEB_DIR):
        for n in names:
            at = os.path.relpath(os.path.join(d, n), build.WEB_DIR)
            assert open(os.path.join(d, n), 'rb').read() == open(os.path.join(WEB_SHIPPED, at), 'rb').read(), 'served file is not what build.py produces now: ' + at

files = [f for f in subprocess.run(['git', 'ls-files', '-co', '--exclude-standard'], cwd=ROOT, capture_output=True, text=True, encoding='utf-8', check=True).stdout.split('\n') if f]
assert not [f for f in files if f.startswith('_refs/') or '__pycache__' in f], 'third-party screenshots or cache files would be committed'
new = [f for f in files if f.startswith(('research/', 'docs/pilot/', 'design/')) and f.endswith(('.md', '.html', '.py', '.txt')) and os.path.exists(os.path.join(ROOT, f))]
assert new, 'no text files to scan'
bad = [f for f in new if re.search(r'photos\.(app\.goo\.gl|google\.com)|gemini\.google\.com/(app|share)/|\b[\w.]+@[\w-]+\.(com|org|net)\b', open(os.path.join(ROOT, f), encoding='utf-8').read())]
assert not bad, 'private links or addresses in: ' + ', '.join(bad)
print(f'size_bytes={len(shipped)} text_files_scanned={len(new)}')
print('BUILD_MATCH_OK')
