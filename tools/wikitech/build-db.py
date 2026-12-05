#!/usr/bin/env python3
"""Build data/wikitech.sqlite from a Wikitech XML dump (.xml or .xml.bz2).

Usage: python3 -I tools/wikitech/build-db.py data/labswiki-YYYYMMDD-pages-articles.xml.bz2

The database has a table pages(title, ns, redirect, timestamp, text) and an
FTS5 index pages_fts(title, text). Never commit data/ or the database.
"""
import bz2
import os
import sqlite3
import sys
import xml.etree.ElementTree as ET


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    source = sys.argv[1]
    out = os.path.join(os.path.dirname(os.path.abspath(source)), "wikitech.sqlite")
    if os.path.exists(out):
        os.remove(out)
    db = sqlite3.connect(out)
    db.execute("CREATE TABLE pages(title TEXT PRIMARY KEY, ns INTEGER, redirect TEXT, timestamp TEXT, text TEXT)")
    opener = bz2.open if source.endswith(".bz2") else open
    count = 0
    with opener(source, "rb") as handle:
        for _, elem in ET.iterparse(handle, events=("end",)):
            if not elem.tag.endswith("}page"):
                continue
            ns_uri = elem.tag[: -len("page")]
            title = elem.findtext(ns_uri + "title")
            ns = int(elem.findtext(ns_uri + "ns") or 0)
            redirect = elem.find(ns_uri + "redirect")
            rev = elem.find(ns_uri + "revision")
            timestamp = rev.findtext(ns_uri + "timestamp") if rev is not None else None
            text = rev.findtext(ns_uri + "text") if rev is not None else ""
            db.execute(
                "INSERT OR REPLACE INTO pages VALUES (?,?,?,?,?)",
                (title, ns, redirect.get("title") if redirect is not None else None, timestamp, text or ""),
            )
            count += 1
            elem.clear()
    db.execute("CREATE VIRTUAL TABLE pages_fts USING fts5(title, text, content='pages', content_rowid='rowid')")
    db.execute("INSERT INTO pages_fts(rowid, title, text) SELECT rowid, title, text FROM pages")
    db.commit()
    print(f"{count} pages -> {out}")


if __name__ == "__main__":
    main()
