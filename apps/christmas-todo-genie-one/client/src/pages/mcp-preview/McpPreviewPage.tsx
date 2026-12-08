import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from '@databricks/appkit-ui/react';
import type { AppBridge } from '@modelcontextprotocol/ext-apps/app-bridge';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { useEffect, useRef, useState } from 'react';
import { localToday } from '../home/data';
import { connectClient, openView } from './host';

/**
 * Developer preview of the MCP App views: acts as a minimal MCP Apps host (like Genie One),
 * calls a tool on this app's /mcp server and renders its interactive view in a sandboxed iframe.
 * Only routed in development.
 */

type Demo = { tool: string; label: string; args: Record<string, unknown> };

const demos: Demo[] = [
  { tool: 'show_task_list', label: 'What do I need to do today?', args: { due: 'today_or_overdue', status: 'open' } },
  { tool: 'show_task_list', label: 'Show all tasks', args: {} },
  { tool: 'show_task_board', label: 'Show my task board', args: {} },
  { tool: 'show_progress', label: 'How ready am I for Christmas?', args: {} },
];

export default function McpPreviewPage() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const clientRef = useRef<Client | null>(null);
  const bridgeRef = useRef<AppBridge | null>(null);
  const [height, setHeight] = useState(480);
  const [log, setLog] = useState<{ id: string; text: string }[]>([]);
  const [toolText, setToolText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const addLog = (line: string) =>
    setLog((l) => [{ id: `${Date.now()}-${Math.random()}`, text: `${new Date().toLocaleTimeString()} ${line}` }, ...l].slice(0, 30));

  useEffect(() => {
    return () => {
      void bridgeRef.current?.close();
      void clientRef.current?.close();
    };
  }, []);

  async function client(): Promise<Client> {
    if (clientRef.current) return clientRef.current;
    const c = await connectClient();
    clientRef.current = c;
    return c;
  }

  function run(demo: Demo) {
    const frame = frameRef.current;
    if (!frame) return;
    setBusy(true);
    setError('');
    void bridgeRef.current?.close();
    client()
      .then((c) =>
        openView(frame, c, demo.tool, { ...demo.args, today: localToday() }, {
          onSize: (h) => setHeight(Math.min(Math.max(h, 200), 1400)),
          onLog: addLog,
        }),
      )
      .then(({ bridge, text }) => {
        bridgeRef.current = bridge;
        setToolText(text);
      })
      .catch((err: unknown) => {
        console.error('[mcp-preview]', err);
        setError("Couldn't open that view. Check the server output.");
      })
      .finally(() => setBusy(false));
  }

  return (
    <div className="min-h-screen bg-background p-4 text-foreground sm:p-8">
      <div className="mx-auto max-w-[1100px] space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold">Genie One view preview</h1>
          <Badge variant="outline">Development only</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          Simulates how Genie One calls this app&apos;s tools and shows their interactive views. Changes save to the same
          list as the to-do app.
        </p>
        <div className="flex flex-wrap gap-2">
          {demos.map((d) => (
            <Button key={d.label} variant="outline" size="sm" disabled={busy} onClick={() => run(d)}>
              {d.label}
            </Button>
          ))}
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px]">
          <div className="max-w-[760px] overflow-hidden rounded-xl border border-border">
            <iframe
              ref={frameRef}
              title="MCP App view"
              sandbox="allow-scripts allow-forms allow-same-origin"
              className="block w-full border-0"
              style={{ height }}
            />
          </div>
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Text the model received</CardTitle>
              </CardHeader>
              <CardContent>
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs">{toolText || '—'}</pre>
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Conversation updates</CardTitle>
                <CardDescription className="text-xs">What the view tells the chat when you change something.</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="max-h-64 space-y-1 overflow-auto text-xs" aria-live="polite">
                  {log.length === 0 ? <li className="text-muted-foreground">Nothing yet.</li> : log.map((l) => <li key={l.id}>{l.text}</li>)}
                </ul>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
