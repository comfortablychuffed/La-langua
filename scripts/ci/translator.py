# SPDX-License-Identifier: GPL-3.0-only
#
# Gets Offline Translator (its official release) and its Spanish files for the emulator check, so
# the link to it is tried for real:  python3 translator.py FOLDER
# The files to get, and where they go in that app's own folder, come from the list inside its APK.
# They're kept between runs (the workflow's cache), to go easy on the project's server.

import gzip
import json
import pathlib
import sys
import urllib.request
import zipfile

VERSION = '0.9.0'
APK = f'https://github.com/DavidVentura/offline-translator/releases/download/v{VERSION}/translator-arm64-{VERSION}.apk'
PACKS = ('translate-es-en', 'translate-en-es')


def get(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'la-langua-ci'})
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def main(folder):
    out = pathlib.Path(folder)
    out.mkdir(parents=True, exist_ok=True)
    apk = out / 'translator.apk'
    if not apk.exists():
        apk.write_bytes(get(APK))
    with zipfile.ZipFile(apk) as z:
        name = sorted(n for n in z.namelist() if n.startswith('assets/index_v'))[-1]
        index = json.loads(z.read(name))
    for pack in PACKS:
        for f in index['packs'][pack]['files']:
            path = out / 'files' / f['installPath']
            if path.exists() and path.stat().st_size == f['sizeBytes']:
                continue
            data = get(f['url'])
            if f['url'].endswith('.gz') and data[:2] == b'\x1f\x8b':
                data = gzip.decompress(data)
            if len(data) != f['sizeBytes']:
                raise SystemExit(f"{f['name']}: {len(data)} bytes, expected {f['sizeBytes']}")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            print(f['installPath'], len(data))
    print('ready:', apk)


if __name__ == '__main__':
    main(sys.argv[1])
