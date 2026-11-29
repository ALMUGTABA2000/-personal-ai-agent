# Personal AI Agent — Free Completion Pack

## Files
- `app.js`: connects the existing Arabic RTL interface to Supabase Auth and tables.
- `.github/workflows/pages.yml`: deploys the repository to GitHub Pages.
- `supabase/schema.sql`: creates the four tables and per-user RLS policies.

## Required setup
1. In Supabase SQL Editor, run `supabase/schema.sql`.
2. Enable Email auth in Supabase.
3. In the app, enter only the Supabase project URL and anon/public key.
4. Never put the `service_role` key in browser code.

## Publish
Enable GitHub Pages using GitHub Actions in repository Settings → Pages. The workflow deploys on pushes to `main`.

## Important limitation
This is a secure starter workspace with login and CRUD for projects, tasks, memories, and an approvals list. It does not yet call external AI models or perform external actions. Those require a server-side gateway and provider credentials; no secret key belongs in this static frontend.
