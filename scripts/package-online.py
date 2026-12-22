"""Build both distributable archives from the current checkout."""
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile, ZIP_DEFLATED
import os

root = Path(__file__).resolve().parents[1]
subprocess.run([sys.executable, 'scripts/build.py'], cwd=root, check=True,
               env={**os.environ, 'MAHJONG_ONLINE_URL': ''})
out = root / '发布包'
offline = out / '南昌麻将练习'
offline.mkdir(parents=True, exist_ok=True)
page = (root / 'dist/index.html').read_bytes()
(offline / 'index.html').write_bytes(page)
with ZipFile(out / '南昌麻将练习.zip', 'w', ZIP_DEFLATED) as archive:
    archive.writestr('index.html', page)
with ZipFile(out / '南昌麻将好友联机部署包.zip', 'w', ZIP_DEFLATED) as archive:
    for name in ['Dockerfile', '.dockerignore', 'compose.yaml', 'dist/index.html',
                 'server/index.cjs', 'server/rooms.cjs', 'src/engine.js', 'src/scoring.js',
                 'src/match.js', 'src/match-play.js']:
        archive.write(root / name, name)
    archive.write(root / 'docs/好友联机部署.md', 'README.md')
