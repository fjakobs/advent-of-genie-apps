---
name: neon-conversion
description: Port an Advent of Genie Apps Databricks AppKit app to Neon and Vercel. Use when asked to convert or port a published app to Neon and Vercel.
---

# Port an app to Neon and Vercel

Use the Christmas Party Fitting Room port on branch `day-08-neon` as the reference.
Keep the original Databricks app in `day-NN/`; put the independent port in
`day-NN-neon/` on branch `day-NN-neon`. Set that folder as the Vercel project root.
The reference branch is separate from `main`; inspect it with `git show`, not by
switching the current checkout.

## Checklist

1. Ask before creating Neon or Vercel resources and before any push. Prefer
   `neon login` and `vercel login`; do not use or mint bare API tokens without permission.
2. Create the port branch from `origin/main`, not local `main`, to avoid exposing
   unpublished app names. Copy the published app into the new port folder.
3. Strip Databricks and AppKit integration; replace auth, Postgres, AI calls,
   deployment, and platform UI dependencies. Keep the original app unchanged.
4. Provision the Neon project and isolated branches; declare resources in `neon.ts`.
5. Add Neon Auth, verified identity, admin approval, and user-scoped data access.
6. Replace model calls with Neon AI Gateway; set credits and spend controls.
7. Replace database image bytes with private Neon Object Storage where needed.
8. Plan and test migrations and the production cutover before dropping old data.
9. Configure the Vercel project, environment, routing, and Git production branch.
10. Isolate PR previews; the day 8 workflow is a design, not implemented automation.
11. Run the checks below, including a mobile test.

Mobile-first redesign and removing the collection header were separate requests for
day 8. Do those only if requested for the new port.

## Replace the platform

- Remove `app.yaml`, `databricks.yml`, `appkit.plugins.json`, AppKit plugins,
  type generation and UI packages, Lakebase and OBO wiring, and Databricks names
  from the port's UI and product docs. A historical link to the original is fine.
- Replace the AppKit server and Lakebase query layer with Express and a small `pg`
  pool, Databricks identity with verified Neon Auth, and serving calls with the AI
  Gateway. Replace AppKit UI components with local components. Adapt other app
  resources individually; do not assume every app uses only these services.
- Preserve behavior and data ownership. Old Databricks user IDs do not automatically
  map to Neon users. Plan any data and identity migration explicitly.

## Neon project and branches

Read https://neon.com/get-started/prompt.md and the Neon agent skill. The requested
command is `npx skills use https://github.com/neondatabase/agent-skills --skill neon`.
The skill was reported HIGH risk by Snyk; inspect the source and any scanner output
before following it or running downloaded instructions. Ask before installing or
executing third-party code. Check current CLI help before using changing commands.

- Declare `auth: true`, `aiGateway: true`, and private buckets in `neon.ts`.
  Review `neon config plan` before `neon deploy`. Check region support, networking,
  and AI Gateway credits before provisioning.
- Use the default branch for production and a separate `dev` branch for local work.
  From the app directory, `neon checkout dev --create --env .env` creates a branch
  and applies the declared policy. Pull branch services with
  `neon env pull --branch dev --service postgres,auth,object-storage,ai-gateway --file .env`.
  The `--file` path is relative to the current directory. Check `neon status`.
- Link without pulling production credentials; use `--no-env-pull` on initial link.
  An existing checkout is not reconciled with `neon.ts`. Confirm Postgres, Auth,
  bucket, and gateway credentials all belong to the selected branch. Checkout can
  leave unrelated AWS variables unchanged. Set `VITE_NEON_AUTH_URL` to the same
  public Auth URL for the branch and rebuild after changing it.
- Neon branches inherit their parent's data, Auth users and objects. Treat copies as
  sensitive; isolate or anonymize them. Never put production credentials in local
  development or preview environments.
- Never commit or upload `.env*` (except a secret-free `.env.example`), `.neon`,
  or `.vercel`. Do not print secret values. If pnpm is missing, `npx -y pnpm@10`
  was useful in the conversion; honor the app's pinned package-manager version
  and Node requirement instead if they differ. Day 8 now pins pnpm 11.

## Auth and approval

Use Neon Auth (managed Better Auth), Google OAuth and email/password with email OTP
verification. Day 8 uses shared Google development credentials; configure a real
OAuth client and email provider for production. Configure exact trusted origins
and enable **Allow Localhost** for local development when needed. Avoid a wildcard
for all of `vercel.app`. Direct browser-to-Neon Auth uses cross-site cookies;
browsers blocking third-party cookies need a same-origin proxy or shared domain.

Verify Neon JWTs against JWKS, issuer and audience on the server; use the verified
subject for all user data. On each protected request read `role` and `banned` from
`neon_auth.user`: permit only `approved` or `admin`, reject pending users with 403,
and deny banned users regardless of role. Fail closed if the lookup fails. Expose
an access-status route so a signed-in pending user can see the waiting screen.

Provide an admin page that uses the admin's own Better Auth session to call
`/admin/set-role`. Verify each person's identity before approval. For the first
admin, sign in and use Neon Console → Auth → Users → ⋮ → Make admin. Check admin
access on each branch; users may be inherited from the parent, not necessarily new.

## AI Gateway and storage

Neon AI Gateway is OpenAI-compatible. Inspect `/v1/models` for enabled models.
Day 8 uses `gemini-nano-banana-2-1` for images and `gpt-5-5` for chat and vision.
Use the gateway URL and token only on the server. Add prepaid credits and spend
limits; approval alone does not impose a per-user cost limit. Review privacy and
provider terms before sending user data or images.

For image-heavy apps, use a private S3-compatible Neon bucket, not Postgres BYTEA:

- Key objects as `users/<verified-sub>/<kind>/<uuid>.<ext>`. Store metadata and
  keys in Postgres; authorize every operation against the verified owner.
- Issue a two-minute presigned PUT with fixed type and size, capped at 8 MiB.
  Confirm with HEAD, copy to a fresh immutable final key, and verify the copy
  before attaching it to a row. Limit JSON requests to 128 KiB.
- After session, approval and row ownership checks, redirect downloads to a
  60-second presigned GET. Never expose public bucket URLs.
- Queue replaced and deleted keys transactionally with a database trigger; retry
  object deletion. Expire unused uploads and clean up objects on account deletion.

## Migration safety

For an existing Neon BYTEA deployment, back up first. Keep startup schema changes
compatible with old code: add columns and relax legacy `NOT NULL` constraints, but
never drop legacy columns on startup. Day 8 also copies and verifies old bytes
under locks; test the cost and locking impact with representative data.

1. Quiesce old writers, then run `db:migrate-images` on the intended branch.
   Copy and read back each object, verifying its SHA-256 before recording its key.
2. Deploy and verify the key-based version; let old in-flight requests finish.
   Re-run `db:migrate-images` to catch and verify any late legacy writes.
3. Only then run `db:drop-legacy-bytes`. Verify every key, size and MIME type
   before the separate drop transaction. Dropping first breaks the old deployment.

Require an explicit `MIGRATION_BRANCH_ID`, and check it against both Postgres
`neon.branch_id` and the storage endpoint before doing either operation. Require
complete branch credentials in the process environment; do not implicitly load a
local `.env` during production migration. The day 8 scripts implement these guards.
This BYTEA migration does not migrate identities or data out of Lakebase by itself.

## Vercel and previews

- Connect Git and set both Production Branch and Root Directory to `day-NN-neon`.
  Use a `.vercelignore` to exclude credentials, local state, build outputs, and
  builder history. Configure client build output and API rewrites in `vercel.json`.
- Add pooled Postgres, Auth, AI Gateway and object-storage variables in the right
  Vercel environment. Feed secrets to `vercel env add` through stdin, never argv
  or output. For example, `printf '%s' "$VALUE" | vercel env add NAME production`.
  Mark secrets sensitive. Only public Auth URLs belong in `VITE_` variables.
- Day 8 uses a Git-connected production deploy on every branch push. The ports
  with a push exception in `CLAUDE.md` are `day-08-neon`, `day-13-neon`,
  `day-21-neon` and `day-23-neon`: after asking the user, use `git push origin day-NN-neon:day-NN-neon`,
  never `--force`. A new port needs explicit user permission and a `CLAUDE.md`
  update before any push.
- Create the Vercel project with its Git repository and Root Directory in one call:
  `vercel api /v11/projects -X POST --input <json>` with `name`, `rootDirectory`,
  `framework: null` and `gitRepository: {type: "github", repo}`. Set the production
  branch only after the branch exists on GitHub:
  `vercel api /v9/projects/<id>/branch -X PATCH --input <json>` with `{"branch": "day-NN-neon"}`.
- A port that's a public, read-only archive (day 21) needs no Auth, approval or AI
  Gateway; `neon.ts` can be `defineConfig({})`. Ship read-only data as a committed
  snapshot and load it lazily on the first API request under an advisory lock
  (`day-21-neon/server/archiveSeed.ts`, `server/app.ts`). In `vercel.json`, add
  `includeFiles` for the snapshot so the function bundle contains it.
  Check current Vercel plan limits; monitoring on Hobby was reported unavailable,
  and long-running image requests can hit function timeouts.
- Do not expose production variables to previews. The reference has **no PR
  workflow yet**. Its chosen design is a reviewed GitHub Action that creates a
  Neon branch per PR, provisions and verifies Auth, bucket and gateway from
  `neon.ts`, sets branch-scoped Vercel Preview variables before deploy, and
  deletes the branch and variables on PR close. It needs Neon GitHub integration
  or `NEON_API_KEY` and `NEON_PROJECT_ID`, plus scoped Vercel credentials such as
  `VERCEL_TOKEN`. Do not expose secrets to untrusted fork code.
- Until automation is built and verified, create one Neon branch per PR, scope
  all Preview variables to the exact Git branch before deployment, register its
  exact Auth origin, and manually remove variables and branch on close. Neon's
  Vercel integration alone does not supply per-branch bucket and gateway values.

## Verify

- Check `/health` returns 200 with the expected JSON, and a protected API returns
  401 while signed out. Ensure Vercel routes `/health` to the server; day 8's
  catch-all serves the SPA there, so an HTML 200 alone is not a health check.
- Sign in, see the waiting screen and a 403 on a protected API, approve as admin,
  then verify the app works. Test revocation, bans, and another user's data access.
- Upload and download an image; test owner isolation and deletion. Exercise an AI
  operation and verify branch-specific resources without exposing credentials.
- Test on mobile, plus local and deployed sign-in. Run the app's typecheck, tests,
  and build. Verify preview isolation and cleanup before enabling automation.

## Reference

Read paths from `day-08-neon` with `git show day-08-neon:<path>`:

- `day-08-neon/README.md`, `neon.ts`, `package.json`, `vercel.json`, `.vercelignore`.
- `day-08-neon/server/auth.ts`, `app.ts`, and `client/src/AuthGate.tsx` for access.
- `day-08-neon/server/ai.ts`, `storage.ts`, `routes.ts`, and `deletions.ts`.
- `day-08-neon/server/db.ts`, `migration.ts`, and `migrate-cli.ts` for cutover.
