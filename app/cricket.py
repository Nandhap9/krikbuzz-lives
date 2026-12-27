"""T20 scoring. One application of deliver() represents one attempted delivery."""

import random

TEAMS = {
    "IND": [
        "Rohit Sharma",
        "Shubman Gill",
        "Virat Kohli",
        "Suryakumar Yadav",
        "Rishabh Pant",
        "Hardik Pandya",
        "Ravindra Jadeja",
        "Axar Patel",
        "Kuldeep Yadav",
        "Jasprit Bumrah",
        "Arshdeep Singh",
    ],
    "AUS": [
        "Travis Head",
        "Mitchell Marsh",
        "Steve Smith",
        "Glenn Maxwell",
        "Josh Inglis",
        "Tim David",
        "Marcus Stoinis",
        "Pat Cummins",
        "Mitchell Starc",
        "Adam Zampa",
        "Josh Hazlewood",
    ],
}
BUCKETS = ("0-5", "6-10", "11+")
OUTCOMES = ("0", "1", "2", "3", "4", "6", "W", "Wd", "Nb")
LIMIT = 120


def overs(legal):
    return f"{legal // 6}.{legal % 6}"


def rate(runs, legal):
    return round(6 * runs / legal, 2) if legal else 0


def points(bucket, runs):
    actual = 0 if runs <= 5 else 1 if runs <= 10 else 2
    distance = abs(BUCKETS.index(bucket) - actual)
    return (10, 3, 0)[distance]


def batter(name):
    return dict(name=name, runs=0, balls=0, fours=0, sixes=0, out=False)


def new_innings(number=1, previous=None):
    team, opponent = ("IND", "AUS") if number % 2 else ("AUS", "IND")
    bowlers = [
        dict(name=TEAMS[opponent][i], runs=0, balls=0, wickets=0)
        for i in (8, 10, 7, 9, 6)
    ]
    return dict(
        innings=number,
        game=(number + 1) // 2,
        team=team,
        opponent=opponent,
        target=previous["runs"] + 1 if previous else None,
        runs=0,
        wickets=0,
        extras=0,
        legalBalls=0,
        overs="0.0",
        runRate=0,
        over=1,
        overRuns=0,
        thisOver=[],
        freeHit=False,
        ended=False,
        result="",
        striker=0,
        partner=1,
        bowler=0,
        partnership=0,
        partnershipBalls=0,
        batters=[batter(n) for n in TEAMS[team][:2]],
        bowlers=bowlers,
    )


def next_pick(s):
    """An over locks on its first attempt, even if it starts with an extra."""
    if s["ended"] or (s["over"] == 20 and s["thisOver"]):
        return dict(innings=s["innings"] + 1, over=1)
    ongoing = bool(s["thisOver"]) and s["legalBalls"] < s["over"] * 6
    return dict(
        innings=s["innings"],
        over=s["over"] + bool(s["thisOver"]),
        **({"ballsLeft": s["over"] * 6 - s["legalBalls"]} if ongoing else {}),
    )


def draw(s, rng=random):
    values = [31, 35, 9, 1, 11, 5, 0 if s["freeHit"] else 5, 2, 1]
    return rng.choices(OUTCOMES, weights=values)[0]


def deliver(s, outcome, seq, now):
    if s["ended"] or outcome not in OUTCOMES or (s["freeHit"] and outcome == "W"):
        raise ValueError("Invalid delivery")
    number = s["legalBalls"] // 6 + 1
    if number != s["over"]:
        s.update(over=number, overRuns=0, thisOver=[])
    bowler_index = (number - 1) % len(s["bowlers"])
    b = s["batters"][s["striker"]]
    p = s["bowlers"][bowler_index]
    legal = outcome not in ("Wd", "Nb")
    wicket = outcome == "W"
    bat = int(outcome) if outcome.isdigit() else 0
    total = bat + int(not legal)
    label = f"{number - 1}.{s['legalBalls'] % 6 + 1}"
    s["thisOver"].append(outcome)
    s["overRuns"] += total
    s["runs"] += total
    s["extras"] += int(not legal)
    s["legalBalls"] += int(legal)
    s["partnership"] += total
    s["partnershipBalls"] += int(legal)
    s["freeHit"] = outcome == "Nb" or (outcome == "Wd" and s["freeHit"])
    s["runRate"] = rate(s["runs"], s["legalBalls"])
    s["overs"] = overs(s["legalBalls"])
    b["runs"] += bat
    b["balls"] += int(outcome != "Wd")
    b["fours"] += int(bat == 4)
    b["sixes"] += int(bat == 6)
    p["runs"] += total
    p["balls"] += int(legal)
    p["wickets"] += int(wicket)
    if wicket:
        b["out"] = True
        s["wickets"] += 1
        s["partnership"] = s["partnershipBalls"] = 0
    chased = bool(s["target"] and s["runs"] >= s["target"])
    s["ended"] = s["wickets"] >= 10 or s["legalBalls"] >= LIMIT or chased
    over_done = legal and s["legalBalls"] % 6 == 0
    if over_done:
        s["lastOver"] = dict(over=number, runs=s["overRuns"])
    if s["ended"]:
        if chased:
            s["result"] = (
                f"{s['team']} won by {10 - s['wickets']} wicket{'s' if s['wickets'] != 9 else ''}"
            )
        elif s["target"]:
            diff = s["target"] - 1 - s["runs"]
            s["result"] = (
                f"{s['opponent']} won by {diff} run{'s' if diff != 1 else ''}"
                if diff
                else "Match tied"
            )
        else:
            s["result"] = f"{s['opponent']} need {s['runs'] + 1} to win"
    else:
        if wicket:
            s["striker"] = len(s["batters"])
            s["batters"].append(batter(TEAMS[s["team"]][s["striker"]]))
        if bool(bat % 2) != over_done:
            s["striker"], s["partner"] = s["partner"], s["striker"]
    s["bowler"] = (bowler_index + int(over_done and not s["ended"])) % len(s["bowlers"])
    s["seq"] = seq
    return dict(
        type="ball",
        matchId="demo",
        seq=seq,
        timestamp=now,
        innings=s["innings"],
        over=number,
        ball=label,
        team=s["team"],
        batter=b["name"],
        bowler=p["name"],
        outcome=outcome,
        runs=total,
        batRuns=bat,
        legal=legal,
        wicket=wicket,
        overRuns=s["overRuns"],
        overComplete=over_done,
        inningsComplete=s["ended"],
        score={k: s[k] for k in ("runs", "wickets", "legalBalls", "overs", "runRate")},
    )
