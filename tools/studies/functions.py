"""Extract independent, composable WGSL functions from the Shader Skills showcases."""

import json
import re
from pathlib import Path

dest = Path(__file__).resolve().parents[2] / "lib/studies"
functions = {}
for file in sorted(Path("src").glob("fn-*.frag.wgsl")):
    name = file.name.split(".")[0].split("-", 2)[2]
    src = file.read_text()
    # Naga emits one unindented declaration per definition.
    defs = {}
    for declaration, symbol in re.findall(
        r"(?m)^((?:fn|struct|const) (\w+)\b(?:[^\n]*\{[\s\S]*?^\}|[^\n]*;))", src
    ):
        defs[symbol] = declaration
    globals_ = set(re.findall(r"(?m)^var<private> (\w+)", src))
    for symbol, body in defs.items():
        if (
            not re.fullmatch(name + r"(?:_\d*)?", symbol)
            or "ptr<" in body.split("{")[0]
        ):
            continue
        key = name + symbol[len(name) :].rstrip("_")
        if key in functions:
            continue
        seen = set()

        def collect(item):
            if item in seen:
                return
            seen.add(item)
            tokens = set(re.findall(r"\b\w+\b", defs[item]))
            if tokens & globals_:
                raise ValueError
            for dep in tokens & defs.keys():
                collect(dep)

        try:
            collect(symbol)
        except ValueError:
            continue
        # A private prefix per root lets overloads and different demos coexist.
        names = {x: "sk_" + key + "_dep_" + x for x in seen}
        names[symbol] = "sk_" + key
        code = "\n".join(d for k, d in defs.items() if k in seen)
        code = re.sub(r"\b\w+\b", lambda m: names.get(m[0], m[0]), code)
        if re.search(r"\b(?:dpdx|dpdy|fwidth|discard)\b", code):
            continue
        functions[key] = code + "\n"
print(len(functions))
(dest / "functions.json").write_text(
    json.dumps(functions, sort_keys=True, indent=2) + "\n"
)
