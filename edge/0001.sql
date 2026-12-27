CREATE TABLE clock (id INTEGER PRIMARY KEY, epoch INTEGER NOT NULL, bump INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE balls (seq INTEGER PRIMARY KEY, frame INTEGER NOT NULL, ts INTEGER NOT NULL, choice INTEGER);
--> statement-breakpoint
CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, secret TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan','admin')));
--> statement-breakpoint
CREATE TABLE sessions (digest TEXT PRIMARY KEY, uid INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE chats (id INTEGER PRIMARY KEY, uid INTEGER NOT NULL REFERENCES users(id), text TEXT NOT NULL, ts INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX chat_limit ON chats(uid,ts);
--> statement-breakpoint
CREATE TABLE picks (uid INTEGER NOT NULL REFERENCES users(id), innings INTEGER NOT NULL, num INTEGER NOT NULL, bucket TEXT NOT NULL, settle INTEGER NOT NULL, award INTEGER NOT NULL, void INTEGER NOT NULL, PRIMARY KEY(uid,innings,num));
--> statement-breakpoint
CREATE INDEX picks_due ON picks(settle);
--> statement-breakpoint
CREATE TABLE summaries (innings INTEGER PRIMARY KEY, items TEXT NOT NULL);
