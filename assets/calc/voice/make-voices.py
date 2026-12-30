"""Records the Show me narration in five neural voices (Kokoro), one folder per voice.

  pip install kokoro-onnx soundfile            (and ffmpeg on the PATH)
  # model files, ~350 MB, from https://github.com/thewh1teagle/kokoro-onnx/releases (model-files-v1.0):
  #   kokoro-v1.0.onnx  voices-v1.0.bin   -> put them next to this script, or pass --models DIR
  python3 make-voices.py

Reads lines.txt (one spoken line per demo step) and writes <voice>/01.m4a, 02.m4a, …
The app picks one of the voices at random for each run (VOICES in app.js).
"""
import argparse, os, subprocess, tempfile
import soundfile as sf
from kokoro_onnx import Kokoro

here = os.path.dirname(os.path.abspath(__file__))
ap = argparse.ArgumentParser()
ap.add_argument('--models', default=here)
ap.add_argument('--speed', type=float, default=0.97)
args = ap.parse_args()

k = Kokoro(os.path.join(args.models, 'kokoro-v1.0.onnx'), os.path.join(args.models, 'voices-v1.0.bin'))
VOICES = {
    'xiaobei': 'zf_xiaobei',
    'xiaoni': 'zf_xiaoni',
    'xiaoxiao': 'zf_xiaoxiao',
    'xiaoyi': 'zf_xiaoyi',
    'xiaoyi-heart': 0.6 * k.get_voice_style('zf_xiaoyi') + 0.4 * k.get_voice_style('af_heart'),
}
# spoken text only: pronunciation help
FIX = {'RPN': 'R. P. N.', 'd-one': 'dee one', 'Black-Scholes': 'Black Scholes'}

lines = [l.strip() for l in open(os.path.join(here, 'lines.txt'), encoding='utf-8') if l.strip()]
for name, v in VOICES.items():
    out = os.path.join(here, name); os.makedirs(out, exist_ok=True)
    total = 0
    for i, line in enumerate(lines, 1):
        for a, b in FIX.items(): line = line.replace(a, b)
        samples, sr = k.create(line, voice=v, speed=args.speed, lang='en-us')
        total += len(samples) / sr
        with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as t: wav = t.name
        sf.write(wav, samples, sr)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', wav, '-af', 'afade=t=in:d=0.02',
                        '-c:a', 'aac', '-b:a', '80k', os.path.join(out, f'{i:02d}.m4a')], check=True)
        os.remove(wav)
    print(f'{name:14s} {len(lines)} clips, {total:.0f}s')
