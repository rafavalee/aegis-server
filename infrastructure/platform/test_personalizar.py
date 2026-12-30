import re, shutil, tempfile, unittest
from pathlib import Path
import personalizar as p


class Names(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for f in p.FILES:
            (self.root / f).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(p.ROOT / f, self.root / f)

    def test_every_collector_agrees_with_the_dashboard(self):
        sites, boxes = p.current()
        self.assertEqual((len(sites), len(boxes)), (3, 3))
        for f in ('dashboard/edge.py', 'dashboard/perimeter.py', 'infrastructure/notifications/notify.py'):
            found = re.search(r'^HOSTS *= *\(([^)]*)\)', (p.ROOT / f).read_text(), re.M)[1]
            self.assertEqual(re.findall(r"'([^']+)'", found), sites, f)

    def test_change_touches_every_file_and_can_be_undone(self):
        before = {f: (self.root / f).read_text() for f in p.FILES}
        sites, boxes = p.current(self.root)
        new = ['a.test.example', 'b.test.example', 'c.test.example']
        p.change(new, ['a-web', 'b.web', 'c'], self.root)
        self.assertEqual(p.current(self.root)[0], new)
        for f in p.FILES:
            text = (self.root / f).read_text()
            self.assertNotEqual(text, before[f])
            self.assertFalse([s for s in sites if "'" + s + "'" in text], f)
        self.assertIn(r'/^b\.web/', (self.root / p.SITE).read_text())
        p.change(sites, boxes, self.root)
        self.assertEqual({f: (self.root / f).read_text() for f in p.FILES}, before)

    def test_swapping_two_names_does_not_mix_them(self):
        a, b, c = p.current(self.root)[0]
        p.change([b, a, c], None, self.root)
        self.assertEqual(p.current(self.root)[0], [b, a, c])

    def test_bad_names_change_nothing(self):
        before = (self.root / p.SITE).read_text()
        for bad in (['a.pt', 'a.pt', 'b.pt'], ['https://a.pt', 'b.pt', 'c.pt'], ["a'.pt", 'b.pt', 'c.pt'], ['a.pt', 'b.pt']):
            with self.assertRaises(ValueError):
                p.change(bad, None, self.root)
        (self.root / 'dashboard/edge.py').write_text('HOSTS=()')
        with self.assertRaises(ValueError):
            p.change(['a.pt', 'b.pt', 'c.pt'], None, self.root)
        self.assertEqual((self.root / p.SITE).read_text(), before)


if __name__ == '__main__':
    unittest.main()
