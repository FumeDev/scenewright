"""A loopback-only, blinded human preference study for a frozen benchmark.

The database stays with the manifest. No analytics or participant details.
Reviewers may resume in the same browser while the local server is running.
"""

import hashlib
import json
import re
import secrets
import sqlite3
import time
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

DB = "human.sqlite3"
TAGS = ("Visual finish", "Motion", "Believability", "Clarity", "Brief fit", "Payoff")


def _check_protocol(conn, digest):
    row = conn.execute("SELECT hash FROM protocol").fetchone()
    if row and row[0] != digest:
        raise ValueError("Manifest changed. Start a separate study in a new directory.")


def read_votes(root: Path):
    """Return one immutable first choice per completed vote, mapped to pair.a/b."""
    path = root / DB
    if not path.is_file():
        return []
    with closing(sqlite3.connect(path)) as conn:
        _check_protocol(
            conn, hashlib.sha256((root / "manifest.json").read_bytes()).hexdigest()
        )
        conn.row_factory = sqlite3.Row
        rows = conn.execute(
            "SELECT pair,voter,reverse,choice,timestamp,reason FROM assignment "
            "WHERE choice IS NOT NULL ORDER BY timestamp,rowid"
        )
        return [dict(row, reverse=bool(row["reverse"])) for row in rows]


class Conflict(Exception):
    """The state changed in another tab. Reload before continuing."""


class Study:
    def __init__(self, root: Path):
        root = root.resolve()
        raw = (root / "manifest.json").read_bytes()
        manifest = json.loads(raw)
        self.briefs = {b["id"]: b for b in manifest["briefs"]}
        self.pairs = {p["id"]: p for p in manifest["pairs"]}
        self.media = {}
        for clip in manifest["clips"]:
            path = (root / clip["muted"]).resolve()
            if (
                not path.is_relative_to(root)
                or path.suffix != ".mp4"
                or not path.is_file()
            ):
                raise ValueError("Expected an anonymized local MP4 inside the study")
            self.media[clip["id"]] = path
        self.db = root / DB
        self.study = hashlib.sha256(raw).hexdigest()
        with closing(sqlite3.connect(self.db)) as conn, conn:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS protocol(hash TEXT PRIMARY KEY);
                CREATE TABLE IF NOT EXISTS assignment(
                    voter TEXT, prompt INTEGER, pair TEXT, reverse INTEGER,
                    token TEXT UNIQUE, media_a TEXT UNIQUE, media_b TEXT UNIQUE,
                    assigned INTEGER, seen INTEGER DEFAULT 0, choice TEXT,
                    timestamp REAL, reason TEXT, done INTEGER DEFAULT 0,
                    PRIMARY KEY (voter,prompt)
                );
            """)
            _check_protocol(conn, self.study)
            conn.execute("INSERT OR IGNORE INTO protocol VALUES (?)", (self.study,))

    def media_file(self, alias):
        # The URL is a random capability, distinct per participant and per clip.
        with closing(sqlite3.connect(self.db)) as conn:
            row = conn.execute(
                "SELECT pair,reverse,media_a FROM assignment "
                "WHERE ((media_a=? AND seen=0) OR (media_b=? AND seen=1)) AND choice IS NULL",
                (alias, alias),
            ).fetchone()
        if not row:
            return None
        pair, reverse, first = row
        first_is_a = not reverse
        key = "a" if (alias == first) == first_is_a else "b"
        return self.media[self.pairs[pair][key]]

    def _allocate(self, conn, voter):
        seen = {
            r[0]
            for r in conn.execute(
                "SELECT prompt FROM assignment WHERE voter=?", (voter,)
            )
        }
        # Balance valid ballots, temporarily reserving in-progress assignments.
        counts = {
            (r[0], r[1]): r[2]
            for r in conn.execute(
                "SELECT pair,reverse,COUNT(*) FROM assignment WHERE "
                "choice IN ('A','B','tie') OR (choice IS NULL AND assigned>?) "
                "GROUP BY pair,reverse",
                (time.time() - 3600,),
            )
        }
        options = []
        for pid, pair in self.pairs.items():
            if pair["prompt"] in seen:
                continue
            total = sum(counts.get((pid, k), 0) for k in (0, 1))
            for reverse in (0, 1):
                options.append(
                    (
                        total,
                        counts.get((pid, reverse), 0),
                        secrets.randbits(64),
                        pid,
                        reverse,
                    )
                )
        if options:
            *_, pid, reverse = min(options)
            conn.execute(
                "INSERT INTO assignment(voter,prompt,pair,reverse,token,media_a,media_b,assigned) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (
                    voter,
                    self.pairs[pid]["prompt"],
                    pid,
                    reverse,
                    *[secrets.token_hex(20) for _ in range(3)],
                    time.time(),
                ),
            )

    def request(self, data):
        if not isinstance(data, dict) or not re.fullmatch(
            "[a-f0-9]{48}", str(data.get("key", ""))
        ):
            raise ValueError
        voter = hashlib.sha256((self.study + data["key"]).encode()).hexdigest()
        action = data.get("action")
        with closing(sqlite3.connect(self.db)) as conn, conn:
            conn.row_factory = sqlite3.Row
            conn.execute("BEGIN IMMEDIATE")

            def pending():
                return conn.execute(
                    "SELECT * FROM assignment WHERE voter=? AND done=0", (voter,)
                ).fetchone()

            row = pending()
            if action != "resume":
                if not row or data.get("token") != row["token"]:
                    raise Conflict
                token = row["token"]
                if action == "seen":
                    if (
                        row["choice"]
                        or row["seen"] >= 2
                        or data.get("clip") != "AB"[row["seen"]]
                    ):
                        raise Conflict
                    conn.execute(
                        "UPDATE assignment SET seen=seen+1 WHERE token=?", (token,)
                    )
                elif action == "vote":
                    choice = data.get("choice")
                    if row["choice"] or (choice != "skip" and row["seen"] != 2):
                        raise Conflict
                    if choice not in ("A", "B", "tie", "skip"):
                        raise ValueError
                    if row["reverse"]:
                        choice = {"A": "B", "B": "A"}.get(choice, choice)
                    conn.execute(
                        "UPDATE assignment SET choice=?,timestamp=?,done=? WHERE token=?",
                        (choice, time.time(), int(choice == "skip"), token),
                    )
                elif action == "next":
                    if not row["choice"]:
                        raise Conflict
                    tag = data.get("reason")
                    if tag is not None and tag not in TAGS:
                        raise ValueError
                    conn.execute(
                        "UPDATE assignment SET reason=?,done=1 WHERE token=?",
                        (tag, token),
                    )
                else:
                    raise ValueError
                row = pending()
            if not row:
                self._allocate(conn, voter)
                row = pending()
            if not row:
                return {"stage": "done"}
            brief = self.briefs[row["prompt"]]
            stage = "reason" if row["choice"] else ("A", "B", "vote")[row["seen"]]
            state = dict(
                stage=stage,
                token=row["token"],
                title=brief["title"],
                brief=brief["brief"],
                plays=2 if brief.get("loop") else 1,
                total=len({p["prompt"] for p in self.pairs.values()}),
                current=conn.execute(
                    "SELECT COUNT(*) FROM assignment WHERE voter=?", (voter,)
                ).fetchone()[0],
            )
            if stage in ("A", "B"):
                state["src"] = "/media/" + row["media_" + stage.lower()]
            elif stage == "reason":
                state["tags"] = TAGS
            return state


def byte_range(header, size):
    if header is None:
        return 0, size - 1
    match = re.fullmatch(r"bytes=(\d*)-(\d*)", header)
    if not match:
        raise ValueError
    start, end = match.groups()
    if not start:
        start, end = max(0, size - int(end)), size - 1
    else:
        start, end = int(start), min(size - 1, int(end)) if end else size - 1
    if start > end:
        raise ValueError
    return start, end


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass  # Never log participant tokens or media URLs.

    def local(self):
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

    def headers_for(self, status, mime, length, **headers):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(length))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'none'; connect-src 'self'; media-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; frame-ancestors 'none'",
        )
        for k, v in headers.items():
            self.send_header(k.replace("_", "-"), v)
        self.end_headers()

    def do_POST(self):
        if (
            not self.local()
            or self.path != "/study"
            or self.headers.get("Origin") != "http://" + self.headers["Host"]
            or self.headers.get_content_type() != "application/json"
        ):
            return self.send_error(403)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 2048:
                raise ValueError
            data = json.loads(self.rfile.read(size))
            state = self.server.study.request(data)
        except Conflict:
            return self.send_error(409)
        except (ValueError, TypeError, RecursionError):
            return self.send_error(400)
        body = json.dumps(state).encode()
        self.headers_for(200, "application/json", len(body))
        self.wfile.write(body)

    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        if not self.local():
            return self.send_error(403)
        if self.path == "/":
            body = Path(__file__).with_name("human.html").read_bytes()
            self.headers_for(200, "text/html; charset=utf-8", len(body))
            if self.command == "GET":
                self.wfile.write(body)
            return
        match = re.fullmatch("/media/([0-9a-f]{40})", self.path)
        path = self.server.study.media_file(match[1]) if match else None
        if not path:
            return self.send_error(404)
        size = path.stat().st_size
        header = self.headers.get("Range")
        try:
            start, end = byte_range(header, size)
        except ValueError:
            return self.headers_for(
                416, "video/mp4", 0, Content_Range=f"bytes */{size}"
            )
        extra = {"Content_Range": f"bytes {start}-{end}/{size}"} if header else {}
        left = end - start + 1
        self.headers_for(
            206 if header else 200, "video/mp4", left, Accept_Ranges="bytes", **extra
        )
        if self.command == "HEAD":
            return
        try:
            with path.open("rb") as source:
                source.seek(start)
                while left:
                    chunk = source.read(min(left, 128 * 1024))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass


def make_server(root: Path, port=8743):
    study = Study(root)
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.study = study
    return server


def serve(root: Path, port=8743):
    with make_server(root, port) as server:
        print(f"Anonymous review at http://127.0.0.1:{server.server_port}/", flush=True)
        server.serve_forever()
