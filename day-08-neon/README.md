# Day 8 — Christmas Party Fitting Room

An AI-powered personal wardrobe and virtual fitting room. This branch runs the React/Express app on Vercel, using Neon Postgres, Managed Better Auth, and Neon AI Gateway rather than Databricks Apps. The builder chat and prompts are in `conversation.json` and `prompts.md`.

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

Before use, configure the intended domain as a trusted domain in Neon Auth (allow localhost for development). Sign-up is email/password. For production follow [Neon's Auth checklist](https://neon.com/docs/auth/production-checklist), including email verification and a custom email provider. This direct browser-to-Neon Auth integration uses cross-site cookies; browsers that block third-party cookies may prevent sign-in. A same-origin auth proxy or custom shared domain is needed for those browsers.

The app verifies Neon-signed, 15-minute JWTs using the Auth JWKS, issuer and audience, and keeps them in an HttpOnly SameSite cookie for API and image requests. Databricks identity headers are ignored. Data is scoped by the verified Auth subject. Neon sessions and app JWTs are separate: a revoked or signed-out JWT can remain valid until its short expiry. Do not use this as a substitute for immediate session revocation. Existing Databricks user IDs do not map automatically to Neon users.

## Run locally

Use Node 22.23.4 or newer and Corepack. In `day-08-neon/`:

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm run typecheck
corepack pnpm run build
corepack pnpm run dev
```

Open http://localhost:8000, sign up or sign in, and add a photo. The dev server serves the built client; rebuild after client changes. Set `PORT` in `.env` to change the port. The database role must be able to create the `fitting` schema and tables on first use. Initialization runs under a Postgres advisory transaction lock. Database photos remain in Postgres; ensure the project has appropriate storage, backup and access policies.

For the stylist and vision calls, the default is `claude-opus-5-5`; image generation uses `gemini-3-1-flash-image`. Override `NEON_STYLIST_MODEL`, `NEON_VISION_MODEL`, and `NEON_IMAGE_MODEL` if necessary. Check the models enabled for your account using Neon's `/v1/models` endpoint before choosing overrides. Gateway requests may incur charges and send user photos and wardrobe details to the model provider; review the provider terms and privacy policy. The application does not implement a per-user cost limit, so restrict access and configure spend limits before making it public.

## Deploy to Vercel

1. Import this branch in Vercel and set the project root directory to `day-08-neon`. Use Node 22 or newer. `vercel.json` builds the Vite client and routes `/api/*` to the Express function. No deployment happens when building locally.
2. Add `DATABASE_URL` (pooled), `NEON_AUTH_BASE_URL`, `VITE_NEON_AUTH_URL` (the same public Auth URL), `NEON_AI_GATEWAY_BASE_URL`, and `NEON_AI_GATEWAY_TOKEN` as environment variables for the appropriate Vercel environments. Add model overrides if needed. Do not put credentials in client-prefixed variables. Vite embeds `VITE_NEON_AUTH_URL` during the build, so redeploy after changing it.
3. Add the deployed domain to Neon Auth trusted domains, review the production checklist and then deploy through the Vercel dashboard. Verify sign-up, sign-in, photo privacy, database routes and an AI operation.

Vercel request/response body limits (typically 4.5 MB) are lower than this app's local 25 MB Express limit, so larger photo uploads or returned images may fail; resize them before uploading or move image transport to object storage for production. Image work is awaited within the request rather than left in an in-process background queue; it can time out under Vercel's function duration limits, especially “restyle all.” Requests interrupted during processing are marked failed on a later cold start after 15 minutes. A durable queue and object storage are recommended for production. Function duration availability depends on the Vercel plan.
