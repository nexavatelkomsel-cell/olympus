#!/usr/bin/env python3
"""Container-local preview runner; no shell, ports limited to localhost-forwarded range."""
import argparse
import json
import os
from pathlib import Path
import signal
import socket
import subprocess
import time
import urllib.request

parser = argparse.ArgumentParser()
sub = parser.add_subparsers(dest='action', required=True)
sub.add_parser('list')
sub.add_parser('restore', help='restart every recorded healthy preview (run at container start)')
sub.add_parser('stop', help='stop the preview of the current project directory')
start = sub.add_parser('start')
start.add_argument('port', type=int, choices=range(4100, 4200))
start.add_argument('command', nargs=argparse.REMAINDER)
args = parser.parse_args()
root = Path('/opt/data/workspace/projects').resolve()
domain = os.environ.get('RUANG_PUBLIC_DOMAIN')


def run(cwd, port, command):
    with socket.socket() as sock:
        # Same as real servers: a just-stopped preview leaves TIME_WAIT sockets, which must not block a restart.
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(('0.0.0.0', port))
    with (cwd / 'preview.log').open('ab') as log:
        process = subprocess.Popen(command, cwd=cwd, env={**os.environ, 'PORT': str(port), 'HOST': '0.0.0.0'}, stdout=log, stderr=log, start_new_session=True)
    url = f'http://127.0.0.1:{port}'
    healthy = False
    for _ in range(30):
        if process.poll() is not None:
            break
        try:
            with urllib.request.urlopen(url, timeout=1) as response:
                healthy = response.status < 400
            if healthy:
                break
        except (OSError, urllib.error.URLError):
            time.sleep(1)
    record = dict(pid=process.pid, port=port, url=url, workspace=str(cwd), command=command, healthy=healthy)
    if domain:
        record['public_url'] = f'https://{cwd.name}.{domain}'
    if healthy:
        (cwd / 'preview.json').write_text(json.dumps(record, indent=2))
    elif process.poll() is None:
        process.terminate()
    return record


if args.action == 'list':
    for file in root.glob('*/preview.json'):
        print(file.read_text())
elif args.action == 'restore':
    for file in root.glob('*/preview.json'):
        try:
            saved = json.loads(file.read_text())
            print(json.dumps(run(file.parent, int(saved['port']), saved['command'])), flush=True)
        except Exception as error:  # one broken project must not block the others
            print(f'{file.parent.name}: restore failed: {error}', flush=True)
else:
    cwd = Path.cwd().resolve()
    if cwd == root or not cwd.is_relative_to(root):
        parser.error('Run from a project directory inside /opt/data/workspace/projects')
    if args.action == 'stop':
        record = cwd / 'preview.json'
        if record.exists():
            try:
                pid = int(json.loads(record.read_text())['pid'])
                os.killpg(pid, signal.SIGTERM)
                for _ in range(50):  # free the port before a following start binds it
                    os.kill(pid, 0)
                    time.sleep(0.1)
            except (ProcessLookupError, PermissionError, KeyError, ValueError):
                pass  # already gone
            record.unlink()
        print('stopped')
        raise SystemExit
    command = args.command[1:] if args.command[:1] == ['--'] else args.command
    if not command:
        parser.error('A preview command is required')
    record = run(cwd, args.port, command)
    print(json.dumps(record))
    if not record['healthy']:
        raise SystemExit('HTTP health failed; preview stopped; inspect preview.log')
