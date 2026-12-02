import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

class PublicationTest(unittest.TestCase):
    def test_snapshot_url_and_secret_traversal_refusal(self):
        spec = importlib.util.spec_from_file_location('publish', Path(__file__).with_name('publish.py'))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / 'projects'
            project = root / 'birthday'
            site = project / 'site'
            site.mkdir(parents=True)
            (site / 'index.html').write_text('<h1>Birthday</h1>')
            (site / 'preview.json').write_text('PRIVATE')
            (site / 'preview.log').write_text('PRIVATE')
            target = Path(tmp) / 'published'
            result = module.publish(project, 'site', 'birthday', root, target)
            self.assertEqual(result['public_url'], 'https://olympus.mopd.io/sites/birthday/')
            record = json.loads((target / 'birthday.json').read_text())
            snapshot = target / 'revisions' / record['revision']
            self.assertEqual((snapshot / 'index.html').read_text(), '<h1>Birthday</h1>')
            self.assertFalse((snapshot / 'preview.json').exists())
            self.assertFalse((snapshot / 'preview.log').exists())
            for directory, slug in [('../site', 'birthday'), ('.', 'birthday'), ('site', '../bad')]:
                with self.assertRaises(ValueError): module.publish(project, directory, slug, root, target)
            for name in ['.env', 'auth.json', 'private.pem', 'source.ts']:
                bad = site / name
                bad.write_text('SECRET')
                with self.assertRaises(ValueError): module.publish(project, 'site', 'birthday', root, target)
                bad.unlink()
            (site / 'escape.html').symlink_to(project / 'secret.html')
            with self.assertRaises(ValueError): module.publish(project, 'site', 'birthday', root, target)
            self.assertEqual(json.loads((target / 'birthday.json').read_text()), record)

if __name__ == '__main__': unittest.main()
