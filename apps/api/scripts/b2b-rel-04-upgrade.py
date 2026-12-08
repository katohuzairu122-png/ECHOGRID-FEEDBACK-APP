"""Exercise each commercial upgrade on the existing CI job's empty Postgres service."""
import hashlib
import json
import os
from pathlib import Path
import subprocess

DATABASE = "postgresql://echogrid:echogrid@localhost:5432/echogrid_test"
TAGS = {
    "0150_b2b_commercial_catalogue": ["b2b_commercial_profiles", "b2b_commercial_listings"],
    "0151_b2b_commercial_contacts": ["b2b_commercial_contacts"],
    "0152_b2b_inquiry_threads": ["b2b_commercial_blocks", "b2b_inquiries", "b2b_inquiry_preferences"],
}


def query(sql):
    return subprocess.check_output(
        ["psql", "-XAt", "-v", "ON_ERROR_STOP=1", DATABASE, "-c", sql], text=True
    ).strip()


def main():
    if os.environ.get("DATABASE_URL") != DATABASE or os.environ.get("GITHUB_ACTIONS") != "true":
        raise RuntimeError("This gate requires the disposable GitHub Actions service")
    if query("SELECT current_database()='echogrid_test' AND to_regclass('drizzle.__drizzle_migrations') IS NULL") != "t":
        raise RuntimeError("Expected an empty CI database")
    journal = Path("drizzle/meta/_journal.json")
    original = journal.read_bytes()
    metadata = json.loads(original)
    entries = metadata["entries"]
    first = next(i for i, entry in enumerate(entries) if entry["tag"] == next(iter(TAGS)))
    if [e["tag"] for e in entries[first:first + len(TAGS)]] != list(TAGS):
        raise RuntimeError("Commercial migrations are missing or out of order")
    try:
        for length in range(first, first + len(TAGS) + 1):
            entry = entries[length - 1]
            tag = entry["tag"]
            journal.write_text(json.dumps({**metadata, "entries": entries[:length]}))
            subprocess.run(["pnpm", "db:migrate"], check=True)
            digest = hashlib.sha256(Path(f"drizzle/{tag}.sql").read_bytes()).hexdigest()
            ledger = query("SELECT count(*) OVER (), created_at, hash FROM drizzle.__drizzle_migrations ORDER BY id DESC LIMIT 1")
            if ledger != f"{length}|{entry['when']}|{digest}":
                raise RuntimeError(f"Ledger mismatch after {tag}")
            for table in TAGS.get(tag, []):
                if query(f"SELECT to_regclass('public.{table}') IS NOT NULL") != "t":
                    raise RuntimeError(f"Missing {table} after {tag}")
            print(f"Verified {tag} at ledger length {length}", flush=True)
    finally:
        journal.write_bytes(original)


if __name__ == "__main__":
    main()
