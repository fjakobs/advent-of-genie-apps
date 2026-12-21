import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Camera, FileUp, Music2, Pencil, Trash2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle, Button, Input, Skeleton } from '@databricks/appkit-ui/react';
import { AdventHeader } from '@/components/AdventHeader';
import { APP_TITLE } from '@/config';
import { api, type SongSummary } from '@/lib/api';
import { acceptScore, openSaved } from '@/lib/accept';
import { CaptureProblem, imageToPage, isPdf, isScoreFile, pdfToPages, urlToPage, type DraftPage } from '@/lib/capture';
import { SAMPLES } from '@/lib/samples';
import { loadPracticeSong, loadSong } from '@/music/load';
import { setCurrentSong } from '../caroloke/songStore';
import { setDraft } from '../scan/draft';

const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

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

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    void handleFiles(files);
  };

  return (
    <div className="min-h-screen bg-oat">
      <AdventHeader />
      <main className="mx-auto flex max-w-[960px] flex-col gap-10 px-4 pb-16 pt-10 sm:px-6">
        <section className="paper flex flex-col items-center gap-6 rounded-[28px] border border-line px-6 py-12 text-center shadow-[0_18px_50px_-30px_rgb(11_32_38/0.45)] sm:py-16">
          <p className="text-sm font-semibold text-evergreen-dark">{APP_TITLE}</p>
          <h1 className="max-w-[16ch] text-[clamp(2.25rem,6vw,3.75rem)] font-extrabold leading-[1.02] tracking-tight text-navy">
            Take a photo of your music
          </h1>
          <p className="max-w-md text-base text-ink-muted">
            Photograph a carol from any songbook. We read the notes and words, then the band plays along while you sing.
          </p>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden onChange={pick} />
          <input
            ref={uploadRef}
            type="file"
            multiple
            accept="image/*,application/pdf,.pdf,.musicxml,.xml,.mxl"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={pick}
          />
          <div className="flex flex-wrap justify-center gap-3">
            <Button size="lg" className="h-14 rounded-full bg-cta px-8 text-lg text-snow hover:bg-cta-hover" disabled={!!busy} onClick={() => cameraRef.current?.click()}>
              <Camera className="size-5" /> Take a photo
            </Button>
            <Button size="lg" variant="outline" className="h-14 rounded-full px-6 text-base" disabled={!!busy} onClick={() => uploadRef.current?.click()}>
              <FileUp className="size-5" /> Upload
            </Button>
          </div>
          <p className="text-xs text-ink-muted">Photos, PDFs, or MusicXML (.musicxml, .mxl). Several pages are fine.</p>
          {busy && (
            <p className="text-sm font-semibold text-evergreen-dark" aria-live="polite">
              {busy}
            </p>
          )}
        </section>

        {error && (
          <Alert variant="destructive" className="bg-snow">
            <AlertTitle>That didn’t work</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}

        <section aria-labelledby="try" className="flex flex-col gap-4">
          <h2 id="try" className="text-xl font-bold text-navy">
            Try a carol
          </h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="flex flex-col gap-3 rounded-2xl border border-line bg-snow p-4">
              <div className="flex aspect-[4/3] items-center justify-center rounded-xl bg-oat">
                <Music2 className="size-10 text-evergreen" aria-hidden />
              </div>
              <div>
                <p className="font-bold text-navy">O Tannenbaum</p>
                <p className="text-sm text-ink-muted">Built-in practice edition · works offline</p>
              </div>
              <Button variant="outline" className="mt-auto" disabled={!!busy} onClick={() => void playPractice()}>
                Play practice edition
              </Button>
            </div>
            {SAMPLES.map((s) => (
              <div key={s.id} className="flex flex-col gap-3 rounded-2xl border border-line bg-snow p-4">
                <img src={s.image} alt={`Scan of ${s.title}`} className="aspect-[4/3] w-full rounded-xl object-cover object-top" loading="lazy" />
                <div>
                  <p className="font-bold text-navy">{s.title}</p>
                  <p className="text-sm text-ink-muted">
                    {s.subtitle}
                    {s.challenge ? ' · handwriting challenge' : ''}
                  </p>
                  <p className="mt-1 text-xs text-ink-muted">
                    {s.edition}.{' '}
                    <a href={s.rightsUrl} target="_blank" rel="noreferrer" className="underline underline-offset-2">
                      Source and rights
                    </a>
                  </p>
                </div>
                <Button className="mt-auto bg-evergreen text-snow hover:bg-evergreen-dark" disabled={!!busy} onClick={() => void trySample(s.id)}>
                  Read this scan
                </Button>
              </div>
            ))}
          </div>
        </section>

        <section aria-labelledby="recent" className="flex flex-col gap-2">
          <h2 id="recent" className="text-sm font-semibold text-ink-muted">
            Your songs
          </h2>
          {songs === null && !songsError && <Skeleton className="h-10 w-full" />}
          {songsError && <p className="text-sm text-ink-muted">Your saved songs can’t be loaded right now.</p>}
          {songs?.length === 0 && <p className="text-sm text-ink-muted">Songs you read or import are saved here, only for you.</p>}
          {songs && songs.length > 0 && (
            <ul className="divide-y divide-line rounded-2xl border border-line bg-snow">
              {songs.slice(0, 12).map((s) => (
                <li key={s.id} className="flex items-center gap-2 px-4 py-2">
                  {renaming?.id === s.id ? (
                    <form
                      className="flex flex-1 gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void rename();
                      }}
                    >
                      <Input aria-label="Song title" value={renaming.title} maxLength={120} onChange={(e) => setRenaming({ id: s.id, title: e.target.value })} autoFocus />
                      <Button type="submit" size="sm">
                        Save
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(null)}>
                        Cancel
                      </Button>
                    </form>
                  ) : (
                    <>
                      <button type="button" className="min-w-0 flex-1 truncate text-left font-semibold text-navy hover:underline" onClick={() => void open(s.id)}>
                        {s.title}
                      </button>
                      {s.needsReview > 0 && <span className="shrink-0 text-xs text-ink-muted">{s.needsReview} to review</span>}
                      <span className="shrink-0 text-xs tabular-nums text-ink-muted">{dateFmt.format(new Date(s.updatedAt))}</span>
                      <Button size="icon" variant="ghost" className="size-8" aria-label={`Rename ${s.title}`} onClick={() => setRenaming({ id: s.id, title: s.title })}>
                        <Pencil className="size-4" />
                      </Button>
                      <Button size="icon" variant="ghost" className="size-8" aria-label={`Delete ${s.title}`} onClick={() => void remove(s)}>
                        <Trash2 className="size-4" />
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Link to="/sing" className="mt-2 text-sm text-ink-muted underline underline-offset-2">
            Go to the stage
          </Link>
        </section>
      </main>
    </div>
  );
}
