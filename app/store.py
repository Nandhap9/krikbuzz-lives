"""One match stream. A transaction owns its score, predictions, log and notifications."""

import json
import random
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path
from . import cricket
from .assistant import highlights, variants


def now():
    return time.time_ns() // 1_000_000


def encode(obj):
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


@contextmanager
def transaction(path, write=False):
    db = sqlite3.connect(path, timeout=4, isolation_level=None)
    db.row_factory = sqlite3.Row
    try:
        db.execute("PRAGMA foreign_keys=ON")
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield db
        db.commit()
    finally:
        db.close()  # rollback on exceptions


def event(db, body):
    key = db.execute("INSERT INTO events(body) VALUES(?)", (encode(body),)).lastrowid
    if key % 128 == 0:
        db.execute("DELETE FROM events WHERE id <= ?", (key - 1024,))


def latest(db):
    return db.execute("SELECT COALESCE(MAX(id),0) FROM events").fetchone()[0]


def pending(path, since):
    with transaction(path) as db:
        return db.execute(
            "SELECT id,body FROM events WHERE id>? ORDER BY id LIMIT 128", (since,)
        ).fetchall()


def state(db):
    return json.loads(
        db.execute("SELECT score FROM match WHERE id='demo'").fetchone()[0]
    )


def unpack(row):
    return dict(
        json.loads(row["delivery"]), commentary=row["commentary"], ai=bool(row["ai"])
    )


def page(path, after, until, size=256):
    with transaction(path) as db:
        return [
            unpack(r)
            for r in db.execute(
                "SELECT * FROM balls WHERE seq>? AND seq<=? ORDER BY seq LIMIT ?",
                (after, until, size),
            )
        ]


def snapshot(db, s=None):
    s = s or state(db)
    old = db.execute("SELECT * FROM finished ORDER BY innings DESC LIMIT 1").fetchone()
    previous = None
    if old:
        previous = dict(
            score=json.loads(old["score"]), highlights=json.loads(old["highlights"])
        )
    return dict(
        id="demo",
        name="India vs Australia",
        teams=["IND", "AUS"],
        format="T20",
        venue="Wankhede Stadium, Mumbai",
        status="live",
        seq=s["seq"],
        innings=s["innings"],
        over=s["over"],
        score=s,
        previous=previous,
        nextPrediction=cricket.next_pick(s),
    )


def board(db):
    return [
        dict(r)
        for r in db.execute("""SELECT u.id AS userId,u.name,
            SUM(p.points) AS points,COUNT(*) AS played,SUM(p.points=10) AS correct
            FROM picks p JOIN users u ON u.id=p.user
            WHERE p.points IS NOT NULL AND p.void=0 GROUP BY p.user
            ORDER BY points DESC, correct DESC, u.id LIMIT 100""")
    ]


def append(db, s, outcome, seq, ts, seed=False):
    ball = cricket.deliver(s, outcome, seq, ts)
    line = variants(ball)[seq % 3]
    db.execute(
        "INSERT INTO balls(seq,innings,delivery,commentary) VALUES(?,?,?,?)",
        (seq, s["innings"], encode(ball), line),
    )
    if s["ended"]:
        db.execute(
            "INSERT INTO finished VALUES(?,?,?)",
            (s["innings"], encode(s), encode(highlights(s)[:3])),
        )
        db.execute(
            "UPDATE picks SET void=1 WHERE innings=? AND num>? AND points IS NULL",
            (s["innings"], s["over"]),
        )
    settled = False
    if ball["overComplete"] or s["ended"]:
        for bucket in cricket.BUCKETS:
            n = db.execute(
                """UPDATE picks SET points=? WHERE innings=? AND num=? AND bucket=?
                           AND points IS NULL AND void=0""",
                (
                    cricket.points(bucket, s["overRuns"]),
                    s["innings"],
                    s["over"],
                    bucket,
                ),
            ).rowcount
            settled = settled or n > 0
    ball.update(commentary=line, ai=False)
    if not seed:
        event(db, dict(ball, match=snapshot(db, s)))
        if settled:
            event(db, dict(type="leaderboard", leaderboard=board(db)))
    return ball


def init(path, interval, seed=52):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with transaction(path) as db:
        db.executescript(Path(__file__).with_name("schema.sql").read_text())
    with transaction(path, True) as db:
        if not db.execute("SELECT 1 FROM match").fetchone():
            # A reproducible opening spell, scored using exactly the same reducer as live play.
            rng = random.Random(36)
            s = cricket.new_innings()
            t = now()
            for i in range(1, seed + 1):
                append(db, s, cricket.draw(s, rng), i, t - (seed - i) * interval, True)
            db.execute(
                "INSERT INTO match VALUES('demo',?,?)", (encode(s), t + interval)
            )
        return latest(db)


def advance(path, interval, force=None):
    with transaction(path, True) as db:
        row = db.execute("SELECT score,due FROM match WHERE id='demo'").fetchone()
        ts = now()
        if force is None and row["due"] > ts:
            return None
        s = json.loads(row["score"])
        seq = s["seq"] + 1
        if s["ended"]:
            s = cricket.new_innings(s["innings"] + 1, s if s["innings"] % 2 else None)
        ball = append(db, s, force or cricket.draw(s), seq, ts)
        db.execute(
            "UPDATE match SET score=?,due=? WHERE id='demo'", (encode(s), ts + interval)
        )
        if seq % 256 == 0:
            db.execute("DELETE FROM sessions WHERE expires<?", (ts,))
        return ball, s


def update_ai(path, ball, line=None, summary=None):
    with transaction(path, True) as db:
        if line:
            db.execute(
                "UPDATE balls SET commentary=?,ai=1 WHERE seq=?", (line, ball["seq"])
            )
            event(
                db, dict(type="commentary", seq=ball["seq"], commentary=line, ai=True)
            )
        if summary:
            db.execute(
                "UPDATE finished SET highlights=? WHERE innings=?",
                (encode(summary), ball["innings"]),
            )
            event(db, dict(type="summary", innings=ball["innings"], highlights=summary))


def chats(db):
    rows = db.execute("""SELECT c.id,c.user AS userId,u.name,c.text,c.ts AS timestamp
            FROM chats c JOIN users u ON c.user=u.id ORDER BY c.id DESC LIMIT 60""").fetchall()
    return [dict(r) for r in reversed(rows)]
