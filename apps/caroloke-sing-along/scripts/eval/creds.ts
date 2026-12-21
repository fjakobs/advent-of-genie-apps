/** Dev-only: gateway credentials from the agent's Databricks CLI profile (never shipped). */
import { execFileSync } from 'node:child_process';
import { z } from 'zod';

const Env = z.object({ env: z.object({ DATABRICKS_HOST: z.string(), DATABRICKS_TOKEN: z.string() }) });

export function devCredentials(profile = process.env.EVAL_PROFILE ?? 'group') {
  const out = execFileSync('databricks', ['auth', 'env', '--profile', profile], { encoding: 'utf8' });
  const env = Env.parse(JSON.parse(out)).env;
  return { host: env.DATABRICKS_HOST, token: env.DATABRICKS_TOKEN };
}
