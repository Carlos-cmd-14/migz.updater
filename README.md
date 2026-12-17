# Migz and Geia's journal

A private day journal for me, with the option to share it with Geia when I'm
ready. The site uses a server-checked password and Supabase for storage.

## Supabase setup

The `geia-shared-journal` project is provisioned in Southeast Asia (Singapore).
The database schema is in `supabase-schema.sql`, and the project URL and
publishable key are configured in `app-config.js`.

To configure the password lock:

1. Apply `supabase-schema.sql` in the Supabase SQL Editor.
2. Deploy `supabase/functions/journal/index.ts` as an Edge Function named
   `journal`. Turn off **Verify JWT** for this function, as the function checks
   the password itself. `supabase/config.toml` records the same setting for CLI
   deployments.
3. In **Edge Functions → Secrets**, set `JOURNAL_PASSPHRASE` to a unique
   passphrase with at least 16 characters. Do not put it in this repository or
   send it in chat.
4. Keep the existing owner row in `journal_members`. The function uses it as
   the database author ID.

The passphrase is checked by the Edge Function and is never stored in the
website source. It stays in memory in the browser until the journal is locked
or the page is closed. Five incorrect attempts from the same IP lock access
for 15 minutes.

This is one shared password, not separate identities. Anyone who knows it can
read both timelines and choose whether a note is labeled as Migz or Geia. Share
it only when ready. The browser key in `app-config.js` is publishable. Never
put a Supabase `service_role` or secret key in frontend code.

## Local preview

Run `python -m http.server 8000` from this folder and open
`http://localhost:8000`. Opening `index.html` directly as a `file://` URL will
not work because the app uses JavaScript modules.
