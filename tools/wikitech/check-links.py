#!/usr/bin/env python3
"""Check every Wikitech link in a game against the local dump database.

Usage: python3 -I tools/wikitech/check-links.py games/cache-miss [data/wikitech.sqlite]

It finds each https://wikitech.wikimedia.org/wiki/... URL and each src("Page title"), read("Page title") and page: "Page title"
in the game's js/ files, and
reports links whose page is missing from the dump, and pages last edited before 2022.
It follows redirects. It needs the database that build-db.py makes; data/ is never committed.
"""
import os
import re
import sqlite3
import sys
from urllib.parse import unquote

game = sys.argv[1] if len(sys.argv) > 1 else "games/cache-miss"
db_path = sys.argv[2] if len(sys.argv) > 2 else "data/wikitech.sqlite"
if not os.path.exists(db_path):
    sys.exit(f"No database at {db_path}. Build it with tools/wikitech/build-db.py.")
db = sqlite3.connect(db_path)

urls = set()
for folder, _, files in os.walk(os.path.join(game, "js")):
    for name in files:
        if name.endswith(".js"):
            with open(os.path.join(folder, name), encoding="utf8") as f:
                text = f.read()
            urls.update(re.findall(r"https://wikitech\.wikimedia\.org/wiki/[^\"'`\s)<]+", text))
            for groups in re.findall(r"\b(?:src|read)\(\"([^\"]+)\"|\bpage: \"([^\"]+)\"", text):
                title = next(g for g in groups if g)
                urls.add("https://wikitech.wikimedia.org/wiki/" + title.replace(" ", "_"))


def lookup(title, depth=0):
    row = db.execute("select title, timestamp, redirect, text from pages where title=?", (title,)).fetchone()
    if row and row[2] and depth < 3:
        return lookup(row[2].split("#")[0], depth + 1)
    return row


problems = []
for url in sorted(urls):
    page = unquote(url.split("/wiki/", 1)[1])
    title, _, anchor = page.partition("#")
    row = lookup(title.replace("_", " "))
    if not row:
        problems.append(f"missing: {url}")
        continue
    if row[1][:4] < "2022":
        problems.append(f"old ({row[1][:10]}): {url}")
    if anchor:
        heading = anchor.replace("_", " ")
        if not re.search(r"^=+\s*" + re.escape(heading) + r"\s*=+\s*$", row[3], re.M | re.I):
            problems.append(f"no section '{heading}': {url}")

print("\n".join(problems))
print(f"{len(urls)} links checked, {len(problems)} problem(s).")
sys.exit(1 if problems else 0)
