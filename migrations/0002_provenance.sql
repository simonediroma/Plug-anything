-- M5: provenance of each skill. Seed rows predate PRs: backfilled to the project owner.
ALTER TABLE skills ADD COLUMN on_behalf_of TEXT NOT NULL DEFAULT 'simonediroma';
ALTER TABLE skills ADD COLUMN created_by_agent TEXT CHECK (created_by_agent IS NULL OR length(created_by_agent) <= 100);
ALTER TABLE skills ADD COLUMN origin_repo TEXT;
ALTER TABLE skills ADD COLUMN origin_commit TEXT;
ALTER TABLE skills ADD COLUMN source_urls TEXT NOT NULL DEFAULT '[]';
