import time
import unittest
from unittest.mock import patch
import recovery as r


class Previous(unittest.TestCase):
    def setUp(self):
        self.end = 1797735629
        self.now = self.end + 14 * 3600
        self.event = dict(_PID="1", UNIT="aegis-cherie-backup.service", _BOOT_ID="a"*32,
                          MESSAGE_ID="39f53479d3a045ac8e11786248231fbf", JOB_TYPE="start",
                          JOB_RESULT="done", __REALTIME_TIMESTAMP="1797735629881572")
        self.archive = dict(verified=True, published=self.end-1)
        self.rows = [dict(at=self.end-4, full=True)]

    def check(self, *prefix):
        return r.previous_success([*prefix, self.event], "b"*32, self.archive, self.rows, self.now)

    def test_dec20(self):
        self.assertEqual(self.check(dict(self.event, MESSAGE_ID=r.ACCOUNTING, JOB_TYPE=None,
                                         JOB_RESULT=None, __REALTIME_TIMESTAMP="1797735629881985")), self.end)

    def test_later_attempt(self):
        for result in ["failed", "timeout", None]:
            self.assertIsNone(self.check(dict(self.event, JOB_RESULT=result)))

    def test_current_boot(self):
        self.assertIsNone(self.check(dict(self.event, _BOOT_ID="b"*32)))

    def test_other_unit(self):
        self.assertIsNone(self.check(dict(self.event, UNIT="other.service")))

    def test_integrity(self):
        self.archive["verified"] = False
        self.assertIsNone(self.check())

    def test_snapshot(self):
        self.rows[0]["at"] += 12
        self.assertIsNone(self.check())

    def test_next_deadline(self):
        self.now = self.end + 86400 + 901
        self.assertIsNone(self.check())

    def test_unavailable(self):
        with patch.object(r.subprocess, "check_output", side_effect=OSError):
            self.assertIsNone(r.journal_success(self.archive,self.rows))

    def test_failure_wins(self):
        state=dict(ActiveState="failed",Result="exit-code",ExecMainExitTimestampMonotonic="0")
        with patch.object(r,"unit",return_value=state), patch.object(r,"run",return_value="[]"), \
                patch.object(r,"inspect_export",return_value=self.archive), patch.object(r,"journal_success") as old:
            self.assertEqual(r.collect()["result"],"failed")
            old.assert_not_called()
