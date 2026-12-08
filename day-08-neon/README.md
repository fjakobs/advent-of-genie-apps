# Day 8 — Christmas Party Fitting Room

An AI-powered personal wardrobe and virtual fitting room. This branch runs the React/Express app on Vercel, using Postgres on Neon, Managed Better Auth, and Neon AI Gateway. See the [original app](../day-08/) for its builder history.

## Neon setup

You need a Neon project in an AI Gateway-supported region (currently US East Ohio, US East N. Virginia, Europe Frankfurt or Asia Pacific Singapore), with prepaid AI Gateway credits. Auth cannot be enabled if IP Allow or Private Networking is configured. Check the project's region and networking before applying changes. See [Neon AI Gateway](https://neon.com/docs/ai-gateway/get-started) and [Managed Better Auth](https://neon.com/docs/auth/overview).

In this directory, authenticate interactively, link your existing project, inspect the plan and apply it. **Review the plan before deploying**, especially on a shared or production branch; `neon.ts` declares Auth and AI Gateway. This links the default Neon branch; choose a suitable separate branch first if you do not intend to change production.

```sh
npx neon@latest login
npx neon@latest link -y --org-id org-dark-wildflower-52006914 --project-id muddy-credit-87503182 --no-config
npx neon@latest config plan --env .env
npx neon@latest deploy --env .env
npx neon@latest env pull --file .env
```

Create `.env` before linking (`touch .env && chmod 600 .env`). The CLI writes the **pooled** `DATABASE_URL`, `NEON_AUTH_BASE_URL`, and gateway variables there. Never commit or share its contents. The browser also needs the public Auth URL as `VITE_NEON_AUTH_URL` at build time; copy the value of `NEON_AUTH_BASE_URL` to that name in `.env` without exposing the other values. `DATABASE_URL_UNPOOLED`, if present, is not used by the app. `.env.example` lists variable names and model defaults.

Sign in with Google or email/password. This branch requires email verification with a code; the sign-in screen can request and verify the code. The production domain `https://aogc-fitting-room-neon.vercel.app` is in Neon Auth's trusted domains. For other domains add their exact origins under **Auth → Configuration → Domains**. For production follow [Neon's Auth checklist](https://neon.com/docs/auth/production-checklist), including a custom email provider. The direct browser-to-Neon Auth integration uses cross-site cookies; browsers that block third-party cookies may prevent sign-in. A same-origin auth proxy or custom shared domain is needed for those browsers.

### Approve accounts

1. Sign in yourself first. Your account will say **Waiting for approval**.
2. In Neon Console, select this project and its production branch, open **Auth → Users**, find your account and choose **⋮ → Make admin**. See [Neon's Admin documentation](https://neon.com/docs/auth/guides/plugins/admin).
3. Return to the app and select **Check again**, then **Manage access**. Find each person and choose **Approve**. Use **Revoke** to remove access. Administrators should verify the person's identity before approval; account creation alone is not approval. The page calls Neon's Better Auth admin `set-role` API with the administrator's own session. Neon independently enforces administrator permission.
4. Banned accounts cannot use the app even if approved. Neon's [Admin API](https://neon.com/docs/auth/guides/plugins/admin#ban-user) supports ban and unban. Access checks query the current role and ban state on each request, without caching.

The app verifies Neon-signed, 15-minute JWTs using the Auth JWKS, issuer and audience, and keeps them in an HttpOnly SameSite cookie. The JWT role is `authenticated` rather than the Better Auth user role, so the server reads the latter and `banned` from `neon_auth.user` using the verified subject on every protected request. Only the exact `approved` and `admin` roles are admitted. Data is scoped by that subject. Neon sessions and app JWTs are separate: a revoked or signed-out JWT can remain valid until its short expiry. Role revocation and bans take effect on the next request, but do not use this as a substitute for immediate session revocation. Existing user IDs from the original app do not map automatically to Neon users.

### Use your own Google OAuth client

Google currently uses Neon's **shared development credentials**, not a production Google app. To replace them, create a Google Cloud OAuth client of type **Web application**. In Neon Console select the project and production branch, go to **Settings → Auth → OAuth providers**, and choose **⋮ → Configure** for Google. Copy the displayed callback URL into Google Cloud's **Authorized redirect URIs**; its form is `{NEON_AUTH_BASE_URL}/callback/google` (not the Vercel app URL). Add the Vercel origin as an authorized JavaScript origin if requested. Paste the Google client ID and secret into the Neon Console dialog and select **Update**; do not share the secret in chat. See [Neon's OAuth setup](https://neon.com/docs/auth/guides/setup-oauth#production-setup).

## Run locally

Use Node 22.23.4 or newer and Corepack. In `day-08-neon/`:

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm run typecheck
corepack pnpm run build
corepack pnpm run dev
```

Open http://localhost:8000, sign up or sign in, and add a photo. The dev server serves the built client; rebuild after client changes. Set `PORT` in `.env` to change the port. The database role must be able to create the `fitting` schema and tables on first use. Initialization runs under a Postgres advisory transaction lock. The private `fitting-room-images` bucket stores images; Postgres stores object keys, MIME types, sizes and other metadata. Set `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, and `AWS_REGION` for the selected branch.

For the stylist and vision calls, the default is `gpt-5-5`; image generation uses `gemini-nano-banana-2-1`. Override `NEON_STYLIST_MODEL`, `NEON_VISION_MODEL`, and `NEON_IMAGE_MODEL` if necessary. Check the models enabled for your account using Neon's `/v1/models` endpoint before choosing overrides. Gateway requests may incur charges and send user photos and wardrobe details to the model provider; review the provider terms and privacy policy. The application does not implement a per-user cost limit, so restrict access and configure spend limits before making it public.

## Deploy to Vercel

The linked Vercel project deploys the `day-08-neon` branch to production on push.

1. Import this branch in Vercel and set the project root directory to `day-08-neon`. Use Node 22 or newer. `vercel.json` builds the Vite client and routes `/api/*` to the Express function. No deployment happens when building locally.
2. Add `DATABASE_URL` (pooled), `NEON_AUTH_BASE_URL`, `VITE_NEON_AUTH_URL` (the same public Auth URL), `NEON_AI_GATEWAY_BASE_URL`, `NEON_AI_GATEWAY_TOKEN`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_ENDPOINT_URL_S3`, and `AWS_REGION` as environment variables for the appropriate Vercel environments. Add model overrides if needed. Do not put credentials in client-prefixed variables. Vite embeds `VITE_NEON_AUTH_URL` during the build, so redeploy after changing it.
3. Add the deployed domain to Neon Auth trusted domains, review the production checklist and then deploy through the Vercel dashboard. Verify sign-up, sign-in, photo privacy, database routes and an AI operation.

Image work is awaited within the request rather than left in an in-process background queue; it can time out under Vercel's function duration limits, especially “restyle all.” Requests interrupted during processing are marked failed on a later cold start after 15 minutes. A durable queue is recommended for production. Function duration availability depends on the Vercel plan.

## Image storage and migration

The bucket is private. Images are stored at `users/<verified-subject>/<kind>/<uuid>.<ext>`. The authenticated, approval-gated image routes check the owner's database row and return a 60-second presigned GET; the browser never receives a public bucket URL. Deletion queues the referenced keys transactionally, removes their objects, and retries a failed cleanup on the user's next approved API request. Account deletion removes the user's prefix. A previously issued GET remains valid for up to 60 seconds unless its object is deleted.

Browser images upload directly to the bucket, not through Vercel. The server issues a two-minute presigned PUT with a fixed content type and exact size (maximum 8 MiB), then HEAD-checks and copies it to a new immutable key before the upload can be attached to a row. Browser JPEG preparation uses a max edge of 1,024 or 1,536 pixels; no byte-size assumption is required. Unused uploads are removed opportunistically when the user starts another upload after their 30-minute expiry. Do not make the bucket public.

The initializer adds metadata columns and relaxes legacy BYTEA NOT NULL constraints for key-only writes. It runs an idempotent copy-and-verify migration under a database advisory lock and table locks: each legacy byte buffer is uploaded, read back and SHA-256 checked before its key is recorded. New writes use only object storage. Existing BYTEA columns are intentionally retained until the separate drop step.

**Production cutover:** the old app requires the BYTEA columns. Do not drop them before the new version is deployed and verified. Let old in-flight requests finish, then run `corepack pnpm run db:migrate-images` against the intended branch, followed by `corepack pnpm run db:drop-legacy-bytes`. Both use `DATABASE_URL` from the environment (or `.env`), never a hard-coded branch. The first command rechecks and verifies the copy. The second independently checks that every row has a key with a matching object size and type, then drops legacy byte columns in a separate transaction. Run these with branch-specific credentials, ensure the target is correct, and back up the database first.
