import json, subprocess, unittest
from pathlib import Path

import check

ROOT = Path(__file__).resolve().parents[2]
COMPONENTS = json.loads(Path(__file__).with_name('components.json').read_text())
GOOD = dict(system='debian 13', machine='x86_64', memory=7.6, disk=300, host='aegis-server', uid=1000, gid=1000, user='aegis', clock=True, python=(3, 13))


class Fake(check.Host):
    def __init__(self, have=(), facts=None, running=()):
        self.have, self.f, self.running = set(have), {**GOOD, **(facts or {})}, running

    command = lambda self, n: n in self.have
    exists = lambda self, p, root=False: p in self.have
    unit = lambda self, n, state='active': n in self.have
    containers = lambda self: self.running
    facts = lambda self: self.f


def everything(*ids):
    out = set()
    for c in COMPONENTS:
        if not ids or c['id'] in ids:
            for k in ('commands', 'files', 'secrets', 'units'):
                out |= {x.split('|')[0] for x in c.get(k, [])}
    return out


class Manifest(unittest.TestCase):
    def test_every_source_exists_and_order_is_possible(self):
        for c in COMPONENTS:
            for s in c.get('sources', []):
                self.assertTrue((ROOT / s).exists(), s)
        position = {c['id']: i for i, c in enumerate(check.ordered(COMPONENTS))}
        self.assertTrue(all(position[a] < position[c['id']] for c in COMPONENTS for a in c['after']))
        self.assertEqual(len(position), len(COMPONENTS))
        with self.assertRaises(ValueError):
            check.ordered([dict(id='a', after=['b']), dict(id='b', after=['a'])])

    def test_every_unit_in_the_repository_belongs_to_a_component(self):
        # O piloto antigo do Portainer está desativado de propósito.
        listed = {Path(s).name for c in COMPONENTS for s in c.get('sources', [])}
        units = {p.name for p in ROOT.rglob('*.service')} | {p.name for p in ROOT.rglob('*.timer')}
        self.assertEqual({u for u in units if not u.startswith('aegis-portainer')} - listed, set())

    def test_a_required_component_never_depends_on_an_optional_one(self):
        optional = {c['id'] for c in COMPONENTS if c.get('optional')}
        self.assertFalse([c['id'] for c in COMPONENTS if not c.get('optional') and set(c['after']) & optional])


class Report(unittest.TestCase):
    def test_empty_debian_gets_the_first_step(self):
        text, code = check.report(Fake())
        self.assertEqual(code, 1)
        self.assertIn('Passo seguinte: Debian base', text)
        self.assertIn('rever  SSH', text)

    def test_the_next_step_follows_what_is_installed(self):
        text, _ = check.report(Fake(everything('debian', 'docker', 'tailscale', 'cli'), running=['pihole-pihole-1']))
        self.assertIn('Passo seguinte: Dashboard\n  aegis init', text)

    def test_complete_host_and_optional_gaps(self):
        required = [c['id'] for c in COMPONENTS if not c.get('optional')]
        text, code = check.report(Fake(everything(*required), running=['pihole-1', 'aegis-release-1']))
        self.assertEqual(code, 0)
        self.assertIn('opção  Atmosphere', text)
        self.assertNotIn('Lacuna', text)
        self.assertIn('Lacuna: Depois da instalação', check.report(Fake(everything(*required), running=['pihole-1', 'aegis-release-1']), True)[0])

    def test_wrong_identity_blocks_and_hardware_only_warns(self):
        self.assertIn('set-hostname', check.report(Fake(facts=dict(host='debian')))[0])
        self.assertEqual({s for s, _ in check.base({**GOOD, 'uid': 1001})}, {'OK', 'FALTA'})
        self.assertEqual({s for s, _ in check.base({**GOOD, 'memory': 2, 'disk': 5, 'clock': False})}, {'OK', 'AVISO'})

    def test_either_name_of_the_same_file_is_enough(self):
        probes = next(c for c in COMPONENTS if c['id'] == 'probes')
        old = [f.split('|')[1] for f in probes['files']]
        self.assertEqual(check.inspect(probes, Fake(probes['units'] + old), []), ([], []))
        self.assertEqual(check.inspect(probes, Fake(probes['units']), [])[0][0], '/usr/local/libexec/aegis/probe-mariadb.sh')

    def test_no_docker_access_is_unknown_not_missing(self):
        text, _ = check.report(Fake(everything('debian', 'docker'), running=None))
        self.assertIn('AVISO  Pi-hole: por confirmar container pihole', text)

    def test_it_only_reads(self):
        source = Path(check.__file__).read_text()
        for word in ('write_text', "'w'", 'unlink', 'install -', 'os.replace', 'mkdir'):
            self.assertNotIn(word, source)

    def test_scripts_parse(self):
        for script in Path(__file__).parent.glob('*.sh'):
            subprocess.run(['bash', '-n', str(script)], check=True)


if __name__ == '__main__':
    unittest.main()
