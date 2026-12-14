-- Dedicated TECC D1 database ONLY; never run on Neon or a shared application DB.
CREATE TABLE tecc_access_events (
 id TEXT PRIMARY KEY NOT NULL,
 occurred_at INTEGER NOT NULL CHECK (occurred_at > 0),
 actor_digest TEXT NOT NULL CHECK (length(actor_digest)=64 AND actor_digest NOT GLOB '*[^0-9a-f]*'),
 route TEXT NOT NULL CHECK (route IN ('/','/architecture','/development','/infrastructure','/database','/diagnostics','/incidents','/releases','/security','/integrations','/recovery','/audit','other')),
 decision TEXT NOT NULL CHECK (decision IN ('allowed','scope-denied','method-denied','unknown-route'))
);
CREATE INDEX tecc_access_time_idx ON tecc_access_events(occurred_at,decision);
CREATE TRIGGER tecc_access_no_update BEFORE UPDATE ON tecc_access_events BEGIN SELECT RAISE(ABORT,'append only'); END;
CREATE TRIGGER tecc_access_no_delete BEFORE DELETE ON tecc_access_events BEGIN SELECT RAISE(ABORT,'append only'); END;
