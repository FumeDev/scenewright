"""Pack the Apple Silicon CLI. Use --working-tree to qualify uncommitted sources locally."""
import argparse, json, os, platform, re, shutil, subprocess, tempfile
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--working-tree", action="store_true", help="test local engine changes without a commit")
args = parser.parse_args()

base = Path(__file__).resolve().parent
root = base.parent
if (platform.system(), platform.machine()) != ('Darwin', 'arm64'):
    raise SystemExit('Build on an Apple Silicon Mac')
out = root / 'out'
out.mkdir(exist_ok=True)
source = out / 'npm-source'
source.mkdir(exist_ok=True)
def run(*args, cwd=source):
    return subprocess.check_output(args, cwd=cwd)

# Unpack into a fresh workspace, reusing only compiled dependencies.
with tempfile.TemporaryDirectory(dir=out) as tmp:
    src = Path(tmp)
    inputs = [
        'tools/sw_import.py', 'tools/sw_autorig.py', 'tools/sw_assets.py',
        'LICENSE', 'Cargo.toml', 'Cargo.lock', 'crates', 'lib', 'SW_AGENT_GUIDE.md', 'GUIDE.md',
        'examples/weave.ts', 'examples/probe.ts', 'examples/relations.ts', 'examples/gesture.ts', 'examples/cord.ts', 'examples/cinch.ts', 'examples/pleat.ts', 'examples/turning.ts', 'examples/relief.ts', 'examples/sitter.ts', 'examples/parade.ts', 'examples/decant.ts', 'examples/mosaic.ts', 'examples/caustic.ts', 'examples/studio-step.ts', 'examples/atrium.ts', 'examples/banner.ts', 'examples/flex.ts', 'examples/stride.ts', 'examples/thread.ts', 'examples/relay.ts', 'examples/flock.ts', 'examples/atelier.ts', 'examples/cape.ts', 'examples/handle.ts', 'examples/reeve.ts', 'examples/parcel.ts', 'examples/arcade.ts', 'examples/crank.ts', 'examples/swatch.ts', 'examples/hem.ts', 'examples/buoy.ts', 'examples/hold.ts', 'examples/strand.ts', 'examples/carve.ts', 'examples/fold.ts',
        'examples/first.ts', 'examples/agent-kit.ts', 'examples/author.ts', 'examples/scenes/direct.json',
        'examples/scenes/rig.ops.json', 'examples/scenes/mechanism.ops.ts', 'examples/scenes/chain.ops.ts',
        'examples/scenes/surfaces.ops.ts', 'examples/scenes/dominoes.ops.json', 'examples/scenes/motion.ops.ts',
        'examples/studies.ts', 'examples/study-grid.ts', 'examples/scenes/study-finish.ops.ts',
    ]
    if args.working_tree:
        # Keep the normal release path pinned to HEAD. Restrict development
        # builds to the same source directories and explicit example files.
        paths = run('git', 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', *inputs, cwd=root)
        for name in paths.decode().split('\0'):
            if not name or not (root/name).is_file():
                continue
            if not (root/name).resolve().is_relative_to(root):
                raise SystemExit(f'Input outside checkout: {name}')
            (src/name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(root/name, src/name)
    else:
        archive = run('git', 'archive', 'HEAD', *inputs, cwd=root)
        subprocess.run(['tar','-xf','-'], input=archive, cwd=src, check=True)
    main = src/'crates/sw/src/main.rs'
    # The npm launcher supplies SW_LIB. Omit the checkout-specific fallback.
    main.write_text(main.read_text().replace('Path::new(env!("CARGO_MANIFEST_DIR")).join("../../lib")','PathBuf::from("lib")'))
    os.environ.update(CARGO_TARGET_DIR=str(source/'target'), RUSTFLAGS=f'--remap-path-prefix={Path.home()}=/build')
    run('cargo','build','--locked','--release','-p','sw',cwd=src)
    metadata=json.loads(run('cargo','metadata','--locked','--filter-platform','aarch64-apple-darwin','--format-version','1',cwd=src))
    stage=src/'dist'
    stage.mkdir()
    shutil.copy2(src/'LICENSE',stage/'LICENSE')
    for name in ['cli.cjs','package.json','README.md']:
        shutil.copy2(base/name,stage/name)
    shutil.copytree(base/'skills',stage/'skills',ignore=shutil.ignore_patterns('references'))
    refs=stage/'skills/scenewright/references'
    refs.mkdir(exist_ok=True)
    shutil.copy2(src/'SW_AGENT_GUIDE.md',refs)
    shutil.copy2(src/'GUIDE.md',refs)
    # The native executable already embeds the compressed shaders and function table.
    shutil.copytree(src/'lib',stage/'lib',ignore=shutil.ignore_patterns('shaders.bin','functions.json'))
    shutil.copytree(src/'examples',stage/'examples')
    (stage/'native').mkdir()
    exe=stage/'native/sw'
    shutil.copy2(source/'target/release/sw',exe)
    if str(Path.home()).encode() in exe.read_bytes():
        raise SystemExit('Home path in binary')
    if run(str(exe),'--version').decode().strip() != 'sw '+json.loads((stage/'package.json').read_text())['version']:
        raise SystemExit('Version mismatch')
    notices={}
    for p in metadata['packages']:
        if not p['source']: continue
        d=Path(p['manifest_path']).parent
        files=sorted(f for f in d.iterdir() if f.is_file() and re.match('license|licence|copying|notice',f.name,re.I))
        if not files:
            name=p['repository'].split('github.com/')[-1].removesuffix('.git').replace('/','_')
            files=[base/'notices'/(name+'.txt')]
        if p['name']=='rquickjs-sys': files.append(d/'quickjs/LICENSE')
        body='\n'.join(f.read_text() for f in files)
        notices.setdefault(body,[]).append(p['name']+' '+p['version'])
    (stage/'THIRD_PARTY_NOTICES.txt').write_text('\n\n'.join(', '.join(names)+'\n\n'+body for body,names in notices.items()))
    print(run('npm','pack','--silent','--pack-destination',str(out),'--cache',str(out/'npm-cache'),cwd=stage).decode())
