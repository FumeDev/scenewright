"""GPU & FFmpeg integration checks for resumable output and visual review."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sw = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else root / 'target/release/sw'


def run(*args):
    p = subprocess.run([sw, *args], cwd=work, capture_output=True, text=True)
    assert not p.returncode, (args, p.stdout[-500:], p.stderr[-1000:])
    return p


def decoded_hash():
    return subprocess.check_output(
        ['ffmpeg', '-v', 'error', '-xerror', '-i', 'movie.mp4', '-f', 'hash', '-'],
        cwd=work, text=True
    )


with tempfile.TemporaryDirectory() as d:
    work = Path(d)
    script = work / 'test.ts'
    script.write_text('''import {video, image, wgsl} from "scenewright";
export default video({size:[192,108], duration:2, fps:30}, () => image(wgsl`
fn image(uv:vec2f, t:f32) -> vec4f {
  let f = round(t * 30.0);
  return vec4f(vec3f(select(0.04 + uv.x * 0.16,0.9,f == 25.0)),1.0);
}`));''')
    report = json.loads(run('critique','test.ts','--all','--json','-o','all.png').stdout)
    assert report['coverage']['complete'] and report['coverage']['adjacentPairs'] == 59, report['coverage']
    assert any(d['code']=='flash-or-flicker' and d['frame']==25 for d in report['diagnostics']), report['diagnostics']
    preview = json.loads(run('preview','test.ts','--json','--probes','18','--at','0.8333','--budget','10s').stdout)
    assert (work/'preview.png').stat().st_size > 500
    assert 25 in preview['selected'] and not preview['coverage']['complete']
    args = ('render','test.ts','-o','movie.mp4','--checkpoint-frames','13','--keep-checkpoints')
    assert '0 frames reused' in run(*args).stderr
    first = decoded_hash()
    assert '60 frames reused' in run(*args).stderr
    parts = sorted((work/'movie.mp4.sw-resume').glob('f*.mp4'))
    assert len(parts) == 5
    parts[1].write_bytes(b'bad')
    parts[-1].unlink()
    assert '39 frames reused' in run(*args).stderr
    assert first == decoded_hash()
    script.write_text(script.read_text().replace('0.16','0.46'))
    assert '0 frames reused' in run(*args[:-1]).stderr
    assert first != decoded_hash() and not (work/'movie.mp4.sw-resume').exists()
    print('Temporal detection, adaptive sheet, resume, corruption repair, invalidation and cleanup passed.')

    # Restart an actual interrupted automatic export. A feedback texture must
    # advance from frame zero on resume, and audio must be muxed exactly once.
    import time
    import wave
    with wave.open(str(work / 'silence.wav'), 'wb') as w:
        w.setparams((1, 2, 48000, 0, 'NONE', 'not compressed'))
        w.writeframes(bytes(48000*2*8))
    script.write_text('''import {video, image, wgsl, audio} from "scenewright";
export default video({size:[192,108], duration:7.5, fps:29.97}, () => {
  audio("./silence.wav");
  return image(wgsl`
var before: texture_2d<f32>;
fn image(uv:vec2f, t:f32) -> vec4f {
  let b = sample(before,uv);
  return vec4f(b.r*.99 + uv.x*.006,uv.y*.2,t*.1,1.);
}`, {feedback:"before"});
});''')
    args = ('render','test.ts','-o','movie.mp4')
    previous = decoded_hash()
    with subprocess.Popen([sw,*args], cwd=work, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, text=True) as process:
        while process.poll() is None:
            if any((work/'movie.mp4.sw-resume').glob('*.ok')):
                process.terminate()
                break
            time.sleep(.005)
        stdout,stderr=process.communicate()
        assert process.returncode < 0, (stdout,stderr)
    assert decoded_hash() == previous, 'Interrupted render replaced the delivered video'
    result = run(*args)
    assert 'frames reused' in result.stderr and '· 0 frames reused' not in result.stderr, result.stderr
    resumed = decoded_hash()
    streams = json.loads(subprocess.check_output([
        'ffprobe','-v','error','-show_streams','-of','json','movie.mp4'
    ],cwd=work))['streams']
    assert sorted(s['codec_type'] for s in streams) == ['audio','video']
    assert all(abs(float(s['duration'])-7.5)<.05 for s in streams)
    run(*args)
    assert resumed == decoded_hash(), 'Restart changed the frame sequence or audio'
    print('Interrupted fractional-rate render recovered identical feedback video and audio.')
