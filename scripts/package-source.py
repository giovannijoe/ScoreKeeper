#!/usr/bin/env python3
"""Package reviewed sources with fixed ZIP metadata; no external dependencies."""
from pathlib import Path
import hashlib
import zipfile

NAME = 'slowpitch-scorekeeper-v0.5'
root = Path(__file__).resolve().parents[1]
destination = root.parent / f'{NAME}.zip'
excluded = {'.git', 'node_modules', 'dist', '.vite', '__pycache__', 'coverage', '.cache', '.pytest_cache', '.mypy_cache', '.ruff_cache', 'caches', '.review-build', '.browser-profile', 'playwright-report', 'test-results', 'browser-evidence', 'secrets', '.secrets'}
secret_names = {'.npmrc', '.netrc', 'id_rsa', 'id_ed25519', 'credentials.json', 'credentials', 'secrets.json'}
files = sorted(p for p in root.rglob('*') if p.is_file() and not p.is_symlink() and not any(part in excluded for part in p.relative_to(root).parts)
               and p.name.lower() not in secret_names and not p.name.lower().endswith(('.log', '.pyc', '.tsbuildinfo', '.key', '.pem', '.p12', '.pfx', '.zip'))
               and not (p.name.lower() == '.env' or p.name.lower().startswith('.env.') and p.name.lower() != '.env.example'))
with zipfile.ZipFile(destination, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for path in files:
        info = zipfile.ZipInfo(f'{NAME}/' + path.relative_to(root).as_posix(), date_time=(1980, 1, 1, 0, 0, 0))
        info.create_system = 3
        info.external_attr = 0o100644 << 16
        info.compress_type = zipfile.ZIP_DEFLATED
        archive.writestr(info, path.read_bytes(), compresslevel=9)
print(f'{len(files)} source entries; SHA-256 {hashlib.sha256(destination.read_bytes()).hexdigest()}')
print(destination)
