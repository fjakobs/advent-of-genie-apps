import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Camera, FileUp, Pencil, Play, Trash2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle, Badge, Button, Input, Skeleton } from '@databricks/appkit-ui/react';
import { AdventHeader } from '@/components/AdventHeader';
import { api, type SongSummary } from '@/lib/api';
import { acceptScore, openSaved } from '@/lib/accept';
import { CaptureProblem, imageToPage, isPdf, isScoreFile, pdfToPages, urlToPage, type DraftPage } from '@/lib/capture';
import { SAMPLES } from '@/lib/samples';
import { loadPracticeSong, loadSong } from '@/music/load';
import { setCurrentSong } from '../caroloke/songStore';
import { setDraft } from '../scan/draft';

const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

/** Record-sleeve art for saved songs: picked from the id, so a song keeps its cover. */
const COVERS = ['tree', 'star', 'bells', 'chapel', 'first-snow', 'ships', 'vienna-lights', 'midnight-jazz', 'steel-and-snow', 'island-christmas', 'rio-bells'];
function coverFor(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `/art/covers/${COVERS[h % COVERS.length]}.webp`;
}

/** MusicXML / MXL bypass vision entirely; the compiled XML text is what gets saved. */
async function filesToPages(files: File[]): Promise<DraftPage[]> {
  const pages: DraftPage[] = [];
  for (const f of files.slice(0, 12)) {
    if (isPdf(f)) pages.push(...(await pdfToPages(f, 12 - pages.length)));
    else pages.push(await imageToPage(f, `Page ${pages.length + 1}`));
  }
  return pages;
}

async function importScore(score: File) {
  const loaded = await loadSong(new Uint8Array(await score.arrayBuffer()), score.name);
  const title = loaded.score.title || score.name.replace(/\.[^.]+$/, '');
  await acceptScore({ musicxml: loaded.score.source.xml, title, kind: 'import', jobId: null, passages: [], corrections: [], tempo: null, needsReview: 0, tempoSuggested: false });
}

export function HomePage() {
  const nav = useNavigate();
  const cameraRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [songs, setSongs] = useState<SongSummary[] | null>(null);
  const [songsError, setSongsError] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);

  const refresh = () =>
    api
      .songs()
      .then((r) => {
        setSongs(r.songs);
        setSongsError(false);
      })
      .catch(() => setSongsError(true));

  useEffect(() => {
    void refresh();
  }, []);

  const toScan = (pages: DraftPage[], title: string, sampleId: string | null = null) => {
    setDraft({ pages, title, sampleId });
    void nav('/scan');
  };

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setError(null);
    const score = files.find(isScoreFile);
    if (score) {
      setBusy('Opening your score…');
      try {
        await importScore(score);
        void nav('/sing');
      } catch (e) {
        setError(e instanceof Error ? e.message : 'That score couldn’t be opened.');
      }
      setBusy(null);
      return;
    }
    setBusy('Preparing your pages…');
    try {
      const pages = await filesToPages(files);
      toScan(pages.slice(0, 12), '');
    } catch (e) {
      setError(e instanceof CaptureProblem ? e.message : 'Those files couldn’t be opened. Try a photo (JPEG or PNG) or a PDF.');
    }
    setBusy(null);
  };

  const trySample = async (id: string) => {
    const s = SAMPLES.find((x) => x.id === id);
    if (!s) return;
    setBusy('Loading the sample…');
    setError(null);
    try {
      const page = await urlToPage(s.image, 'Page 1');
      page.crop = s.crop;
      toScan([page], s.title, s.id);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The sample couldn’t be loaded.');
    }
    setBusy(null);
  };

  const playPractice = async () => {
    setBusy('Getting the band ready…');
    const s = await loadPracticeSong();
    setCurrentSong(s);
    void nav('/sing');
  };

  const open = async (id: string) => {
    setBusy('Opening your song…');
    setError(null);
    try {
      await openSaved(id);
      void nav('/sing');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That song couldn’t be opened.');
      setBusy(null);
    }
  };

  const rename = async () => {
    if (!renaming?.title.trim()) return;
    try {
      await api.patchSong(renaming.id, { title: renaming.title.trim() });
      setRenaming(null);
      void refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Rename failed.');
    }
  };

  const remove = async (s: SongSummary) => {
    if (!window.confirm(`Delete “${s.title}”? Its photos and corrections will be removed.`)) return;
    try {
      await api.deleteSong(s.id);
      void refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed.');
    }
  };

  const [dragging, setDragging] = useState(false);
  const drop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    void handleFiles(Array.from(e.dataTransfer.files));
  };

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    void handleFiles(files);
  };

  return (
    <div className="min-h-screen bg-oat">
      <AdventHeader />
      <section
        aria-labelledby="home-title"
        className="relative overflow-hidden border-b border-line bg-navy"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={drop}
      >
        <img src="/art/songbook.webp" alt="" aria-hidden draggable={false} className="absolute inset-0 size-full object-cover object-right" />
        <div aria-hidden className="absolute inset-0 bg-navy/80 sm:bg-transparent sm:bg-gradient-to-r sm:from-navy sm:from-15% sm:via-navy/80 sm:via-45% sm:to-navy/5 sm:to-80%" />
        <div className="relative mx-auto flex max-w-[1120px] flex-col gap-5 px-4 py-12 sm:px-6 sm:py-16 lg:py-20">
          <h1 id="home-title" className="max-w-[14ch] text-[clamp(2.25rem,5.5vw,4rem)] font-extrabold leading-[1.02] tracking-tight text-snow">
            Sing any carol from your songbook
          </h1>
          <p className="max-w-md text-base text-snow/90 sm:text-lg">
            Take a photo of the page. We read the notes and words, then the band plays along while you sing.
          </p>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={pick} />
          <input ref={uploadRef} type="file" multiple accept="image/*,application/pdf,.pdf,.musicxml,.xml,.mxl" className="sr-only" tabIndex={-1} aria-hidden onChange={pick} />
          <div className="flex flex-wrap gap-3">
            <Button size="lg" className="h-14 rounded-full bg-cta px-8 text-lg text-snow hover:bg-cta-hover" disabled={!!busy} onClick={() => cameraRef.current?.click()}>
              <Camera className="size-5" aria-hidden /> Take a photo
            </Button>
            <Button size="lg" variant="outline" className="h-14 rounded-full border-snow/40 bg-snow px-6 text-base text-navy" disabled={!!busy} onClick={() => uploadRef.current?.click()}>
              <FileUp className="size-5" aria-hidden /> Upload files
            </Button>
          </div>
          <p className="max-w-md text-sm text-snow/80">
            {dragging ? 'Drop your pages to read them.' : 'Photos, PDFs or MusicXML, up to 12 pages. You can also drop files here.'}
          </p>
          {busy && (
            <p className="w-fit rounded-full bg-snow px-3 py-1 text-sm font-semibold text-evergreen-dark" aria-live="polite">
              {busy}
            </p>
          )}
        </div>
      </section>

      <main className="mx-auto flex max-w-[1120px] flex-col gap-8 px-4 pb-16 pt-8 sm:px-6">
        {error && (
          <Alert variant="destructive" className="bg-snow">
            <AlertTitle>That didn’t work</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section aria-labelledby="recent" className="flex min-w-0 flex-col gap-3">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="recent" className="text-xl font-bold text-navy">
                Your songs
              </h2>
              <Link to="/sing" className="text-sm font-semibold text-evergreen-dark underline underline-offset-2">
                Back to the stage
              </Link>
            </div>
            {songs === null && !songsError && (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-[72px] w-full rounded-2xl" />
                <Skeleton className="h-[72px] w-full rounded-2xl" />
                <Skeleton className="h-[72px] w-full rounded-2xl" />
              </div>
            )}
            {songsError && <p className="rounded-2xl border border-line bg-snow p-5 text-sm text-ink-muted">Your saved songs can’t be loaded right now. Try again in a moment.</p>}
            {songs?.length === 0 && (
              <div className="flex flex-col items-start gap-1 rounded-2xl border border-dashed border-line bg-snow p-6">
                <p className="font-semibold text-navy">No songs yet</p>
                <p className="text-sm text-ink-muted">Songs you read or import are saved here, only for you. Start with a photo, or try one of the carols.</p>
              </div>
            )}
            {songs && songs.length > 0 && (
              <ul className="flex flex-col gap-2">
                {songs.slice(0, 12).map((s) => (
                  <li key={s.id} className="flex items-center gap-3 rounded-2xl border border-line bg-snow p-2 pr-3">
                    <img src={coverFor(s.id)} alt="" aria-hidden className="size-14 shrink-0 rounded-xl object-cover" loading="lazy" />
                    {renaming?.id === s.id ? (
                      <form
                        className="flex min-w-0 flex-1 flex-wrap gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void rename();
                        }}
                      >
                        <Input aria-label="Song title" className="min-w-0 flex-1" value={renaming.title} maxLength={120} onChange={(e) => setRenaming({ id: s.id, title: e.target.value })} autoFocus />
                        <Button type="submit" size="sm">
                          Save
                        </Button>
                        <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(null)}>
                          Cancel
                        </Button>
                      </form>
                    ) : (
                      <>
                        <button type="button" className="group flex min-w-0 flex-1 flex-col items-start text-left" disabled={!!busy} onClick={() => void open(s.id)}>
                          <span className="w-full truncate font-bold text-navy group-hover:underline">{s.title}</span>
                          <span className="flex flex-wrap items-center gap-x-2 text-xs text-ink-muted">
                            <span>{s.kind === 'scan' ? 'Read from a photo' : 'Imported score'}</span>
                            <span className="tabular-nums">{dateFmt.format(new Date(s.updatedAt))}</span>
                            {s.needsReview > 0 && (
                              <Badge variant="outline" className="border-cta/40 text-cta">
                                {s.needsReview} to check
                              </Badge>
                            )}
                          </span>
                        </button>
                        <Button size="icon" variant="ghost" className="hidden size-9 sm:inline-flex" aria-label={`Sing ${s.title}`} disabled={!!busy} onClick={() => void open(s.id)}>
                          <Play className="size-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="size-9" aria-label={`Rename ${s.title}`} onClick={() => setRenaming({ id: s.id, title: s.title })}>
                          <Pencil className="size-4" />
                        </Button>
                        <Button size="icon" variant="ghost" className="size-9" aria-label={`Delete ${s.title}`} onClick={() => void remove(s)}>
                          <Trash2 className="size-4" />
                        </Button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="try" className="flex min-w-0 flex-col gap-3">
            <h2 id="try" className="text-xl font-bold text-navy">
              Try a carol
            </h2>
            <ul className="flex flex-col gap-2">
              <li className="flex items-center gap-3 rounded-2xl border border-line bg-snow p-2 pr-3">
                <img src="/art/covers/tree.webp" alt="" aria-hidden className="size-16 shrink-0 rounded-xl object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-navy">O Tannenbaum</p>
                  <p className="text-sm text-ink-muted">Practice edition, ready to sing</p>
                </div>
                <Button size="sm" className="shrink-0 bg-evergreen text-snow hover:bg-evergreen-dark" disabled={!!busy} onClick={() => void playPractice()}>
                  Sing
                </Button>
              </li>
              {SAMPLES.map((s) => (
                <li key={s.id} className="flex items-center gap-3 rounded-2xl border border-line bg-snow p-2 pr-3">
                  <img src={s.image} alt={`Scan of ${s.title}`} className="size-16 shrink-0 rounded-xl object-cover object-top" loading="lazy" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-navy">{s.title}</p>
                    <p className="text-sm text-ink-muted">
                      {s.subtitle}
                      {s.challenge ? ', a handwriting challenge' : ''}
                    </p>
                    <a href={s.rightsUrl} target="_blank" rel="noreferrer" className="text-xs text-ink-muted underline underline-offset-2" title={s.edition}>
                      Source and rights
                    </a>
                  </div>
                  <Button size="sm" variant="outline" className="shrink-0" disabled={!!busy} onClick={() => void trySample(s.id)}>
                    Read scan
                  </Button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-ink-muted">The scans are public-domain pages from Wikimedia Commons, so you can watch the reading step without your own songbook.</p>
          </section>
        </div>
      </main>
    </div>
  );
}
