"""Redact the app-space resource listings in a builder conversation.json.

Replaces every string in the results of `mcp__list_databricks_resources` calls, and of shell
calls running `ab list_databricks_resources`, with a marker. `type` fields are kept so the
records stay well formed. Usage: python3 redact_listing.py <folder>/conversation.json
"""
import json
import sys

MARK = "[redacted: list of app-space resources]"


def items(o):
    if isinstance(o, dict):
        if "type" in o and ("call_id" in o or "callId" in o):
            yield o
        for v in o.values():
            yield from items(v)
    elif isinstance(o, list):
        for v in o:
            yield from items(v)


def blank(o):
    if isinstance(o, dict):
        return {k: (v if k == "type" else blank(v)) for k, v in o.items()}
    if isinstance(o, list):
        return [blank(v) for v in o]
    return MARK if isinstance(o, str) else o


def is_listing(i):
    if i.get("name") == "mcp__list_databricks_resources":
        return True
    args = i.get("arguments")
    return isinstance(args, str) and "ab list_databricks_resources" in args


path = sys.argv[1]
d = json.load(open(path))
all_items = list(items(d))
ids = {i.get("call_id") or i.get("callId") for i in all_items if is_listing(i)}
n = 0
for i in all_items:
    if (i.get("call_id") or i.get("callId")) in ids and "output" in i:
        i["output"] = blank(i["output"])
        info = i.get("clientData", {}).get("toolOutputInfo")
        if info is not None:
            i["clientData"]["toolOutputInfo"] = blank(info)
        n += 1
with open(path, "w") as f:
    json.dump(d, f, indent=2, ensure_ascii=False)
    f.write("\n")
print(f"{path}: redacted {n} result(s) for {len(ids)} call(s)")
