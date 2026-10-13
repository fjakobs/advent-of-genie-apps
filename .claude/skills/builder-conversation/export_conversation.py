#!/usr/bin/env python3
"""Export a Genie app builder chat history into a day folder.

Writes <out>/conversation.json (all sessions, full records) and <out>/prompts.md
(only what the user typed). Emails other than the app creator's are redacted,
because tool output in the transcript can list other users' resources.

Usage: export_conversation.py --app aogc-day-1 --day 1 --out day-01 [--profile e2-dogfood]
"""
import argparse
import json
import re
import subprocess
import sys
import tempfile
from datetime import datetime
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
ATTACHED_RE = re.compile(r"^Attached files \(read them with your file tools\):\n((?:- .*\n)+)\n?")
FILE_TAGS_RE = re.compile(r"^(?:\[[^\]\n]+\.[A-Za-z0-9]+\])+")
INSPECT_RE = re.compile(r"<inspect>(.*?)</inspect>\s*", re.S)


def databricks(*args, profile):
    return subprocess.run(["databricks", *args, "-p", profile], check=True, capture_output=True, text=True).stdout


def load_sessions(app, profile):
    info = json.loads(databricks("apps", "get", app, "-o", "json", profile=profile))
    src = f"/Workspace/Users/{info['creator']}/.app-builder/{info['id']}/sessions"
    with tempfile.TemporaryDirectory() as tmp:
        databricks("workspace", "export-dir", src, tmp, "--overwrite", profile=profile)
        titles_file = Path(tmp, "titles.json")
        titles = json.loads(titles_file.read_text()) if titles_file.exists() else {}
        sessions = []
        for f in Path(tmp).glob("*.jsonl"):
            records = [json.loads(line) for line in f.read_text().splitlines() if line.strip()]
            created = next((r.get("createdAt") for r in records if r.get("kind") == "session"), "")
            sessions.append({"id": f.stem, "title": titles.get(f.stem, ""), "createdAt": created, "records": records})
    sessions.sort(key=lambda s: s["createdAt"])
    return info, sessions


def redact(text, keep):
    return EMAIL_RE.sub(lambda m: m.group(0) if m.group(0).lower() == keep.lower() else "<redacted-email>", text)


def user_prompts(sessions):
    for s in sessions:
        for r in s["records"]:
            for item in r.get("items") or []:
                if item.get("type") == "message" and item.get("role") == "user":
                    c = item.get("content")
                    text = c if isinstance(c, str) else "".join(p.get("text", "") for p in c or [])
                    yield r.get("ts", ""), text


def render_prompt(ts, text):
    attachments = []
    m = ATTACHED_RE.match(text)
    if m:
        attachments = [line[2:].rsplit("/", 1)[-1].split("__", 1)[-1] for line in m.group(1).splitlines()]
        text = text[m.end():]
    text = FILE_TAGS_RE.sub("", text)
    inspected = []
    for raw in INSPECT_RE.findall(text):
        try:
            el = json.loads(raw)
            inspected.append(f"`<{el.get('tagName')}>` at `{el.get('source')}` (\"{el.get('textContent', '')}\")")
        except json.JSONDecodeError:
            inspected.append(f"`{raw}`")
    text = INSPECT_RE.sub("", text).strip()

    when = datetime.fromisoformat(ts.replace("Z", "+00:00")).strftime("%Y-%m-%d %H:%M UTC") if ts else ""
    out = [f"## {when}", ""]
    if attachments:
        links = [f"[`{a}`](../shared/{a})" if (REPO_ROOT / "shared" / a).exists() else f"`{a}`" for a in attachments]
        out += [f"_Attached: {', '.join(links)}_", ""]
    for el in inspected:
        out += [f"_Selected element: {el}_", ""]
    # Hard line breaks between consecutive lines keep the prompt's own line structure in rendered markdown.
    lines = text.splitlines()
    out += [l + "  " if l and i + 1 < len(lines) and lines[i + 1] else l for i, l in enumerate(lines)] + [""]
    return "\n".join(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--app", required=True)
    ap.add_argument("--day", required=True, type=int)
    ap.add_argument("--out", required=True)
    ap.add_argument("--profile", default="e2-dogfood")
    args = ap.parse_args()

    info, sessions = load_sessions(args.app, args.profile)
    if not sessions:
        sys.exit(f"no builder sessions found for {args.app}")
    creator = info["creator"]
    out = Path(args.out)

    conversation = {"app": args.app, "sessions": sessions}
    (out / "conversation.json").write_text(redact(json.dumps(conversation, indent=2, ensure_ascii=False), creator) + "\n")

    header = [
        f"# Day {args.day} — Prompts",
        "",
        f"Everything typed into Genie app builder while building `{args.app}`, in order. "
        "The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).",
        "",
    ]
    body = [render_prompt(ts, redact(text, creator)) for ts, text in user_prompts(sessions)]
    (out / "prompts.md").write_text("\n".join(header + body).rstrip() + "\n")
    print(f"{out}/conversation.json: {len(sessions)} session(s); {out}/prompts.md: {len(body)} prompt(s)")


if __name__ == "__main__":
    main()
