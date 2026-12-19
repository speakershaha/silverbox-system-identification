"""Offline synthetic example and optional, explicitly requested Silverbox replay."""
import argparse
import hashlib
import io
from pathlib import Path
import struct
import subprocess
import sys
import zipfile

ARCHIVE_SIZE = 5_793_999
ARCHIVE_SHA = '2398dda503ac4c30f46c7a1ba09d8a8864d001cc71bbeb59f207a054cc592d8c'
MODEL_SHA = '9719f607aa4f41e33240597d88ede5fb77dc423c59eed89b3ed0a1037de0b32b'
WORKER = Path(__file__).resolve().parent / 'src' / 'worker.cjs'


class InputError(Exception):
    """Fixed messages that can safely be printed without a local file name."""


class SafeParser(argparse.ArgumentParser):
    def error(self, message):
        # argparse can quote bad values and extra positional file names.
        if 'not allowed with argument' in message:
            message = '--data is not allowed with --synthetic-only'
        elif message not in ('gain must be between 0.6 and 1.2', 'little-endian CPU required'):
            message = 'invalid arguments. See --help for usage.'
        super().error(message)


def channels(source):
    """Only accept the pinned release. Never extract files or execute MATLAB."""
    if source == '-':
        payload = sys.stdin.buffer.read(ARCHIVE_SIZE + 1)
    else:
        with open(source, 'rb') as stream:
            payload = stream.read(ARCHIVE_SIZE + 1)
    if len(payload) != ARCHIVE_SIZE or hashlib.sha256(payload).hexdigest() != ARCHIVE_SHA:
        raise InputError('wrong archive size or SHA-256')
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        mat = archive.read('SilverboxFiles/SNLS80mV.mat')

    if mat[:10] != b'MATLAB 5.0' or mat[126:128] != b'IM':
        raise InputError('expected little-endian MATLAB v5')
    signals = {}
    pos = 128
    while pos < len(mat):
        tag, size = struct.unpack_from('<II', mat, pos)
        if tag != 14 or pos + 8 + size > len(mat):
            raise InputError('bad matrix record')
        if size == 1048624:
            dims = struct.unpack_from('<IIII', mat, pos + 24)
            scalar = struct.unpack_from('<II', mat, pos + 48)
            name = mat[pos + 44:pos + 46]
            if dims != (5, 8, 1, 131072) or scalar != (9, 1048576) or name in signals:
                raise InputError('bad signal layout')
            signals[name] = memoryview(mat)[pos + 56:pos + 8 + size]
        pos += 8 + size
    if set(signals) != {b'V1', b'V2'}:
        raise InputError('missing input or output')
    return signals[b'V1'], signals[b'V2']


def worker(*args, data=b'', capture=False):
    result = subprocess.run(
        ['node', str(WORKER), *args], input=data, timeout=120,
        stdout=subprocess.PIPE if capture else None, stderr=subprocess.PIPE,
    )
    if result.returncode:
        # A missing local JS module can cause Node to print a full stack path.
        for reason in ('output leakage after warmup', 'validation fingerprint mismatch',
                       'replay fingerprint mismatch', 'unstable trajectory'):
            if reason.encode() in result.stderr:
                raise InputError(reason)
        raise InputError('numerical worker rejected run')
    return result.stdout


def measured(source):
    u, y = channels(source)

    def segment(start, end):
        return b''.join(v[start * 8:end * 8] for v in (u, y))

    dev = segment(40650, 92650) + segment(92650, 105712)
    parameters = worker('fit', data=dev, capture=True)
    if hashlib.sha256(parameters).hexdigest() != MODEL_SHA:
        raise InputError('fit fingerprint mismatch')
    print('PASS archive, validation and fitted-model fingerprints', flush=True)
    test = segment(105712, 127400) + segment(100, 40575)
    worker('evaluate', str(len(parameters)), data=parameters + test)


def main():
    cli = SafeParser(prog='run.py', description=__doc__, allow_abbrev=False)
    mode = cli.add_mutually_exclusive_group()
    mode.add_argument('--synthetic-only', action='store_true', help='request only the example')
    mode.add_argument('--data', metavar='ZIP', help='authorized ZIP or - for stdin. Keep logs local. Do not upload.')
    cli.add_argument('--gain', type=float, default=1.0, help='synthetic input scale, 0.6 to 1.2')
    cli.add_argument('--fault', action='store_true', help='inject output leakage in the example')
    args = cli.parse_args()
    if not 0.6 <= args.gain <= 1.2:
        cli.error('gain must be between 0.6 and 1.2')
    if sys.byteorder != 'little':
        cli.error('little-endian CPU required')
    worker('example', str(args.gain), 'fault' if args.fault else 'normal')
    if args.data is not None:
        print('LOCAL ONLY | Do not upload measured replay logs, output or data.', flush=True)
        measured(args.data)
        return 0
    if args.synthetic_only:
        print('MEASURED NOT REQUESTED')
        return 0
    print('SKIP MEASURED | no --data supplied')
    return 77


if __name__ == '__main__':
    try:
        sys.exit(main())
    except InputError as exc:
        print('FAIL:', exc, file=sys.stderr)
    except (OSError, subprocess.TimeoutExpired) as exc:
        print('FAIL: input or runtime unavailable:', type(exc).__name__, file=sys.stderr)
    except (ValueError, zipfile.BadZipFile, struct.error, KeyError):
        print('FAIL: unreadable archive or invalid signal layout', file=sys.stderr)
    sys.exit(1)
