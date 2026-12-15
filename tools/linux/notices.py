"""Gather notices for crates in the locked Linux build."""
import json
import sys
from pathlib import Path

target = Path(sys.argv[1]) / "rust"
target.mkdir()
for package in json.load(sys.stdin)["packages"]:
    if not package["source"]:
        continue
    directory = Path(package["manifest_path"]).parent
    name = package["name"] + "-" + package["version"]
    files = [p for p in directory.iterdir() if p.is_file() and
             p.name.lower().startswith(("licen", "copying", "notice"))]
    if package["name"] == "rquickjs-sys":
        files.append(directory / "quickjs/LICENSE")
    if not files:
        repository = (package["repository"] or "").split("github.com/")[-1]
        fallback = Path("npm/notices") / (repository.removesuffix(".git").replace("/", "_") + ".txt")
        if fallback.is_file():
            files.append(fallback)
    header = f"{name} {package['license']} {package['repository']}\n"
    (target / (name + ".txt")).write_text(header + "\n".join(p.read_text() for p in sorted(files)))
