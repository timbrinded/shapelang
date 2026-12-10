-- Reclaim space before the storage migration.
DELETE FROM revisions WHERE created_at < now() - interval '1 year';
