"""Run inside the existing Hermes container. Copy only model connection, never channels/history."""
from pathlib import Path
import os
import yaml
from dotenv import dotenv_values

source = Path(os.environ.get('HERMES_HOME', '/opt/data'))
config = yaml.safe_load((source / 'config.yaml').read_text())
model = dict(config.get('model') or {})
allowed = {'provider', 'default', 'base_url', 'api_key'}
model = {k: v for k, v in model.items() if k in allowed}
if model.get('provider') != 'custom':
    raise SystemExit('Expected existing custom 9router provider; refusing unrelated credentials')
values = dotenv_values(source / '.env')
key = model.pop('api_key', None)
# Hermes config may reference an environment variable instead of containing the credential.
if key and str(key) in values:
    key = values[str(key)]
if key and str(key).startswith('${') and str(key).endswith('}'):
    key = values.get(str(key)[2:-1])
if key and str(key).startswith('env:'):
    key = values.get(str(key)[4:])
key = key or values.get('HERMES_CUSTOM_9ROUTER_NEXAVA_ID_API_KEY') or values.get('OPENAI_API_KEY') or values.get('CUSTOM_API_KEY') or os.environ.get('OPENAI_API_KEY')
if key and str(key).startswith('$'):
    key = values.get(str(key)[1:]) or values.get('HERMES_CUSTOM_9ROUTER_NEXAVA_ID_API_KEY')
if not key:
    raise SystemExit('No custom provider API key found; request a new 9router key')
if '9router' not in str(model.get('base_url', '')):
    raise SystemExit('Provider is not 9router')
out = Path('/tmp/virtual-office-provider')
out.mkdir(mode=0o700, exist_ok=True)
model['key_env'] = 'HERMES_CUSTOM_9ROUTER_NEXAVA_ID_API_KEY'
(out / 'config.yaml').write_text(yaml.safe_dump({'model': model}))
(out / '.env').write_text('HERMES_CUSTOM_9ROUTER_NEXAVA_ID_API_KEY=' + str(key) + '\n')
for file in out.iterdir():
    file.chmod(0o600)
print('Provider configuration prepared; credentials not displayed')
