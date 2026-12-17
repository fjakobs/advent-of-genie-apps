import { AppBridge, PostMessageTransport, getToolUiResourceUri } from '@modelcontextprotocol/ext-apps/app-bridge';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';

/** A minimal MCP Apps host, the way Genie One drives a tool with an interactive view. */

export function contentText(content: unknown): string {
  if (!Array.isArray(content)) return '';
  return content
    .map((c: unknown) => (c && typeof c === 'object' && 'text' in c && typeof c.text === 'string' ? c.text : ''))
    .join('\n');
}

export async function connectClient(): Promise<Client> {
  const c = new Client({ name: 'mcp-preview-host', version: '1.0.0' });
  await c.connect(new StreamableHTTPClientTransport(new URL('/mcp', window.location.origin)));
  return c;
}

type Handlers = {
  onSize: (height: number) => void;
  onLog: (line: string) => void;
};

export async function openView(
  frame: HTMLIFrameElement,
  client: Client,
  tool: string,
  args: Record<string, unknown>,
  { onSize, onLog }: Handlers,
): Promise<{ bridge: AppBridge; text: string }> {
  const target = frame.contentWindow;
  if (!target) throw new Error('view frame is not ready');
  const { tools } = await client.listTools();
  const def = tools.find((t) => t.name === tool);
  const uri = def ? getToolUiResourceUri(def) : undefined;
  if (!uri) throw new Error(`${tool} has no UI resource`);

  const result = CallToolResultSchema.parse(await client.callTool({ name: tool, arguments: args }));
  onLog(`model called ${tool}`);
  const resource = await client.readResource({ uri });
  const first = resource.contents[0];
  const html = first && 'text' in first ? first.text : '';

  const bridge = new AppBridge(
    client,
    { name: 'MCP preview host', version: '1.0.0' },
    { serverTools: {}, logging: {}, openLinks: {}, updateModelContext: { text: {} } },
    { hostContext: { theme: window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light' } },
  );
  bridge.addEventListener('initialized', () => {
    void bridge.sendToolInput({ arguments: args });
    void bridge.sendToolResult(result);
  });
  bridge.addEventListener('sizechange', ({ height }) => {
    if (height) onSize(height);
  });
  bridge.onupdatemodelcontext = (params) => {
    onLog(`context update: ${contentText(params.content)}`);
    return Promise.resolve({});
  };
  bridge.onopenlink = ({ url }) => {
    onLog(`view asked to open ${url}`);
    window.open(url, '_blank', 'noopener');
    return Promise.resolve({});
  };
  await bridge.connect(new PostMessageTransport(target, target));
  frame.srcdoc = html;
  return { bridge, text: contentText(result.content) };
}
