CREATE TABLE ai_artifacts (
  id TEXT PRIMARY KEY,
  content TEXT,
  retry_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE ai_usage (
  feature TEXT PRIMARY KEY,
  minute INTEGER NOT NULL,
  requests INTEGER NOT NULL,
  state TEXT NOT NULL,
  updated INTEGER NOT NULL
);
