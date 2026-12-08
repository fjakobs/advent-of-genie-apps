import { Alert, AlertDescription, AlertTitle, Button, Skeleton, Tabs, TabsList, TabsTrigger } from '@databricks/appkit-ui/react';
import { ExternalLink, RefreshCw, Star, TriangleAlert, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { viewNames, type ViewName } from './model';
import { ProgressView } from './ProgressView';
import { TaskBoardView } from './TaskBoardView';
import { TaskListView } from './TaskListView';
import { useTodoBridge } from './useTodoBridge';

const viewLabels: Record<ViewName, string> = { list: 'Task list', board: 'Board', progress: 'Progress' };

/** The view this HTML was served for (the server injects it per ui:// resource). */
function servedView(): ViewName | undefined {
  const v: unknown = Reflect.get(window, '__XMAS_VIEW__');
  return viewNames.find((n) => n === v);
}

/** The standalone app's address (the server injects it alongside the view name). */
function fullAppUrl(): string | undefined {
  const v: unknown = Reflect.get(window, '__XMAS_APP_URL__');
  return typeof v === 'string' && v.startsWith('https://') ? v : undefined;
}

function asView(v: string): ViewName | undefined {
  return viewNames.find((n) => n === v);
}

export default function McpApp() {
  const { board, status, error, actions } = useTodoBridge();
  const [picked, setPicked] = useState<ViewName | null>(null);
  const view: ViewName = picked ?? board?.view ?? servedView() ?? 'list';
  const appUrl = fullAppUrl();

  return (
    <div className="bg-background text-foreground" style={{ fontFamily: "'DM Sans', system-ui, sans-serif" }}>
      <header className="advent-header">
        <div className="flex items-center gap-2 px-3 py-2">
          <Star className="size-4 fill-current text-warning" aria-hidden="true" />
          <span className="advent-header__collection text-xs font-extrabold">CHRISTMAS TO-DO</span>
          {board && (
            <span className="advent-header__app-title ml-auto text-xs">
              {board.stats.percentDone}% ready · {board.stats.daysToChristmas} days to go
            </span>
          )}
          {appUrl && (
            <a
              href={appUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={`advent-header__app-title inline-flex items-center gap-1 rounded text-xs font-semibold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 ${board ? '' : 'ml-auto'}`}
              onClick={(e) => {
                e.preventDefault();
                void actions.openFullApp(appUrl);
              }}
            >
              Open full app <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </header>

      <main className="space-y-3 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs value={view} onValueChange={(v: string) => setPicked(asView(v) ?? view)}>
            <TabsList>
              {viewNames.map((n) => (
                <TabsTrigger key={n} value={n}>
                  {viewLabels[n]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => void actions.refresh()} aria-label="Refresh">
              <RefreshCw />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void actions.undo()}
              disabled={!board?.lastChange || status.kind === 'saving'}
            >
              <Undo2 /> Undo
            </Button>
          </div>
        </div>

        {error && !board ? (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>Your list couldn&apos;t be shown</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-3">
              {error}
              <Button size="sm" variant="outline" onClick={() => void actions.refresh()}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        ) : !board ? (
          <div className="space-y-2" aria-label="Loading your list">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : view === 'board' ? (
          <TaskBoardView board={board} actions={actions} />
        ) : view === 'progress' ? (
          <ProgressView board={board} actions={actions} />
        ) : (
          <TaskListView board={board} actions={actions} />
        )}

        <p
          className={`text-xs ${status.kind === 'error' ? 'text-destructive' : 'text-muted-foreground'}`}
          aria-live="polite"
        >
          {status.text ||
            (board?.lastChange ? `Last change: ${board.lastChange.description}` : 'Changes save to your to-do app as you go.')}
        </p>
      </main>
    </div>
  );
}
