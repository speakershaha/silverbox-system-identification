"""Offline integration checks. The workflow never needs the measured archive."""
from pathlib import Path
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parent


class OfflineCLI(unittest.TestCase):
    def check(self, code, marker, *args, payload=b''):
        result = subprocess.run(
            [sys.executable, '-ISB', str(ROOT / 'run.py'), *args],
            input=payload, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=45,
        )
        out = result.stdout.decode('utf-8', errors='replace')
        self.assertEqual(result.returncode, code, out)
        self.assertIn(marker, out)
        self.assertNotIn('PASS MEASURED', out)
        return out

    def test_no_data_is_skip(self):
        out = self.check(77, 'SKIP MEASURED', '--gain', '1.2')
        self.assertIn('PASS SYNTHETIC', out)

    def test_explicit_synthetic(self):
        self.check(0, 'MEASURED NOT REQUESTED', '--synthetic-only')
        self.check(0, 'PASS SYNTHETIC', '--synthetic-only', '--gain', '0.6')

    def test_fault_is_caught(self):
        out = self.check(1, 'output leakage', '--fault')
        self.assertNotIn('PASS SYNTHETIC', out)

    def test_invalid_input(self):
        self.check(2, 'gain must be', '--gain', 'nan')
        self.check(2, 'gain must be', '--gain', '1.21')
        self.check(2, 'not allowed', '--synthetic-only', '--data', '-')
        self.check(1, 'FileNotFoundError', '--data', str(ROOT / 'absent' / 'missing.zip'))
        self.check(1, 'SHA-256', '--data', '-', payload=b'not a zip')
        self.check(1, 'SHA-256', '--data', '-', payload=bytes(5_793_999))

    def test_file_errors_do_not_echo_paths(self):
        missing = str(ROOT / 'path-marker-815' / 'unexpected.zip')
        for code, marker, args in [
            (1, 'FileNotFoundError', ['--data', missing]),
            (1, 'input or runtime unavailable', ['--data', str(ROOT)]),
            (1, 'SHA-256', ['--data', str(ROOT / 'README.md')]),
            (2, 'invalid arguments', ['--data', missing, missing]),
            (2, 'invalid arguments', ['--gain', missing]),
            (2, 'invalid arguments', ['--unknown-option', missing]),
        ]:
            out = self.check(code, marker, *args)
            if code == 1:
                self.assertIn('Do not upload', out)
            for token in (str(ROOT), ROOT.as_posix(), 'path-marker-815', 'unexpected.zip',
                          'README.md', 'Traceback'):
                self.assertNotIn(token, out)

    def test_numerics_and_figure(self):
        for args in [['test.cjs'], ['src/chart.cjs', '--check']]:
            subprocess.run(['node', *args], cwd=ROOT, timeout=45, check=True)


if __name__ == '__main__':
    unittest.main(verbosity=2)
