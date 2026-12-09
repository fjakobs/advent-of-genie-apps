import { HttpError, requireEnv, type WsPost } from './security';

interface McpTool {
  name: string;
  description?: string;
  inputSchema?: { properties?: Record<string, unknown>; required?: string[] };
}

type JsonObject = Record<string, unknown>;

function isObject(v: unknown): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

let rpcId = 1;

/** One JSON-RPC call to the Unity Gateway Slack MCP service, as the signed-in principal. */
async function mcpCall(post: WsPost, method: string, params: JsonObject): Promise<JsonObject> {
  const service = requireEnv('SLACK_MCP_SERVICE');
  const res = await post(`/ai-gateway/mcp-services/${encodeURIComponent(service)}`, { jsonrpc: '2.0', id: rpcId++, method, params }, 'application/json, text/event-stream');
  const text = res.text;
  let payload: unknown = null;
  if (res.contentType.includes('text/event-stream')) {
    const dataLines = text
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => l.slice(5).trim())
      .filter(Boolean);
    const last = dataLines.at(-1);
    payload = last ? JSON.parse(last) : null;
  } else {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  if (!res.ok) {
    console.error(`[slack-mcp] ${method} HTTP ${res.status}: ${text.slice(0, 500)}`);
    throw new HttpError(502, res.status === 401 || res.status === 403 ? 'Slack is not signed in for this identity. Sign in to the Slack MCP in Unity Gateway and try again.' : `Slack MCP returned HTTP ${res.status}.`, text.slice(0, 500));
  }
  if (!isObject(payload)) throw new HttpError(502, 'Slack connection returned an unreadable response.');
  if (isObject(payload.error)) {
    const raw = typeof payload.error.message === 'string' ? payload.error.message : JSON.stringify(payload.error);
    console.error(`[slack-mcp] ${method} error: ${raw.slice(0, 500)}`);
    let message = /HTTP 401|UNAUTHENTICATED|not found for the connection/i.test(raw)
      ? 'Slack is not signed in for this identity. Sign in to the Slack MCP in Unity Gateway and try again.'
      : raw;
    try {
      const inner: unknown = JSON.parse(raw);
      if (isObject(inner) && typeof inner.message === 'string') message = inner.message;
    } catch {
      // raw message is not JSON; keep it.
    }
    throw new HttpError(502, message);
  }
  return isObject(payload.result) ? payload.result : {};
}

function toolText(result: JsonObject): string {
  const content = Array.isArray(result.content) ? result.content : [];
  return content
    .map((c) => (isObject(c) && typeof c.text === 'string' ? c.text : ''))
    .join('\n')
    .trim();
}

function propNames(tool: McpTool): string[] {
  return Object.keys(tool.inputSchema?.properties ?? {});
}

export interface SlackPublishResult {
  ok: boolean;
  connection: string;
  channel: string;
  toolName: string;
  channelId: string | null;
  responseText: string;
  permalink: string | null;
  steps: string[];
}

export async function publishToSlack(post: WsPost, message: string): Promise<SlackPublishResult> {
  const connection = requireEnv('SLACK_MCP_SERVICE');
  const channel = requireEnv('SLACK_CHANNEL');
  const steps: string[] = [];

  const listed = await mcpCall(post, 'tools/list', {});
  const tools: McpTool[] = (Array.isArray(listed.tools) ? listed.tools : []).filter(
    (t): t is McpTool => isObject(t) && typeof t.name === 'string',
  );
  steps.push(`Connected to ${connection}: ${tools.length} Slack tools available`);

  const send = tools.find((t) => /send_message|post_message|chat_post|send_slack_message/i.test(t.name) && !/draft|schedul/i.test(t.name));
  if (!send) throw new HttpError(502, 'The Slack connection exposes no message-sending tool.');
  const props = propNames(send);
  const channelKey = props.find((p) => /channel/i.test(p)) ?? 'channel_id';
  const textKey = props.find((p) => /^(text|message|content|markdown_text|body)$/i.test(p)) ?? props.find((p) => /text|message/i.test(p) && p !== channelKey) ?? 'text';

  let channelId: string | null = /^[CGD][A-Z0-9]{8,}$/.test(channel) ? channel : null;
  if (!channelId) {
    const bare = channel.replace(/^#/, '').toLowerCase();
    const esc = bare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const near = new RegExp(`#${esc}\\s*\\n[^#]*?\\bID:\\**\\s*([CGD][A-Z0-9]{8,})`, 'i');
    const listTool = tools.find((t) => /list_user_channels|channels_list|list_channels/i.test(t.name));
    if (listTool) {
      const listed = toolText(await mcpCall(post, 'tools/call', { name: listTool.name, arguments: {} }));
      channelId = near.exec(listed.replace(/\\n/g, '\n'))?.[1] ?? null;
    }
    if (!channelId) {
      const search = tools.find((t) => /search_channels/i.test(t.name));
      if (search) {
        const found = toolText(
          await mcpCall(post, 'tools/call', { name: search.name, arguments: { natural_language_query: bare, keywords: [bare], response_format: 'concise' } }),
        );
        channelId = near.exec(found.replace(/\\n/g, '\n'))?.[1] ?? null;
      }
    }
    if (!channelId) throw new HttpError(404, `Slack channel ${channel} was not found, or this Slack account is not a member of it.`);
    steps.push(`Resolved ${channel} to channel ${channelId}`);
  }

  const result = await mcpCall(post, 'tools/call', {
    name: send.name,
    arguments: { [channelKey]: channelId ?? channel, [textKey]: message },
  });
  const responseText = toolText(result);
  const isError = result.isError === true || /"ok"\s*:\s*false|not_in_channel|channel_not_found/i.test(responseText.slice(0, 300));
  steps.push(`${send.name} ${isError ? 'reported an error' : 'completed'}`);
  const permalink = /https:\/\/[^\s"')]+slack\.com\/archives\/[^\s"')]+/.exec(responseText)?.[0] ?? null;

  return {
    ok: !isError,
    connection,
    channel: process.env.SLACK_CHANNEL_NAME?.trim() || channel,
    toolName: send.name,
    channelId,
    responseText: responseText.slice(0, 2000),
    permalink,
    steps,
  };
}
