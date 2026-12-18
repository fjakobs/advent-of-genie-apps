import { Link } from 'react-router';
import { Badge, Empty, EmptyDescription, EmptyHeader, EmptyTitle, Skeleton } from '@databricks/appkit-ui/react';
import { BookOpen } from 'lucide-react';
import type { Memory, MemoryEventRecord, MemoryInfluenceRecord } from '../../../shared/types/poker';
import { fmt } from '@/lib/format';

export interface NotesData {
  memories: Memory[];
  events: MemoryEventRecord[];
  influences: MemoryInfluenceRecord[];
}

/** Where this night's carried-over notes came from, if anywhere. */
export interface NotesSource {
  id: string;
  label: string;
}

/** Ids of the notes a player brought in from the earlier table (logged as `seed` when the night started). */
export function carriedIds(data: NotesData | null, participantId: string): Set<string> {
  return new Set((data?.events ?? []).filter((e) => e.op === 'seed' && e.participantId === participantId).map((e) => e.memoryId));
}

export function PlayerNotes({
  participantId,
  isHouse,
  memoryEnabled,
  data,
  loading,
  source,
}: {
  participantId: string;
  isHouse: boolean;
  memoryEnabled: boolean;
  data: NotesData | null;
  loading: boolean;
  source: NotesSource | null;
}) {
  if (isHouse || !memoryEnabled)
    return (
      <Empty className="py-10">
        <EmptyHeader>
          <EmptyTitle>{isHouse ? 'The house player keeps no notes' : 'Long-term memory is off'}</EmptyTitle>
          <EmptyDescription>{isHouse ? 'It follows fixed rules every hand.' : 'Players at this table don’t write or bring notes.'}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  if (loading && !data)
    return (
      <div className="space-y-3">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-20 w-full rounded-xl" />
        ))}
      </div>
    );

  const carried = carriedIds(data, participantId);
  const mine = (data?.memories ?? []).filter((m) => m.participantId === participantId);
  const deleted = new Set((data?.events ?? []).filter((e) => e.op === 'delete' && e.participantId === participantId).map((e) => e.memoryId));
  const updated = new Set((data?.events ?? []).filter((e) => e.op === 'update' && e.participantId === participantId).map((e) => e.memoryId));
  const used = new Map<string, number>();
  for (const inf of data?.influences ?? []) {
    if (inf.participantId !== participantId) continue;
    for (const id of new Set([...inf.read, ...inf.cited].map((n) => n.id))) used.set(id, (used.get(id) ?? 0) + 1);
  }
  // Carried-over notes first (what it walked in with), then the ones written here, newest first.
  const rows = mine.slice().sort((a, b) => Number(carried.has(b.id)) - Number(carried.has(a.id)) || b.updatedAt.localeCompare(a.updatedAt));
  const carriedKept = rows.filter((m) => carried.has(m.id)).length;
  const carriedDropped = [...carried].filter((id) => deleted.has(id)).length;

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {source && carried.size > 0 ? (
          <>
            Brought {fmt.count(carried.size)} note{carried.size === 1 ? '' : 's'} of its own from the{' '}
            <Link to={`/eval/${source.id}`} className="underline underline-offset-2 text-foreground">
              {source.label}
            </Link>{' '}
            table
            {carriedDropped > 0 && `, since let go of ${fmt.count(carriedDropped)}`}.
          </>
        ) : source ? (
          'This night continued an earlier table, but this player wasn’t at it, so it started fresh.'
        ) : (
          'Started fresh. New notes are written after each game.'
        )}
      </p>
      {!rows.length ? (
        <Empty className="py-8">
          <EmptyHeader>
            <EmptyTitle>No notes yet</EmptyTitle>
            <EmptyDescription>This player writes notes after each game.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ol className="space-y-3" aria-label={`${fmt.count(rows.length)} notes, ${fmt.count(carriedKept)} carried over`}>
          {rows.map((m) => {
            const isCarried = carried.has(m.id);
            const n = used.get(m.id) ?? 0;
            return (
              <li
                key={m.id}
                className={`rounded-xl border p-3 space-y-1.5 ${isCarried ? 'border-[color-mix(in_oklab,var(--color-gold)_45%,transparent)] bg-[color-mix(in_oklab,var(--color-gold)_6%,transparent)]' : 'border-border'}`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  {isCarried ? (
                    <Badge variant="outline" className="gap-1 text-xs px-1.5 py-0 text-[var(--color-gold)] border-[color-mix(in_oklab,var(--color-gold)_50%,transparent)]">
                      <BookOpen className="size-3" aria-hidden /> Carried over{updated.has(m.id) ? ' · revised here' : ''}
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-xs px-1.5 py-0">
                      Written here{m.gameNo > 0 ? ` · Game ${fmt.count(m.gameNo)}` : ''}
                    </Badge>
                  )}
                  <span
                    className="ml-auto text-xs text-muted-foreground tabular"
                    title={n > 0 ? 'Times this player re-read or cited this note right before a move' : 'No move at this table has drawn on this note yet'}
                  >
                    {n > 0 ? `Shaped ${fmt.count(n)} move${n === 1 ? '' : 's'}` : 'Not used yet'}
                  </span>
                </div>
                <p className="text-sm font-semibold leading-snug break-words">{m.header}</p>
                <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-wrap break-words">{m.body}</p>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
