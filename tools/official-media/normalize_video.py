"""Offline reference processor; never expose to untrusted callers without isolated, bounded runtime.
No moderation verdict, storage, publication, network service or deployment is provided.
"""
import hashlib
import json
import math
from pathlib import Path
import resource
import subprocess
import sys
import tempfile

MAX_BYTES = 5 * 1024 * 1024
MAX_SECONDS = 10


def run(args, timeout=30):
    def limits():
        resource.setrlimit(resource.RLIMIT_FSIZE, (MAX_BYTES + 1, MAX_BYTES + 1))
        resource.setrlimit(resource.RLIMIT_CPU, (timeout, timeout + 1))
    return subprocess.run(args, check=True, timeout=timeout, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, stdin=subprocess.DEVNULL, preexec_fn=limits).stdout


def probe(path):
    info = json.loads(run(['ffprobe', '-v', 'error', '-protocol_whitelist', 'file,pipe', '-f', 'mov',
                           '-show_entries', 'format=duration:stream=codec_type,duration,width,height,avg_frame_rate',
                           '-of', 'json', str(path)]))
    streams = info['streams']
    video = [s for s in streams if s['codec_type'] == 'video']
    audio = [s for s in streams if s['codec_type'] == 'audio']
    if len(video) != 1 or len(audio) > 1 or len(streams) != len(video) + len(audio):
        raise ValueError('unsupported stream layout')
    durations = [float(info['format']['duration'])] + [float(s['duration']) for s in streams]
    if any(not math.isfinite(d) or d <= 0 or d > MAX_SECONDS for d in durations):
        raise ValueError('invalid or excessive duration')
    v = video[0]
    numerator, denominator = map(int, v['avg_frame_rate'].split('/'))
    if not (0 < v['width'] <= 1920 and 0 < v['height'] <= 1920 and denominator > 0 and 0 < numerator / denominator <= 60):
        raise ValueError('unsupported video dimensions or frame rate')
    return max(durations)


def normalize(source, target):
    source, target = Path(source).resolve(), Path(target).resolve()
    if not source.is_file() or not 0 < source.stat().st_size <= MAX_BYTES or target.exists():
        raise ValueError('invalid input or output already exists')
    original = source.read_bytes()
    if len(original) > MAX_BYTES or len(original) < 12 or original[4:8] != b'ftyp':
        raise ValueError('MP4 required')
    with tempfile.TemporaryDirectory() as tmp:
        input_file, output_file = Path(tmp) / 'input.mp4', Path(tmp) / 'output.mp4'
        input_file.write_bytes(original)
        probe(input_file)
        run(['ffmpeg', '-nostdin', '-hide_banner', '-v', 'error', '-xerror', '-err_detect', 'explode',
             '-protocol_whitelist', 'file,pipe', '-f', 'mov', '-i', str(input_file),
             '-map', '0:v:0', '-map', '0:a:0?', '-map_metadata', '-1', '-map_chapters', '-1',
             '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-bf', '0', '-threads', '2',
             '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:a', 'aac', '-b:a', '96k',
             '-movflags', '+faststart', '-use_editlist', '0', '-f', 'mp4', str(output_file)])
        duration = probe(output_file)
        if not 0 < output_file.stat().st_size <= MAX_BYTES:
            raise ValueError('normalized output exceeds technical limit')
        data = output_file.read_bytes()
        with target.open('xb') as handle:
            handle.write(data)
        return {'inputSha256': hashlib.sha256(original).hexdigest(), 'outputSha256': hashlib.sha256(data).hexdigest(),
                'durationMs': math.ceil(duration * 1000), 'byteSize': len(data), 'contentType': 'video/mp4',
                'moderation': 'NOT_EVALUATED', 'readyForPublication': False}


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit('usage: normalize_video.py input.mp4 output.mp4')
    try:
        print(json.dumps(normalize(sys.argv[1], sys.argv[2])))
    except (ValueError, KeyError, OSError, subprocess.SubprocessError):
        raise SystemExit('video normalization refused')
