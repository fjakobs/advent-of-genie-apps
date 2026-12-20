#!/usr/bin/env python3
"""Export a Genie app builder chat history into a day folder.

Writes <out>/conversation.json (all sessions, full records) and <out>/prompts.md
(only what the user typed). Attachments that aren't tracked files in shared/ are
copied to <out>/attachments/. Emails other than the app creator's are redacted,
because tool output in the transcript can list other users' resources. Output of
`databricks … list` commands is dropped for the same reason, and base64 payloads
(screenshots the builder looked at) are dropped to keep the file small.

Usage: export_conversation.py --app gaoc-day16 --title "Christmas Party Fitting Room" --out apps/<slug> [--profile e2-dogfood]
       [--app-id <id> --creator <email>]   # if the app has been deleted
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[3]
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
ATTACHED_RE = re.compile(r"^Attached files \(read them with your file tools\):\n((?:- .*\n)+)\n?")
# Tags like [design-system.txt] the builder adds for attached files, at the start or end of the prompt.
FILE_TAGS_RE = re.compile(r"^(?:\[[^\]\n]+\.[A-Za-z0-9]+\])+|(?:\[[^\]\n]+\.[A-Za-z0-9]+\])+\s*$")
INSPECT_RE = re.compile(r"<inspect>(.*?)</inspect>\s*", re.S)
BASE64_RE = re.compile(r"[A-Za-z0-9+/]{1000,}={0,2}")
# Messages the builder injects into the chat as user turns: status updates, not typed by the user.
HARNESS_RE = re.compile(r"<(context-state|task-result|task-event|system-reminder)\b.*?</\1>", re.S)
BUILDER_NOTE_PREFIX = "App Builder note, not from the user:"
# When a chat gets long, the builder replaces it with a summary it writes itself, sent as a user turn.
COMPACT_SUMMARY_PREFIX = "This conversation is being continued from earlier messages that were summarized"
# A UI action (e.g. picking a design); the text outside the block is the label the user clicked.
BUILDER_ACTION_RE = re.compile(r"<builder-instructions>.*?</builder-instructions>", re.S)
HEADING_RE = re.compile(r"^(#{1,6}\s)", re.M)
LIST_CMD_RE = re.compile(r"databricks\s+(?:[\w-]+\s+)?list\b")


def databricks(*args, profile):
    return subprocess.run(["databricks", *args, "-p", profile], check=True, capture_output=True, text=True).stdout


def load_sessions(info, profile, attachments_dir):
    """Returns the app's sessions. Copies the builder's attachments/ folder into attachments_dir."""
    base = f"/Workspace/Users/{info['creator']}/.app-builder/{info['id']}"
    try:
        databricks("workspace", "export-dir", f"{base}/attachments", str(attachments_dir), "--overwrite", profile=profile)
    except subprocess.CalledProcessError:
        pass  # no attachments
    with tempfile.TemporaryDirectory() as tmp:
        databricks("workspace", "export-dir", f"{base}/sessions", tmp, "--overwrite", profile=profile)
        titles_file = Path(tmp, "titles.json")
        titles = json.loads(titles_file.read_text()) if titles_file.exists() else {}
        sessions = []
        for f in Path(tmp).glob("*.jsonl"):
            records = [json.loads(line) for line in f.read_text().splitlines() if line.strip()]
            created = next((r.get("createdAt") for r in records if r.get("kind") == "session"), "")
            sessions.append({"id": f.stem, "title": titles.get(f.stem, ""), "createdAt": created, "records": records})
    sessions.sort(key=lambda s: s["createdAt"])
    return sessions


def scrub(sessions):
    """Drops output of workspace listings (other users' resource names) from tool results."""
    for s in sessions:
        listing_calls = set()
        for r in s["records"]:
            for item in r.get("items") or []:
                if item.get("type") == "function_call" and LIST_CMD_RE.search(str(item.get("arguments", ""))):
                    listing_calls.add(item.get("callId"))
                elif item.get("type") == "function_call_result" and item.get("callId") in listing_calls:
                    item["output"] = "<omitted: workspace listing>"
                    item.pop("clientData", None)  # holds a second copy of the output


def tracked_in_shared(name):
    rel = f"shared/{name}"
    return subprocess.run(["git", "-C", str(REPO_ROOT), "ls-files", "--error-unmatch", rel], capture_output=True).returncode == 0


def attachment_name(path):
    """File name the user attached: <...>/attachments/<session id>/<uuid>__<name> -> <name>."""
    return path.rsplit("/", 1)[-1].split("__", 1)[-1]


def attachment_link(path, attachments_dir, out):
    """Markdown link for an attached file: shared/ if it's a tracked shared file with the same bytes, else a copy in <out>/attachments/."""
    rel = path.split("/attachments/", 1)[-1]  # <session id>/<uuid>__<name>
    name = attachment_name(path)
    src = attachments_dir / rel
    shared = REPO_ROOT / "shared" / name
    if tracked_in_shared(name) and (not src.exists() or src.read_bytes() == shared.read_bytes()):
        return f"[`{name}`](<../shared/{name}>)"
    if not src.exists():
        return f"`{name}`"
    (out / "attachments").mkdir(exist_ok=True)
    shutil.copyfile(src, out / "attachments" / name)
    return f"[`{name}`](<attachments/{name}>)"


def redact(text, keep):
    text = BASE64_RE.sub("<omitted: base64>", text)
    return EMAIL_RE.sub(lambda m: m.group(0) if m.group(0).lower() == keep.lower() else "<redacted-email>", text)


def user_prompts(session, seen):
    """Yields (ts, text, clicked) for what the user typed or clicked. `seen` holds message IDs
    already yielded: a later session can start by replaying an earlier one's messages."""
    for r in session["records"]:
        for item in r.get("items") or []:
            if item.get("type") == "message" and item.get("role") == "user":
                c = item.get("content")
                text = c if isinstance(c, str) else "".join(p.get("text", "") for p in c or [])
                key = item.get("id") or text  # replayed messages often have no ID
                if key in seen:
                    continue
                seen.add(key)
                text = HARNESS_RE.sub("", text).replace("\u2060", "").strip()
                if not text or text.startswith((BUILDER_NOTE_PREFIX, COMPACT_SUMMARY_PREFIX)):
                    continue
                clicked = bool(BUILDER_ACTION_RE.search(text))
                text = BUILDER_ACTION_RE.sub("", text).strip()
                if text:
                    yield r.get("ts", ""), text, clicked


def render_prompt(ts, text, link, level, clicked=False):
    attachments = []
    m = ATTACHED_RE.match(text)
    if m:
        paths = [line[2:] for line in m.group(1).splitlines()]
        attachments = [link(p) for p in paths]
        text = text[m.end():]
        # The builder can also put an attached file's [name] tag mid-sentence, where the cursor was.
        for p in paths:
            text = text.replace(f"[{attachment_name(p)}]", "")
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
    out = [f"{'#' * level} {when}", ""]
    if clicked:
        return "\n".join(out + [f"_Clicked: {text}_", ""])
    if attachments:
        out += [f"_Attached: {', '.join(attachments)}_", ""]
    for el in inspected:
        out += [f"_Selected element: {el}_", ""]
    # Markdown headings inside a prompt would mix with prompts.md's own headings: show them as text.
    text = HEADING_RE.sub(r"\\\1", text)
    # Hard line breaks between consecutive lines keep the prompt's own line structure in rendered markdown.
    lines = text.splitlines()
    out += [l + "  " if l and i + 1 < len(lines) and lines[i + 1] else l for i, l in enumerate(lines)] + [""]
    return "\n".join(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--app", required=True)
    ap.add_argument("--title", required=True, help='heading of prompts.md: the app name, or "Day N" once published')
    ap.add_argument("--out", required=True)
    ap.add_argument("--profile", default="e2-dogfood")
    ap.add_argument("--app-id", help="app ID, for an app that has been deleted (its builder chat stays in WSFS)")
    ap.add_argument("--creator", help="app creator's email, with --app-id")
    args = ap.parse_args()

    if args.app_id:
        if not args.creator:
            ap.error("--app-id needs --creator")
        info = {"id": args.app_id, "creator": args.creator}
    else:
        info = json.loads(databricks("apps", "get", args.app, "-o", "json", profile=args.profile))
    out = Path(args.out)
    with tempfile.TemporaryDirectory() as attachments_dir:
        attachments_dir = Path(attachments_dir)
        sessions = load_sessions(info, args.profile, attachments_dir)
        scrub(sessions)
        if not sessions:
            sys.exit(f"no builder sessions found for {args.app}")
        shutil.rmtree(out / "attachments", ignore_errors=True)
        write(args, info, sessions, out, lambda path: attachment_link(path, attachments_dir, out))


def write(args, info, sessions, out, link):
    creator = info["creator"]

    conversation = {"app": args.app, "sessions": sessions}
    (out / "conversation.json").write_text(redact(json.dumps(conversation, indent=2, ensure_ascii=False), creator) + "\n")

    header = [
        f"# {args.title} — Prompts",
        "",
        f"Everything typed into Genie app builder while building `{args.app}`, in order. "
        "The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).",
        "",
    ]
    # With several sessions (separate chats in the builder), group prompts under one heading per session.
    multi = len(sessions) > 1
    body, count = [], 0
    seen = set()
    i = 0
    for s in sessions:
        prompts = list(user_prompts(s, seen))
        if not prompts:
            continue  # e.g. a new chat opened but never used
        i += 1
        if multi:
            when = datetime.fromisoformat(s["createdAt"].replace("Z", "+00:00")).strftime("%Y-%m-%d") if s["createdAt"] else ""
            body.append(f"## Session {i} ({when}): {redact(FILE_TAGS_RE.sub("", s['title']).lstrip("# "), creator)}\n")
        for ts, text, clicked in prompts:
            body.append(render_prompt(ts, redact(text, creator), link, 3 if multi else 2, clicked))
            count += 1
    (out / "prompts.md").write_text("\n".join(header + body).rstrip() + "\n")
    print(f"{out}/conversation.json: {len(sessions)} session(s); {out}/prompts.md: {count} prompt(s)")


if __name__ == "__main__":
    main()
