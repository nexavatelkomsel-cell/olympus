#!/usr/bin/env python3
"""Publish a validated static snapshot, never a workspace or live server."""
import argparse
import json
import os
from pathlib import Path
import re
import shutil
import uuid

ASSETS = {'.html', '.css', '.js', '.mjs', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.ico', '.woff', '.woff2', '.ttf', '.mp3', '.mp4', '.ogg', '.wav'}
ROOT = Path('/opt/data/workspace/projects')
TARGET = Path('/opt/ruang/publications')


def publish(project, directory, slug, root=ROOT, target=TARGET):
    root, project, target = Path(root).resolve(), Path(project).resolve(), Path(target)
    if project.parent != root or not re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?', slug):
        raise ValueError('Run from a direct project directory; slug must be DNS-safe')
    # ponytail: static site/dist only, no backend proxy or arbitrary workspace directory.
    if directory not in ('site', 'dist'):
        raise ValueError('Publish only site or dist; put public output there, never source/secrets')
    source = project / directory
    if source.is_symlink() or not source.is_dir() or source.resolve().parent != project:
        raise ValueError('Output directory must be a real project child')
    files = []
    size = 0
    for file in source.rglob('*'):
        relative = file.relative_to(source)
        if file.is_symlink() or any(part.startswith('.') for part in relative.parts):
            raise ValueError(f'Hidden file or symlink refused: {relative}')
        if file.is_dir():
            continue
        if relative.as_posix() in ('preview.json', 'preview.log'):
            continue  # local runner metadata, never published
        if not file.is_file() or file.suffix.lower() not in ASSETS:
            raise ValueError(f'Non-public asset refused: {relative}')
        size += file.stat().st_size
        files.append(relative)
        if size > 100 * 1024 * 1024 or len(files) > 5000:
            raise ValueError('Static publication exceeds 100 MiB / 5000 files')
    if Path('index.html') not in files:
        raise ValueError('Output must contain index.html')
    revision = str(uuid.uuid4())
    snapshot = target / 'revisions' / revision
    snapshot.mkdir(parents=True, mode=0o755)
    temporary = target / f'.{slug}-{revision}.json'
    try:
        for relative in files:
            destination = snapshot / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            # Recheck at copy boundary; don't follow substituted symlinks.
            source_file = source / relative
            if source_file.resolve() != source_file or source_file.is_symlink():
                raise ValueError('Output changed during publication')
            fd = os.open(source_file, os.O_RDONLY | os.O_NOFOLLOW)
            with os.fdopen(fd, 'rb') as incoming, destination.open('wb') as outgoing:
                shutil.copyfileobj(incoming, outgoing)
        record = {'revision': revision, 'project': project.name, 'directory': directory,
                  'public_url': f'https://olympus.mopd.io/sites/{slug}/'}
        temporary.write_text(json.dumps(record) + '\n')
        temporary.replace(target / f'{slug}.json')
        return record
    except BaseException:
        shutil.rmtree(snapshot)
        temporary.unlink(missing_ok=True)
        raise


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', choices=['site', 'dist'])
    parser.add_argument('--slug', help='default: current project directory name')
    args = parser.parse_args()
    try:
        print(json.dumps(publish(Path.cwd(), args.directory, args.slug or Path.cwd().name)))
    except (ValueError, OSError) as error:
        parser.exit(1, f'Publication refused: {error}\n')
