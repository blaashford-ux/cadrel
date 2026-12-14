-- What each print edition laid out as (docs/FORMAT-PLAN.md, F7): the final page count, trim, paper, bleed and ISBN of an edition Write exported,
-- written to the Studio after the export so the Cover Designer (and Launch) can read the wrap size and spine from here, whether or not the Write
-- folder is on their computer. One row per book file and edition, replaced by each export. (`edition` is the catalogue's table, so this one is
-- `edition_spec`.) `book_key` is the Write project's folder name and the manuscript's path in it, "/" separated.

CREATE TABLE edition_spec (
  studio_id TEXT NOT NULL,
  book_key TEXT NOT NULL,
  edition_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT '',
  trim TEXT NOT NULL DEFAULT '',
  paper TEXT NOT NULL DEFAULT '',
  bleed INTEGER NOT NULL DEFAULT 0,
  pages INTEGER,
  isbn TEXT NOT NULL DEFAULT '',
  made_at TEXT NOT NULL,
  published_at TEXT NOT NULL,
  published_by TEXT NOT NULL,
  PRIMARY KEY (studio_id, book_key, edition_id)
);
CREATE INDEX edition_spec_isbn ON edition_spec (studio_id, isbn);
