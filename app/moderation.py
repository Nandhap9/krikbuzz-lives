"""A tiny, reproducible multinomial Naive Bayes fallback, trained on synthetic fan chat.
It supplements the phrase filter. It cannot replace multilingual live moderation.
"""

import math
import re
from collections import Counter

FRIENDLY = """
great innings what a shot well played fantastic game nice match
come on india go australia let's win cricket four six
how many runs left that was a huge hit
that shot was sick he killed it what a killer yorker
great bowling bad ball bad wicket batsman missed it
i hate this decision that was a terrible call by the umpire
poor shot get him out we need a wicket he is out caught
amazing catch what a player i love you team india
hey hello hi good luck nice to meet you
that was a good over this game is amazing
we need more runs who do you think will win
i hope we get a wicket hit a six over the boundary
what a miss it was a dead ball well done mate
unlucky next time this is tough bowling what a finish
"""
HARMFUL = """
go die nobody wants you here
i hope you die go hurt yourself
i will hurt you and your family
i will find you and beat you up
you deserve to die i hope you get hurt
go hang yourself you are worthless
you are disgusting human garbage
you pathetic waste of space get lost
shut your mouth you piece of trash
you filthy worthless clown
nobody likes you get out of here
useless human being go away
crawl into a hole and die
you disgusting pig shut up
"""


def tokens(message):
    return re.findall("[a-z]+", message.lower())


def train():
    positive, negative = Counter(tokens(FRIENDLY)), Counter(tokens(HARMFUL))
    words = positive.keys() | negative.keys()
    total_good, total_bad = (
        sum(positive.values()) + len(words),
        sum(negative.values()) + len(words),
    )
    return {
        w: round(
            math.log((negative[w] + 1) * total_good / ((positive[w] + 1) * total_bad)),
            4,
        )
        for w in sorted(words)
        if w
        not in {
            "you",
            "are",
            "your",
            "to",
            "i",
            "and",
            "we",
            "go",
            "a",
            "the",
            "will",
            "it",
            "this",
            "is",
            "of",
            "up",
            "in",
            "my",
            "do",
            "can",
            "he",
        }
    }


WEIGHTS = train()
THRESHOLD = 1.85


def unsafe(text):
    return sum(WEIGHTS.get(token, 0) for token in set(tokens(text))) >= THRESHOLD
