# Geia's journal

A private day journal for me, with the option to share it with Geia when I'm
ready. The site uses Supabase for email sign-in and shared storage.

## Supabase setup

The `geia-shared-journal` project is provisioned in Southeast Asia (Singapore).
The schema and row-level security policies are in `supabase-schema.sql`, and
the public project URL and publishable key are configured in `app-config.js`.
The Supabase Auth Site URL and redirect allowlist include the GitHub Pages
address and `http://localhost:8000/**`.

To use the journal privately for now:

1. Sign in through the site using the owner's email. Supabase creates the
   account when the sign-in link is requested.
2. In Supabase **Authentication → Users**, copy the owner's user ID.
3. In the SQL Editor, add the owner to `journal_members`, replacing the
   example ID:

   ```sql
   insert into public.journal_members (user_id, display_name, journal_role)
   values ('OWNER_AUTH_USER_UUID', 'Me', 'owner')
   on conflict (user_id) do nothing;
   ```

   The owner can add notes and read them. Other accounts cannot access the
   journal until they are added.

When ready to share it with Geia:

1. Geia signs in once through the site using her email, then opens the
   sign-in link.
2. In Supabase **Authentication → Users**, copy her user ID.
3. Add her as a member in the SQL Editor:

   ```sql
   insert into public.journal_members (user_id, display_name, journal_role)
   values ('GEIA_AUTH_USER_UUID', 'Geia', 'geia')
   on conflict (user_id) do nothing;
   ```

4. Refresh the site. Both accounts can now add notes and read the shared
   journal.

The browser key in `app-config.js` is a publishable key, not a secret. Never
put a Supabase `service_role` or secret key in frontend code. The database
policies are essential: only the two user IDs explicitly added to
`journal_members` can read journal data, and each user can add entries only
under their own account.

## Local preview

Run `python -m http.server 8000` from this folder and open
`http://localhost:8000`. Opening `index.html` directly as a `file://` URL will
not work because the app uses JavaScript modules.
