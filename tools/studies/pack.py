"""Pack validated WGSL into independently compressed records for random access."""

from pathlib import Path
import json
import re
import zlib

dest = Path(__file__).resolve().parents[2] / "lib/studies"
index = json.loads(Path("index.json").read_text())
assert len(index) == 1000
catalog = {}
with (dest / "shaders.bin").open("wb") as archive:
    for key, (title, preview, source) in sorted(index.items()):
        code = Path("src", key + ".frag.wgsl").read_text()
        code = re.sub(r"\nfn main\(\) \{[\s\S]*?\n\}", "", code)
        # glslang lowers parameters to pointers. Keep the public ABI identical.
        pointer_fn = re.search(r"fn (studyRun_\w+)\(", code)
        if pointer_fn:
            code += (
                """
fn studyRun(px:vec2f, res:vec2f, timing:vec4f, modes:vec2f) -> vec4f {
    var a = px; var b = res; var c = timing; var d = modes;
    return """
                + pointer_fn[1]
                + """(&a, &b, &c, &d);
}
"""
            )
        assert "fn studyRun(" in code
        data = zlib.compress(code.encode(), 9)
        catalog[key] = dict(
            title=title,
            source=source,
            preview=preview,
            offset=archive.tell(),
            length=len(data),
        )
        archive.write(data)
(dest / "catalog.json").write_text(
    json.dumps(catalog, ensure_ascii=False, indent=2) + "\n"
)
