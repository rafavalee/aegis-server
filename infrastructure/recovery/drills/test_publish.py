import json,tempfile,unittest
from unittest.mock import patch
from pathlib import Path
import publish

class Drill(unittest.TestCase):
    def test_timer_only(self):
        with patch.object(publish,'unit',side_effect=[dict(LoadState='loaded',ActiveState='active'),dict(Result='success',ExecMainExitTimestampMonotonic='0')]):
            self.assertEqual(publish.schedule(),(True,'unknown'))
    def test_success(self):
        with patch.object(publish,'unit',side_effect=[{},dict(Result='success',ExecMainExitTimestampMonotonic='456')]):
            self.assertEqual(publish.schedule(),(None,'passed'))
    def test_private(self):
        with tempfile.TemporaryDirectory() as root:
            p=Path(root)/'20261221T224201Z-db77ab61.json'
            p.write_text(json.dumps(dict(schema=1,scope='same-host-isolated',startedAt='2026-12-21T22:42:01+00:00',result='passed',elapsedSeconds=55.12,tests=dict(nextcloud=dict(stage='private',result='passed',elapsedSeconds=44.53,ageSecondsAtStart=1560),cherie=dict(result='private')))))
            rows=publish.history(Path(root))
            self.assertEqual(rows[0]['tests'][0]['age'],1560)
            self.assertNotIn('private',str(rows))
            p.write_text('broken')
            self.assertEqual(publish.history(Path(root)),[None])
