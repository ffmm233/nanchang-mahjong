from pathlib import Path
import hashlib
import json
import re
import os


def read_table(markdown, section, headers):
    heading = f"### {section} "
    _, found, body = markdown.partition(heading)
    rows = [
        [cell.strip() for cell in line.strip("|").split("|")]
        for line in body.split("\n### ", 1)[0].splitlines()
        if line.startswith("|") and line.endswith("|")
    ]
    if not found or len(rows) < 3 or rows[0] != headers:
        raise ValueError(f"规则第 {section} 节的计分表表头有误")
    if any(len(row) != len(headers) for row in rows[1:]):
        raise ValueError(f"规则第 {section} 节的计分表列数有误")
    names = [row[0] for row in rows[2:]]
    if len(set(names)) != len(names):
        raise ValueError(f"规则第 {section} 节有重复的计分表项")
    return rows[2:]


def payments(cell):
    if cell == "—":
        return None
    match = re.fullmatch(r"(?:(\d+)×3|(\d+)\+(\d+)\+(\d+))=(\d+)", cell)
    if not match:
        raise ValueError(f"计分表达式有误：{cell}")
    same, first, second, third, total = match.groups()
    amounts = [int(same)] * 3 if same else [int(first), int(second), int(third)]
    if sum(amounts) != int(total) or any(amount <= 0 for amount in amounts):
        raise ValueError(f"计分合计有误：{cell}")
    return amounts


def scoring_data(markdown):
    columns = ["庄摸", "闲摸", "庄抓闲", "闲抓庄", "闲抓闲"]
    wins = read_table(markdown, "6.1", ["牌型", *columns])
    specials = read_table(markdown, "6.2", ["项目", "原图分值", "收付或适用条件"])
    rush_rows = read_table(markdown, "6.3", [
        "加权精分", "倍数", "冲关单家", "冲关三家合计", "霸王冲关单家", "霸王冲关三家合计"
    ])
    rush = {}
    for row in rush_rows:
        score, multiplier, per_player, total, king, king_total = map(int, row)
        if (per_player, total, king, king_total) != (
            score * multiplier, per_player * 3, per_player * 2, king * 3
        ):
            raise ValueError(f"{score} 分冲关表项的合计有误")
        rush[score] = [per_player, king]
    if sorted(rush) != list(range(5, 13)):
        raise ValueError("冲关表须完整覆盖 5 至 12 分")
    return {
        "columns": columns,
        "win": {name: [payments(cell) for cell in cells] for name, *cells in wins},
        "special": {
            name: payments(cell) for name, cell, _ in specials if name.endswith("天胡／地胡")
        },
        "rush": rush,
    }


def inline_json(value):
    return json.dumps(value, ensure_ascii=False).replace("<", "\\u003c")


def practice_solutions(root):
    data = json.loads((root / "src" / "practice-solutions.json").read_text(encoding="utf-8"))
    for name, expected in data["inputs"].items():
        actual = hashlib.sha256((root / name).read_bytes()).hexdigest()
        if actual != expected:
            raise ValueError("专项答案需要重新生成：node scripts/generate-practice.cjs")
    return data["byQuestion"]


root = Path(__file__).resolve().parents[1]
sources = root / "src"
template = (sources / "page.html").read_text(encoding="utf-8")
style = (sources / "style.css").read_text(encoding="utf-8")
simulation = "\n\n".join(
    (sources / name).read_text(encoding="utf-8")
    for name in ("engine.js", "scoring.js", "match.js", "match-play.js", "odds.js")
)
review = "\n\n".join(
    (sources / name).read_text(encoding="utf-8")
    for name in ("match-review.js", "academy.js", "diagnosis.js", "coach.js", "decision.js",
                 "defense-features.js", "defense.js", "online-training.js")
)
scripts = "\n\n".join(
    (sources / name).read_text(encoding="utf-8")
    for name in ("questions.js", "odds-ui.js",
                 "routes.js", "academy-ui.js", "match-export.js", "match-training.js",
                 "match-training-ui.js", "diagnosis-ui.js", "defense-ui.js",
                 "progress.js", "exam-bank.js", "study-plan.js", "progress-ui.js", "training-backup.js", "training-tools-ui.js", "online-scenes.js", "online.js", "app.js")
)
rules = (root / "docs" / "南昌麻将规则.md").read_text(encoding="utf-8")

online_url = os.environ.get("MAHJONG_ONLINE_URL", "").strip().rstrip("/")
if online_url and not re.fullmatch(r"https://[A-Za-z0-9.-]+(?::[0-9]{1,5})?", online_url):
    raise ValueError("联机网址须为 HTTPS 根地址")

rendered = (
    template.replace("/* STYLES */", style)
    .replace("/* SIMULATION */", simulation)
    .replace("/* REVIEW */", review)
    .replace("/* SCRIPTS */", scripts)
    .replace('/* ONLINE URL */ ""', inline_json(online_url))
    .replace("/* PRACTICE SOLUTIONS */", inline_json(practice_solutions(root)))
    .replace("/* DEFENSE MODEL */", inline_json(json.loads((sources / "defense-model.json").read_text(encoding="utf-8"))))
    .replace("/* SCORING */", inline_json(scoring_data(rules)))
    .replace("/* RULES */", inline_json(rules))
)
output = root / "dist" / "index.html"
output.parent.mkdir(exist_ok=True)
output.write_text(rendered, encoding="utf-8")
