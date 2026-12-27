"""Run from a trusted terminal. No public endpoint can grant administrative privileges."""

import argparse
import getpass
import os
from dotenv import load_dotenv
from .auth import Signup, hasher
from .store import transaction, init


def main():
    load_dotenv()
    parser = argparse.ArgumentParser(description="Create a new moderator account")
    parser.add_argument("email")
    args = parser.parse_args()
    path = os.getenv("DB_PATH", "data/live.sqlite3")
    init(path, 2500)
    password = getpass.getpass("Admin password (12+ characters) ")
    if len(password) < 12 or password != getpass.getpass("Repeat password "):
        raise SystemExit("Passwords must match and contain at least 12 characters.")
    admin = Signup(email=args.email, password=password, name="Match admin")
    with transaction(path, True) as db:
        if db.execute("SELECT 1 FROM users WHERE email=?", (admin.email,)).fetchone():
            raise SystemExit(
                "This address is already registered. Choose an unused address."
            )
        db.execute(
            "INSERT INTO users(name,email,secret,role) VALUES(?,?,?,'admin')",
            (admin.name, admin.email, hasher.hash(password)),
        )
    print("Created admin account.")


if __name__ == "__main__":
    main()
