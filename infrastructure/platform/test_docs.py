import re, unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


class Docs(unittest.TestCase):
    def test_every_api_route_is_documented(self):
        text = (ROOT / 'docs/API.md').read_text()
        for name in ('server', 'device', 'vault', 'auth'):
            for method, route in re.findall(r"app\.(get|post|put)\('(/api/[^']+)'", (ROOT / f'dashboard/dashboard/{name}.mjs').read_text()):
                fixed = route.split('/:')[0]
                self.assertIn(fixed, text, route)

    def test_local_links_lead_somewhere(self):
        pages = [*ROOT.glob('*.md'), *ROOT.glob('docs/*.md'), *ROOT.glob('demo/*.md'), *ROOT.glob('infrastructure/**/*.md')]
        self.assertGreater(len(pages), 20)
        for page in pages:
            for link in re.findall(r'\]\((?!https?:|#|mailto:)([^)#\s]+)', page.read_text()):
                self.assertTrue((page.parent / link).exists(), f'{page.relative_to(ROOT)}: {link}')


if __name__ == '__main__':
    unittest.main()
