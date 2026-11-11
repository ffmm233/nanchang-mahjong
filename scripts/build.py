from pathlib import Path
import json

root = Path(__file__).resolve().parents[1]
sources = root / "src"
template = (sources / "page.html").read_text(encoding="utf-8")
style = (sources / "style.css").read_text(encoding="utf-8")
scripts = "\n\n".join(
    (sources / name).read_text(encoding="utf-8")
    for name in ("engine.js", "questions.js", "app.js")
)
rules = json.dumps(
    (root / "docs" / "南昌麻将规则.md").read_text(encoding="utf-8"),
    ensure_ascii=False,
).replace("<", "\\u003c")

rendered = (
    template.replace("/* STYLES */", style)
    .replace("/* SCRIPTS */", scripts)
    .replace("/* RULES */", rules)
)
output = root / "dist" / "index.html"
output.parent.mkdir(exist_ok=True)
output.write_text(rendered, encoding="utf-8")
