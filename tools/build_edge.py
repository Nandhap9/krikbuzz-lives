"""Build a single-file Worker for environments without a persistent Python process."""

from pathlib import Path
from copy import deepcopy
import json
import random
import base64
import mimetypes
import sys
from app import cricket, assistant, moderation

ROOT = Path(__file__).resolve().parents[1]


def frames():
    result = []
    prepared = (
        (ROOT / "edge/commentary.txt").read_text(encoding="utf8").strip().splitlines()
    )
    rng = random.Random(36)
    score = cricket.new_innings()
    for innings in [1, 2]:
        if innings == 2:
            score = cricket.new_innings(2, score)
        while not score["ended"]:
            seq = len(result) + 1
            ball = cricket.deliver(score, cricket.draw(score, rng), seq, 0)
            lines = assistant.variants(ball)
            expected, line = prepared[seq - 1].split(" ", 1)
            assert expected == ball["outcome"] and line, f"Commentary mismatch at {seq}"
            ball["commentary"] = line
            result.append(
                dict(
                    ball=ball,
                    score=deepcopy(score),
                    next=cricket.next_pick(score),
                    highlights=assistant.highlights(score) if score["ended"] else None,
                    answers=assistant.facts(score, ball),
                    lines=lines,
                )
            )
    assert len(result) == len(prepared)
    return result


def main():
    target = Path(sys.argv[1] if len(sys.argv) > 1 else "dist/worker.mjs")
    target.parent.mkdir(parents=True, exist_ok=True)
    assets = {}
    for f in (ROOT / "static").iterdir():
        if not f.is_file():
            continue
        mime = {
            ".js": "text/javascript",
            ".webmanifest": "application/manifest+json",
        }.get(f.suffix, mimetypes.guess_type(f.name)[0])
        assets["/" + f.name] = [mime, base64.b64encode(f.read_bytes()).decode()]
    data = {
        "ASSETS": assets,
        "TAPE": frames(),
        "GRAMMAR": assistant.INTENT,
        "COMPLEMENTS": assistant.COMPLEMENTS,
        "WEIGHTS": moderation.WEIGHTS,
        "THRESHOLD": moderation.THRESHOLD,
    }
    with target.open("w", encoding="utf8") as file:
        for key, value in data.items():
            file.write(
                "const " + key + "=" + json.dumps(value, separators=(",", ":")) + ";\n"
            )
        file.write((ROOT / "edge/gemini.mjs").read_text(encoding="utf8") + "\n")
        file.write((ROOT / "edge/worker.mjs").read_text(encoding="utf8"))


if __name__ == "__main__":
    main()
