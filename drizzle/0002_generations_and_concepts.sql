DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE generations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  source_title TEXT NOT NULL,
  source_type TEXT NOT NULL,
  audience TEXT NOT NULL,
  language TEXT NOT NULL,
  source_input TEXT NOT NULL,
  source_url TEXT,
  basis TEXT NOT NULL,
  reading TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE concepts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  generation_id INTEGER NOT NULL,
  parent_id INTEGER,
  variant_note TEXT,
  title TEXT NOT NULL,
  format TEXT NOT NULL,
  duration_min INTEGER NOT NULL,
  duration_reason TEXT NOT NULL,
  audience_fit TEXT NOT NULL,
  hook TEXT NOT NULL,
  dimensions TEXT NOT NULL,
  prompt TEXT NOT NULL,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
