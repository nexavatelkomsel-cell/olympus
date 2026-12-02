"""Run on VPS. Credentials never printed; tests real authenticated executor."""
from http.cookiejar import CookieJar
import json
from pathlib import Path
import re
import time
import urllib.request

base = 'http://127.0.0.1:3001'
code = re.search(r'ruang-[A-Z2-9-]+', Path('/srv/virtual-office/access-code.txt').read_text()).group()
client = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(CookieJar()))
def call(path, data=None):
    request = urllib.request.Request(base + path, data=json.dumps(data).encode() if data is not None else None, headers={'Content-Type': 'application/json', 'x-ruang-request': '1'})
    with client.open(request, timeout=20) as response:
        return json.load(response)
call('/api/access/unlock', {'code': code})
assert call('/api/projects')['enabled']
job = call('/api/projects', {'title': 'Smoke test Virtual Office', 'request': 'Hanya pemeriksaan koneksi, bukan project. Jangan tools, file atau task Kanban. Jawab VIRTUAL OFFICE OK dan sebutkan role tim. Tidak perlu rencana karena ini smoke test.'})
print('Authenticated submission accepted:', job['id'])
for _ in range(120):
    current = next(j for j in call('/api/projects')['jobs'] if j['id'] == job['id'])
    if current['status'] not in ('queued', 'running'):
        print('Executor status:', current['status'])
        print('PM response:', current['response'][-3000:])
        assert current['status'] == 'done', 'Executor failed'
        assert 'VIRTUAL OFFICE OK' in current['response'], 'Model did not return expected marker'
        break
    time.sleep(3)
else:
    raise SystemExit('Executor did not finish within 6 minutes')
