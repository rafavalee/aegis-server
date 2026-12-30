import os, subprocess, tempfile, unittest
from pathlib import Path

SCRIPT = Path(__file__).with_name('dns') / 'container-dns.sh'
DOCKER = '''#!/bin/bash
if [[ $1 == inspect ]]; then [[ ${!#} == app ]] || exit 1; [[ -f $D/parado ]] || echo "$D/app"; exit; fi
echo "$*" >>"$D/feito"; [[ -f $D/teimoso ]] || echo '# ExtServers: [host(192.0.2.1)]' >"$D/app"
'''


class ContainerDns(unittest.TestCase):
    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.d = Path(t.name)
        (self.d / 'docker').write_text(DOCKER)
        (self.d / 'docker').chmod(0o755)
        self.host('nameserver 192.0.2.1\n')
        self.app('host(127.0.0.1) host(::1)')

    def host(self, text): (self.d / 'resolv').write_text(text)

    def app(self, servers): (self.d / 'app').write_text(f'nameserver 127.0.0.11\n# ExtServers: [{servers}]\n')

    def go(self, mode, name='app'):
        env = dict(PATH=f'{self.d}:/usr/bin:/bin', D=str(self.d), AEGIS_RESOLV=str(self.d / 'resolv'), AEGIS_WAIT='2')
        return subprocess.run(['bash', str(SCRIPT), mode, name], env=env, capture_output=True, text=True).returncode

    def restarted(self): return (self.d / 'feito').exists()

    def test_a_container_that_started_before_the_network_is_restarted_once(self):
        self.assertEqual(self.go('corrigir'), 0)
        self.assertEqual((self.d / 'feito').read_text(), 'restart app\n')
        self.assertEqual(self.go('corrigir'), 0)
        self.assertEqual((self.d / 'feito').read_text(), 'restart app\n')

    def test_looking_never_restarts(self):
        self.assertEqual(self.go('ver'), 1)
        self.assertFalse(self.restarted())

    def test_nothing_is_restarted_without_a_reason(self):
        self.app('host(192.0.2.1)')
        self.assertEqual(self.go('corrigir'), 0)
        self.app('host(127.0.0.1)')
        (self.d / 'parado').touch()
        self.assertEqual(self.go('corrigir'), 0)
        self.assertEqual(self.go('corrigir', 'outro'), 0)
        self.assertFalse(self.restarted())

    def test_it_waits_while_the_server_has_no_dns(self):
        for text in ('', 'nameserver 127.0.0.1\nnameserver ::1\n'):
            self.host(text)
            self.assertEqual(self.go('corrigir'), 1)
        self.assertFalse(self.restarted())

    def test_a_restart_that_does_not_help_is_a_failure(self):
        (self.d / 'teimoso').touch()
        self.assertEqual(self.go('corrigir'), 1)


if __name__ == '__main__':
    unittest.main()
