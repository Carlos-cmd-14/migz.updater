# A little space for our days

A gentle, invite-only shared journal for Geia and me. Both people can leave
dated notes; the other person's timeline stays tucked away until the reader
chooses to open it. This static site uses Supabase for passwordless sign-in and
shared storage.

## Supabase setup

The `geia-shared-journal` project is provisioned in Southeast Asia (Singapore).
The schema and row-level security policies are in `supabase-schema.sql`, and
the public project URL and publishable key are configured in `app-config.js`.
The Supabase Auth Site URL and redirect allowlist include the GitHub Pages
address and `http://localhost:8000/**`.

Before either person can use the journal:

1. Each person signs in once through the site using their email. Uninvited
   accounts cannot read or write journal data.
2. In Supabase **Authentication → Users**, copy each account's user ID.
3. In the SQL Editor, insert those two IDs into `journal_members`, replacing
   the example IDs and display name:

   ```sql
   insert into public.journal_members (user_id, display_name, journal_role)
   values
     ('OWNER_AUTH_USER_UUID', 'Me', 'owner'),
     ('GEIA_AUTH_USER_UUID', 'Geia', 'geia');
   ```

4. Refresh the site. The owner and Geia accounts can now add notes and read the
   shared journal.

The browser key in `app-config.js` is a publishable key, not a secret. Never
put a Supabase `service_role` or secret key in frontend code. The database
policies are essential: only the two user IDs explicitly added to
`journal_members` can read journal data, and each user can add entries only
under their own account.

## Local preview

Run `python -m http.server 8000` from this folder and open
`http://localhost:8000`. Opening `index.html` directly as a `file://` URL will
not work because the app uses JavaScript modules.
