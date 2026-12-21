# Day 21 — Santa's Mailroom — Christmas Wishes Through Time

An archive of 2,676 children's letters to Santa Claus printed in the Denton Record-Chronicle between 1909 and 1923. The Mailroom browses and searches the letters, the Time Machine charts how Christmas wishes changed over fifteen years, and sixteen letters are shown next to their original newspaper scans. This branch runs the app on Vercel with Postgres on Neon; see the [original app](../day-21/) for the Databricks version and its builder history.

This port is public and read-only: no sign-in, nothing stored per visitor, and no AI calls (the Databricks version's Dear Santa matching is left out). Wishes marked as found by AI come from the enrichment done when the archive was built.

- **Stack:** React (Vite) client, Express API (`server/app.ts`) on a Vercel function (`api/index.ts`), `pg` against Neon Postgres. Charts use ECharts.
- **Data:** `data/archive-snapshot.json.gz`, the same snapshot as the Databricks version. On the first API request of each instance, `server/archiveSeed.ts` creates `santa_letters_history.mailroom_letters_synced` and `mailroom_mentions_synced` and loads the snapshot if its version isn't loaded yet (under an advisory lock).

## Local development

```bash
npx neon@latest login
npx neon@latest link --org-id org-dark-wildflower-52006914 --project-id quiet-field-93885737 --no-env-pull --no-config
touch .env && npx neon@latest checkout dev --create --env .env
pnpm install
pnpm build
pnpm start            # http://localhost:8000
```

Use the `dev` branch locally, never production credentials.

## Production

Vercel project `aogc-mailroom-neon`, Root Directory `day-21-neon`, deploys on every push to the `day-21-neon` branch. Its only environment variable is `DATABASE_URL`, the pooled connection string of the Neon project's default branch. `/health` returns `{"ok":true}`.
