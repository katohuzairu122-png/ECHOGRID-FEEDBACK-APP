-- Prevent INSERT OR REPLACE from deleting prior evidence even without recursive triggers.
CREATE TRIGGER tecc_access_no_replace BEFORE INSERT ON tecc_access_events
WHEN EXISTS (SELECT 1 FROM tecc_access_events WHERE id = NEW.id)
BEGIN SELECT RAISE(ABORT, 'append only'); END;
