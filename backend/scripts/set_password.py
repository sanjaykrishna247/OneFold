"""Sets the OneFold sign-in in the project's .env: LOGIN_EMAIL and a salted hash of the password (never the
password itself), plus a SESSION_SECRET if there is none. Run with `make password`."""
import getpass
import re
import secrets
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.auth import hash_password  # noqa: E402

ENV = Path(__file__).resolve().parents[2] / ".env"


def put(text: str, key: str, value: str) -> str:
    line = f"{key}={value}"
    if re.search(rf"(?m)^{key}=", text):
        return re.sub(rf"(?m)^{key}=.*$", lambda _: line, text)
    return text.rstrip("\n") + "\n" + line + "\n"


def main() -> None:
    email = input("Sign-in email: ").strip().lower()
    if sys.stdin.isatty():
        password = getpass.getpass("Password (not shown): ")
        if password != getpass.getpass("Same password again: "):
            sys.exit("The two passwords differ. Nothing was changed.")
    else:  # piped in, e.g. from a deploy script
        password = sys.stdin.readline().rstrip("\n")
    if "@" not in email or len(password) < 8:
        sys.exit("Use a real email and a password of at least 8 characters. Nothing was changed.")
    text = ENV.read_text() if ENV.exists() else ""
    text = put(text, "LOGIN_EMAIL", email)
    text = put(text, "LOGIN_PASSWORD_HASH", hash_password(password))
    if not re.search(r"(?m)^SESSION_SECRET=\S", text):
        text = put(text, "SESSION_SECRET", secrets.token_urlsafe(32))
    ENV.write_text(text)
    print("✓ Sign-in saved to .env (the password is stored only as a hash). Restart the server to use it.")


if __name__ == "__main__":
    main()
