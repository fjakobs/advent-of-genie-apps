# Lexi

Learn. Remember. Repeat. Lexi turns vocabulary lists into spaced-repetition practice, with photo-based extraction, memory tricks, example sentences, and answer grading. The mobile-first interface supports English, Dutch, and German.

## Stack

- React and Express, deployed with the `day-13-neon` directory as the Vercel root.
- Neon Postgres for vocabulary, cards, preferences, and review history. The server applies additive, idempotent schema setup at startup under an advisory lock.
- Neon Auth for Google or email/password sign-in with email OTP verification. A verified JWT establishes an HTTP-only app session. Every protected request checks the current user role and ban status in Postgres. Only approved users and admins can use the app; an admin can approve or revoke access in Lexi.
- Private Neon Object Storage for textbook photos, separated by verified user ID. Uploads are presigned for two minutes and limited to 8 MiB; the server checks their size and type and copies them to fresh keys. Image requests require an approved session and row ownership before a 60-second signed download. Database triggers queue image deletion and failed deletions are retried on later requests. In-flight copies are tracked so interrupted copies can be cleaned up after expiry; cleanup of staging keys is delayed beyond the PUT lifetime.
- Neon AI Gateway for extraction, sentences and memory tricks (`claude-opus-5-5`), and answer grading (`claude-haiku-4-5`). The server omits temperature for compatibility. Set optional `NEON_MODEL` and `NEON_GRADER_MODEL` to override these IDs after checking the gateway's model list and vision support.

The page photos and their contents are sent to the model provider during extraction. Review privacy and provider terms, add gateway credits and set spend controls before inviting users. Approval is not a per-user spending limit.

## Local development

Use Node 24 and pnpm 11. The project must be in a region supporting the AI Gateway. Use a separate, non-production Neon branch: branches inherit their parent's data, Auth users, and objects, so never branch from production data without an appropriate isolation plan.

From this directory, for an existing project:

```sh
npx -y pnpm@11 install
npx neon@latest link --org-id <org-id> --project-id <project-id> -y --no-env-pull --no-config
npx neon@latest config plan
# Review the plan before applying it to the default production branch.
npx neon@latest deploy --no-env-pull -y
umask 077 && touch .env
npx neon@latest checkout dev --create --env .env
npx neon@latest env pull --branch dev --service postgres,auth,object-storage,ai-gateway --file .env
npx neon@latest status
```

In `.env`, set the public `VITE_NEON_AUTH_URL` to the same branch's `NEON_AUTH_BASE_URL`. Do not print or share the file. Confirm Postgres, Auth, storage and gateway values all belong to `dev`; checkout does not overwrite unrelated AWS variables. Enable localhost in Neon Auth for development. Configure Google and email/password with OTP verification; Neon's shared development providers are not production configuration.

```sh
npx -y pnpm@11 build
npx -y pnpm@11 start
# Open http://localhost:8000
```

`pnpm dev` starts the TypeScript server; run `build:client` after client changes. Use `pnpm typecheck` and `pnpm test` for checks. Tests also compile the function as unbundled Node ESM and verify its health and signed-out API routes. The server's `/health` returns JSON, and `/api/me` returns 401 while signed out.

Sign in once and make the first administrator in Neon Console → Auth → Users → Make admin. Verify each person's identity before approving them. Configure exact trusted origins (not a wildcard for `vercel.app`) and real Google OAuth and email-provider credentials for production. Direct browser-to-Neon Auth relies on cross-site cookies; browsers blocking them need a same-origin proxy or shared domain.

## Vercel

Create a Git-connected project with **Root Directory** and **Production Branch** both set to `day-13-neon`. No Vercel project or push is created by this repository. The configuration builds the client and routes `/health` and `/api/*` to the server function. Add the following variables for the appropriate environment; mark credentials sensitive and never put secret values in `VITE_` variables:

- `DATABASE_URL` (pooled)
- `NEON_AUTH_BASE_URL`, `VITE_NEON_AUTH_URL` (the same public Auth URL, embedded at build time)
- `NEON_AI_GATEWAY_BASE_URL`, `NEON_AI_GATEWAY_TOKEN`
- `AWS_REGION`, `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`
- Optional: `NEON_MODEL`, `NEON_GRADER_MODEL`

Configure the exact Vercel origin in Neon Auth and rebuild after changing `VITE_NEON_AUTH_URL`. Test signed-out, pending, approved, revoked and banned sessions, per-user photo isolation, uploading/deleting images, and an AI request before use. The frontend performs direct browser PUTs to storage, so the storage endpoint must permit the app's origin and `Content-Type` on PUT. Large AI requests can reach function duration limits.

### Previews

Do not expose production credentials or Auth users to previews. There is no automated per-PR isolation here. Until an isolation workflow is implemented and verified, create a separate Neon branch per PR, configure all of its Postgres/Auth/storage/gateway variables as Vercel Preview variables scoped to that exact Git branch before deploying, register the exact preview Auth origin, and remove those variables and the Neon branch when the PR closes. Never expose credentials to untrusted fork code. The Neon Vercel integration alone does not provision all storage and gateway variables per branch.

## Data removal and cleanup

Settings → Delete learning data deletes the user's modules, reviews, preferences and photo records and attempts to remove their objects. This does not delete the Neon Auth account. Before deleting an account in Neon Console, have the user delete their learning data while still approved; verify object cleanup before removing their Auth user. Deletions are queued transactionally and retried when that user next uses the app. Expired uploads are removed on the user's next protected request, rather than by a scheduled worker. As yet there is no background sweeper for inactive users, no atomic coordination with an externally deleted Auth account, and account deletion can race with an outstanding presigned PUT. Operators should arrange lifecycle/periodic cleanup and audit storage before production use.
