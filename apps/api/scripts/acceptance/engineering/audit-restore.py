"""Synthetic SQLite schema/backup proof only; never connects to Cloudflare or Neon."""
from pathlib import Path
import sqlite3
import tempfile

migrations = Path(__file__).resolve().parent / 'audit-migrations'

def deny(connection, sql, values=()):
    try:
        connection.execute(sql, values)
    except sqlite3.IntegrityError:
        connection.rollback()
        return
    connection.rollback()
    raise AssertionError('forbidden audit mutation succeeded')

with tempfile.TemporaryDirectory(prefix='tecc-audit-') as tmp:
    with sqlite3.connect(':memory:') as source, sqlite3.connect(Path(tmp) / 'restore.db') as restored:
        for migration in sorted(migrations.glob('*.sql')):
            source.executescript(migration.read_text(encoding='utf-8'))
        source.execute('INSERT INTO tecc_access_events VALUES (?, ?, ?, ?, ?)', ('synthetic-event', 1, 'a' * 64, '/audit', 'allowed'))
        source.commit()
        source.backup(restored)
        expected = source.execute('SELECT * FROM tecc_access_events ORDER BY id').fetchall()
        for db in (source, restored):
            assert db.execute('PRAGMA integrity_check').fetchone() == ('ok',)
            deny(db, "UPDATE tecc_access_events SET decision='scope-denied'")
            deny(db, 'DELETE FROM tecc_access_events')
            deny(db, 'INSERT OR REPLACE INTO tecc_access_events VALUES (?, ?, ?, ?, ?)', ('synthetic-event', 2, 'b' * 64, '/audit', 'scope-denied'))
            deny(db, 'INSERT INTO tecc_access_events VALUES (?, ?, ?, ?, ?)', ('invalid-digest', 2, 'z' * 64, '/audit', 'allowed'))
            assert db.execute('SELECT * FROM tecc_access_events ORDER BY id').fetchall() == expected
        print('PASS: SQLite backup/restore, integrity, immutable events, duplicate replacement and invalid digest denial')
