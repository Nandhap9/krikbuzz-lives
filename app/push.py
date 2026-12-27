"""Web Push is opt-in. Only the known browser push services may be contacted."""

import asyncio
import base64
import json
import os
from urllib.parse import urlsplit
import requests
from pywebpush import webpush, WebPushException
from cryptography.hazmat.primitives.asymmetric.ec import SECP256R1, generate_private_key
from cryptography.hazmat.primitives.serialization import (
    Encoding,
    PublicFormat,
    PrivateFormat,
    NoEncryption,
)
from .store import transaction, encode


def b64(data):
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def generate():
    key = generate_private_key(SECP256R1())
    return (
        b64(
            key.public_key().public_bytes(Encoding.X962, PublicFormat.UncompressedPoint)
        ),
        b64(key.private_bytes(Encoding.DER, PrivateFormat.PKCS8, NoEncryption())),
    )


def enabled():
    return bool(
        os.getenv("VAPID_SUBJECT")
        and os.getenv("VAPID_PRIVATE_KEY")
        and os.getenv("VAPID_PUBLIC_KEY")
    )


def trusted(endpoint):
    try:
        u = urlsplit(endpoint)
        return (
            u.scheme == "https"
            and u.netloc
            in (
                "fcm.googleapis.com",
                "updates.push.services.mozilla.com",
                "web.push.apple.com",
                "push.services.mozilla.com",
            )
            and u.path.startswith("/")
            and "\\" not in endpoint
        )
    except ValueError:
        return False


class Direct(requests.Session):
    def request(self, *args, **kwargs):
        kwargs["allow_redirects"] = False
        return super().request(*args, **kwargs)


def send(subscription, message):
    try:
        with Direct() as session:
            webpush(
                subscription,
                encode(message),
                os.environ["VAPID_PRIVATE_KEY"],
                {"sub": os.environ["VAPID_SUBJECT"]},
                ttl=25,
                timeout=4,
                requests_session=session,
            )
        return True
    except WebPushException as exc:
        return getattr(exc.response, "status_code", 0) not in (404, 410)
    except (ValueError, requests.RequestException, KeyError):
        return False


async def notify(path, ball):
    with transaction(path) as db:
        rows = db.execute("SELECT * FROM pushes").fetchall()
    message = dict(
        title=f"Wicket! {ball['team']} {ball['score']['runs']}/{ball['score']['wickets']}",
        body=ball["commentary"],
        seq=ball["seq"],
    )
    slots = asyncio.Semaphore(6)

    async def one(row):
        async with slots:
            if not await asyncio.to_thread(
                send, json.loads(row["subscription"]), message
            ):
                with transaction(path, True) as db:
                    db.execute(
                        "DELETE FROM pushes WHERE endpoint=?", (row["endpoint"],)
                    )

    await asyncio.gather(*(one(r) for r in rows), return_exceptions=True)


if __name__ == "__main__":
    public, private = generate()
    print(f"VAPID_PUBLIC_KEY={public}\nVAPID_PRIVATE_KEY={private}")
