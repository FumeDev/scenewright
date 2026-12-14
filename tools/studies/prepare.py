import re
import json
from pathlib import Path

root = next(Path(".").glob("glsl-studies-*"))
readme = (root / "README.md").read_text()
rows = re.findall(r"\[!\[([^\]]+)\]\((https:[^)]+webp)\)\]\(([^)]+glsl)\)", readme)
rows += [
    (t, url, path)
    for path, url, t in re.findall(
        r'<a href="([^"]+glsl)"><img src="([^"]+webp)" width="288" alt="([^"]+)">',
        readme,
    )
]
print(len(rows))
Path("src").mkdir(exist_ok=True)
meta = {}
for title, url, path in rows:
    group, folder, name = path.split("/")
    key = name[:-5] if group == "showcases" else group + "-" + name[:2]
    s = (root / path).read_text()
    s = re.sub(r"//[^\n]*|/\*[\s\S]*?\*/", "", s)
    s = re.sub(r"#version[^\n]*|\bprecision\s+\w+\s+\w+\s*;", "", s)
    s = re.sub(r"uniform\s+(?:highp\s+)?sampler\w+[^;]+;", "", s)
    s = re.sub(r"\buniform\s+", "", s)
    s = re.sub(r"(?m)^\s*out\s+vec4\s+\w+\s*;", lambda m: "vec4 studyColor;", s)
    out = re.search(r"(?m)^\s*out\s+vec4\s+(\w+)\s*;", (root / path).read_text())[1]
    s = re.sub(r"\b" + out + r"\b", "studyColor", s).replace(
        "gl_FragCoord", "studyCoord"
    )
    s = re.sub(r"\bvoid\s+main\s*\(", "void studyMain(", s)
    pre = "#version 450\nvec4 studyCoord;\n"
    init = (
        "iTime=clock.x;iResolution=vec3(size,1.);iFrame=int(clock.y);iTimeDelta=clock.z;iFrameRate=1./clock.z;"
        if group == "showcases"
        else "uResolution=size;uTime=clock.x;"
    )
    for k, v in [
        ("uOpen", "clock.w"),
        ("uLoop", "1."),
        ("uCamMode", "int(mode.x)"),
        ("uLightMode", "int(mode.y)"),
    ]:
        if re.search(r"\b" + k + r"\b", s):
            init += k + "=" + v + ";"
    # Standalone variants use their procedural fallback when no texture is bound.
    s = re.sub(r"texture\(uReceiver,\s*uv\)", "vec4(0.)", s)
    if key == "example-salt-marsh":
        s = re.sub(
            r"return (?:texture|texelFetch)\(iChannel.*?;", "return vec4(0.);", s
        )
    if key.startswith(("fn-100-", "fn-265-")):
        s = re.sub(
            r"(?:float sampleSdfAtlas|float brickMajorantFetch)\(sampler2D[^}]+}", "", s
        )
        s = re.sub(r"if\(all\(equal\(textureSize\(iChannel0[^;]+;", "", s)
    if key.startswith(("fn-226-", "fn-263-", "fn-264-")):
        s = (
            s.replace("#undef texelFetch", "")
            .replace("sampler2D ", "int ")
            .replace("iChannel0", "0")
        )
    if key.startswith("fn-121-"):
        # Evaluate nearby sites directly instead of retaining the 256px seed buffer.
        s = re.sub(r"vec4 jfaStep2D\(sampler2D[\s\S]*?\n}", "", s)
        s = s.replace(
            "vec4 seed = jfaStep2D(iChannel0,ivec2(p),ivec2(256),1);",
            """
    vec4 seed=vec4(0.); float nearest=1e9;
    for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){
      vec2 id=floor(p/23.)+vec2(x,y);
      vec2 q=floor(23.*(id+.15+.70*hash22(id)))+.5;
      float d=dot(q-p,q-p);
      if(all(greaterThan(q,vec2(0))) && all(lessThan(q,vec2(256))) && d<nearest){
        nearest=d; seed.xy=q;
      }
    }""",
        )
    s = s.replace("outerProduct(u, u)", "mat3(u*u.x,u*u.y,u*u.z)").replace(
        "outerProduct(k,k)", "mat2(k*k.x,k*k.y)"
    )
    for name, op in [("isnan", ">"), ("isinf", "==")]:
        s = s.replace(
            "any(" + name + "(radiance))",
            "any("
            + ("greaterThan" if op == ">" else "equal")
            + "(floatBitsToUint(abs(radiance)),uvec3(0x7f800000u)))",
        )
        s = re.sub(
            name + r"\((\w+(?:\.\w+)?)\)",
            r"(floatBitsToUint(abs(\1))" + op + "0x7f800000u)",
            s,
        )
    if re.search(r"\bint [^;{}]*\buLoop\b", s):
        init = init.replace("uLoop=1.;", "uLoop=1;")
    if key == "volumes-10":
        init = init.replace("clock.w", "int(clock.w)")
    s = (
        pre
        + s
        + "\nvec4 studyRun(vec2 pixel,vec2 size,vec4 clock,vec2 mode){studyCoord=vec4(pixel,0.,1.);"
        + init
        + "studyMain();return studyColor;}\nvoid main(){}\n"
    )
    Path("src/" + key + ".frag").write_text(s)
    meta[key] = [title, url, path]
Path("index.json").write_text(json.dumps(meta))
