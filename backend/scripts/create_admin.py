"""Create an admin account, or promote an existing user to admin.

Registration through the API always creates normal users (nobody can make themselves an
admin). The first admin is therefore created here, by someone with access to the server:

    .venv\\Scripts\\python -m scripts.create_admin --email admin@example.com --username admin

The password is asked for interactively (it is not shown, nor stored in shell history).
For an existing user just give --username; the role is changed to admin.
"""
from __future__ import annotations

import argparse
import getpass
import sys

from pydantic import ValidationError

from app.core.security import hash_password, utcnow
from app.schemas.auth import RegisterRequest
from pipeline.common import get_sync_db


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--username", required=True)
    ap.add_argument("--email")
    ap.add_argument("--password-stdin", action="store_true",
                    help="read the password from standard input (for scripts)")
    args = ap.parse_args()
    db = get_sync_db()
    username = args.username.strip().lower()
    existing = db.users.find_one({"username": username})
    if existing:
        db.users.update_one({"_id": existing["_id"]}, {"$set": {"role": "admin", "is_active": True}})
        print(f"'{username}' is now an admin.")
        return
    if not args.email:
        sys.exit("New account: --email is required")
    password = sys.stdin.readline().rstrip("\n") if args.password_stdin else getpass.getpass("Password: ")
    try:
        body = RegisterRequest(email=args.email, username=username, password=password)
    except ValidationError as exc:
        sys.exit("Invalid input: " + "; ".join(e["msg"] for e in exc.errors()))
    db.users.insert_one({"email": body.email, "username": body.username,
                         "password_hash": hash_password(body.password), "role": "admin",
                         "is_active": True, "created_at": utcnow(), "last_login": None})
    print(f"Admin '{body.username}' created.")


if __name__ == "__main__":
    main()
