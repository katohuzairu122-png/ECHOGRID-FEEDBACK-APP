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


def check_table(table, snapshot):
    schema = snapshot["tables"][f"public.{table}"]
    columns = set(query(f"SELECT attname FROM pg_attribute WHERE attrelid='public.{table}'::regclass AND attnum>0 AND NOT attisdropped").splitlines())
    expected = set(schema["columns"])
    if columns != expected:
        raise RuntimeError(f"Column mismatch on {table}: {columns ^ expected}")
    indexes = set(query(f"SELECT indexname FROM pg_indexes WHERE schemaname='public' AND tablename='{table}'").splitlines())
    if not set(schema["indexes"]).issubset(indexes):
        raise RuntimeError(f"Missing index on {table}")
    constraints = set(query(f"SELECT conname FROM pg_constraint WHERE conrelid='public.{table}'::regclass AND convalidated").splitlines())
    for kind in ("foreignKeys", "checkConstraints", "compositePrimaryKeys", "uniqueConstraints"):
        # PostgreSQL identifiers are limited to 63 bytes. These names are ASCII.
        if any(name[:63] not in constraints for name in schema.get(kind, {})):
            raise RuntimeError(f"Missing {kind} on {table}")


def main():
    provider = os.environ.get("TENTASHIP_SUPPLEMENTAL_PROVIDER")
    supplemental = (
        os.environ.get("CI") == "true"
        and os.environ.get("TENTASHIP_DISPOSABLE_CI") == "I_ACKNOWLEDGE"
        and (
            (provider == "circleci" and os.environ.get("CIRCLECI") == "true"
             and os.environ.get("CIRCLE_SHA1") == os.environ.get("TENTASHIP_SUPPLEMENTAL_SHA"))
            or (provider == "azure" and os.environ.get("TF_BUILD", "").lower() == "true"
                and os.environ.get("BUILD_REASON") == "Manual"
                and os.environ.get("BUILD_SOURCEVERSION") == os.environ.get("TENTASHIP_SUPPLEMENTAL_SHA"))
        )
        and bool(os.environ.get("TENTASHIP_SUPPLEMENTAL_SHA"))
        and subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
        == os.environ.get("TENTASHIP_SUPPLEMENTAL_SHA")
    )
    if os.environ.get("DATABASE_URL") != DATABASE or not (
        os.environ.get("GITHUB_ACTIONS") == "true" or supplemental
    ):
        raise RuntimeError("This gate requires an recognized hosted CI disposable service")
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
            if tag in TAGS:
                snapshot = json.loads(Path(f"drizzle/meta/{tag[:4]}_snapshot.json").read_text())
                for table in TAGS[tag]:
                    check_table(table, snapshot)
            print(f"Verified {tag} at ledger length {length}", flush=True)
    finally:
        journal.write_bytes(original)


if __name__ == "__main__":
    main()
