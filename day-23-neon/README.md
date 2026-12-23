# Day 23 — MerryMix (Neon + Vercel)

The [MerryMix](../day-23/) sing-along running on Vercel with Postgres, Auth and the AI Gateway on Neon. The app is the same as the Databricks version: Sing Along, reading sheet-music photos, Remix chat and arrangements, the private library and the audio evaluation loop. See the Databricks version for the builder history.

- **Access:** Neon Auth (Google or email with a verification code) plus admin approval. Every API route checks the verified Neon user and their role in `neon_auth.user`; pending, revoked and banned users get 403. The first admin is made in Neon Console → Auth → Users → Make admin. Admins approve people under **Manage access** (bottom right).
- **AI:** the router calls the same models through the Neon AI Gateway (`server/routing/router.ts`): names without the `system.ai.` prefix, the Responses API (`/openai/v1/responses`) for GPT models and chat completions for Gemini and Claude. The gateway token stays on the server. Add credits and a spend limit in Neon; approval alone doesn't cap cost.
- **Storage:** songs, arrangements, uploads and scans in Postgres (`caroloke` schema), scoped by the verified user id.
- **Neon project:** `caroloke-sing-along` (`shiny-dew-22464522`, aws-eu-central-1), branch `main` for production and `dev` for local work. `neon.ts` declares Auth and the AI Gateway.
- **Vercel project:** `aogc-caroloke-neon`, https://aogc-caroloke-neon.vercel.app, with Root Directory `day-23-neon`; it deploys to production on every push to the `day-23-neon` branch (`git push origin day-23-neon:day-23-neon`). The trusted Auth domain is that exact origin.

## Differences from the Databricks version

- `server/app.ts`, `server/auth.ts`, `server/db.ts` and `api/index.ts` replace AppKit's server and Lakebase plugins; `client/src/AuthGate.tsx` adds sign-in; `client/src/components/ui.tsx` and `client/src/base.css` replace AppKit UI.
- Work that continues after a response (reading a scan, Compose jobs, audio evaluation) runs under Vercel's `waitUntil` (`server/background.ts`). Job progress lives in the function instance's memory, as in the original. It relies on Vercel reusing the instance (Fluid compute); a poll that lands on another instance sees the scan's saved state.
- Functions are capped at 300 seconds on the Hobby plan, so a long scan (handwritten music especially) can be cut off.
- Photos are resized to at most 2,400 px (JPEG quality 0.88) before upload, to stay under Vercel's 4.5 MB request limit.

## Local development

```bash
npx neon@latest link --org-id org-dark-wildflower-52006914 --project-id shiny-dew-22464522 --no-env-pull --no-config
touch .env && npx neon@latest checkout dev --create --env .env
echo "VITE_NEON_AUTH_URL=<NEON_AUTH_BASE_URL of the dev branch>" >> .env
pnpm install
pnpm build
pnpm start            # http://localhost:8000
```

Allow localhost in Neon Auth for local sign-in. Never use production credentials locally.
