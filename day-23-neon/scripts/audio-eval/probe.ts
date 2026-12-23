/** Dev-only: run the audio transport probe against the live gateway with the agent's CLI profile. */
import { devCredentials } from '../eval/creds';
import { RestGateway } from '../../server/audioEval/gateway';
import { probeAll, probeRoute } from '../../server/audioEval/probe';
import { ROUTE_ORDER, type RouteId } from '../../server/audioEval/listeners';

const creds = devCredentials(process.env.EVAL_PROFILE ?? 'user');
const gw = new RestGateway(creds.host, creds.token);
const arg = process.argv[2];
const only: RouteId | undefined = ROUTE_ORDER.find((r) => r === arg);
const r = only ? await probeRoute(gw, only) : await probeAll(gw, new URL(creds.host.startsWith('http') ? creds.host : `https://${creds.host}`).hostname);
console.log(JSON.stringify(r, null, 1));
