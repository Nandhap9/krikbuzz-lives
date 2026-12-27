import random
import unittest
from app.cricket import deliver, draw, new_innings, next_pick, points, overs


class Cricket(unittest.TestCase):
    def test_illegal_first_attempt_locks(self):
        s = new_innings()
        self.assertEqual(next_pick(s)["over"], 1)
        for i, v in enumerate(["Wd", "Nb", "Wd", "4", "0", "1", "2", "0", "W"]):
            ball = deliver(s, v, i + 1, 1000)
            self.assertEqual(next_pick(s)["over"], 2)
            if i == 2:
                self.assertTrue(s["freeHit"])
                self.assertEqual(s["overs"], "0.0")
                self.assertEqual(s["runRate"], 0)
                with self.assertRaises(ValueError):
                    deliver(s, "W", 0, 1)
        self.assertTrue(ball["overComplete"])
        self.assertEqual(
            (s["overs"], s["runs"], s["wickets"], s["extras"], s["runRate"]),
            ("1.0", 10, 1, 3, 10),
        )
        self.assertEqual(s["striker"], 0)
        self.assertEqual(s["bowler"], 1)
        self.assertEqual(deliver(s, "0", 10, 1)["ball"], "1.1")
        self.assertEqual(s["overRuns"], 0)

    def test_buckets(self):
        for runs, want in [
            (0, [10, 3, 0]),
            (5, [10, 3, 0]),
            (6, [3, 10, 3]),
            (10, [3, 10, 3]),
            (11, [0, 3, 10]),
        ]:
            self.assertEqual([points(x, runs) for x in ("0-5", "6-10", "11+")], want)

    def test_full_innings_and_chase(self):
        s = new_innings()
        for i in range(120):
            deliver(s, "0", i, 0)
        self.assertTrue(s["ended"])
        self.assertEqual(s["overs"], "20.0")
        self.assertEqual(next_pick(s), {"innings": 2, "over": 1})
        t = new_innings(2, s)
        deliver(t, "Wd", 121, 0)
        self.assertTrue(t["ended"])
        self.assertEqual(t["runs"], 1)
        self.assertEqual(t["legalBalls"], 0)
        self.assertEqual(next_pick(t)["innings"], 3)
        s = new_innings()
        for i in range(10):
            deliver(s, "W", i, 0)
        self.assertEqual(s["wickets"], 10)
        self.assertTrue(s["ended"])

    def test_many_scorecards_reconcile(self):
        rng = random.Random(541)
        for game in range(25):
            s = new_innings()
            for i in range(300):
                deliver(s, draw(s, rng), i, 0)
                self.assertEqual(
                    s["runs"], sum(x["runs"] for x in s["batters"]) + s["extras"]
                )
                self.assertEqual(s["runs"], sum(x["runs"] for x in s["bowlers"]))
                self.assertEqual(s["legalBalls"], sum(x["balls"] for x in s["bowlers"]))
                self.assertEqual(s["overs"], overs(s["legalBalls"]))
                self.assertLessEqual(max(x["balls"] for x in s["bowlers"]), 24)
                if s["ended"]:
                    break
            self.assertTrue(s["ended"])
