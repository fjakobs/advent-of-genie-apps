import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  Drawer,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  Input,
  Label,
  Skeleton,
} from '@databricks/appkit-ui/react';
import { ArrowLeft, CalendarDays, ClipboardCheck, MoreHorizontal, Play, Plus } from 'lucide-react';
import { api, ModuleDetailSchema, useApi, type Word } from '@/lib/api';
import { examLabel, pct, shortDate } from '@/lib/format';
import { languageName, useI18n } from '@/lib/i18n';
import { Bar, ErrorLine, MasteryDots } from '@/components/bits';
import { LanguageSelect } from '@/components/LanguageSelect';
import { SpeakButton } from '../session/Exercises';
import { loadDirection, sessionUrl, type Direction } from '@/lib/direction';
import { DirectionPicker } from '@/components/DirectionPicker';

export function ModuleDetailPage() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const { data: m, error, reload } = useApi(`/api/modules/${id}`, ModuleDetailSchema);
  const [editing, setEditing] = useState<Word | 'new' | null>(null);
  const [settings, setSettings] = useState(false);
  const [viewer, setViewer] = useState<string | null>(null);
  const [dir, setDir] = useState<Direction>(loadDirection);

  if (error) return <div className="pt-8"><ErrorLine message={error} onRetry={reload} /></div>;
  if (!m) {
    return (
      <div className="space-y-4 pt-6">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="animate-rise">
      <div className="flex items-center justify-between pt-4">
        <button type="button" onClick={() => void navigate('/modules')} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t('back')}>
          <ArrowLeft className="h-6 w-6" aria-hidden />
        </button>
        <button type="button" onClick={() => setSettings(true)} className="inline-flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={t('edit')}>
          <MoreHorizontal className="h-6 w-6" aria-hidden />
        </button>
      </div>

      <header className="pt-2 pb-6">
        <h1 className="text-[30px] leading-[38px] font-bold tracking-[-0.025em] break-words">{m.name}</h1>
        <p className="mt-1 text-base text-muted-foreground">
          {languageName(m.sourceLang, lang)} → {languageName(m.targetLang, lang)} · {t('wordsCount', { n: m.words.length })}
        </p>
        <div className="mt-4 flex items-center gap-3">
          <Bar value={m.mastery} tone="success" />
          <span className="font-mono text-sm text-muted-foreground tabular">{pct(m.mastery)}</span>
        </div>
        {m.examDate && (
          <p className="mt-3 inline-flex items-center gap-2 text-sm text-gold-dark">
            <CalendarDays className="h-4 w-4" aria-hidden />
            {examLabel(m.examDate, t)} · {shortDate(m.examDate, lang)} · {pct(m.readiness)} {t('ready')}
          </p>
        )}
      </header>

      <DirectionPicker value={dir} onChange={setDir} sourceLang={m.sourceLang} targetLang={m.targetLang} className="mb-3" />
      <div className="grid grid-cols-2 gap-3">
        <Button size="lg" className="h-14 rounded-xl text-base font-bold" disabled={!m.words.length} onClick={() => void navigate(sessionUrl(m.examDate ? 'exam' : 'all', [m.id], dir))}>
          <Play className="h-5 w-5" aria-hidden /> {t('practice')}
        </Button>
        <Button size="lg" variant="outline" className="h-14 rounded-xl text-base" disabled={!m.words.length} onClick={() => void navigate(sessionUrl('test', [m.id], dir))}>
          <ClipboardCheck className="h-5 w-5" aria-hidden /> {t('test')}
        </Button>
      </div>

      {m.images.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-base font-bold">{t('pages')}</h2>
          <ul className="flex gap-3 overflow-x-auto pb-1">
            {m.images.map((img, i) => (
              <li key={img} className="shrink-0">
                <button type="button" onClick={() => setViewer(img)} className="block overflow-hidden rounded-xl border border-border shadow-card focus-visible:outline-2 focus-visible:outline-ring">
                  <img src={`/api/images/${img}`} alt={`${t('pages')} ${i + 1}`} className="h-28 w-24 object-cover" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="mt-8">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-bold">{t('words')}</h2>
          <Button variant="ghost" className="h-11" onClick={() => setEditing('new')}>
            <Plus className="h-4 w-4" aria-hidden /> {t('addWords')}
          </Button>
        </div>
        <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
          {m.words.map((w) => (
            <li key={w.id}>
              <button type="button" onClick={() => setEditing(w)} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring">
                <span className="min-w-0 flex-1">
                  <span lang={m.sourceLang} className="block font-semibold break-words">{w.term}</span>
                  <span lang={m.targetLang} className="block text-sm text-muted-foreground break-words">{w.translation}</span>
                  {w.grammar && <span className="block text-xs text-muted-foreground">{w.grammar}</span>}
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1.5">
                  <MasteryDots level={w.recognize} />
                  <MasteryDots level={w.produce} />
                </span>
              </button>
            </li>
          ))}
        </ul>
        {m.words.length > 0 && (
          <p className="mt-2 text-right text-xs text-muted-foreground">
            {t('recognition')} · {t('production')}
          </p>
        )}
      </section>

      {editing && (
        <WordDialog
          moduleId={m.id}
          word={editing === 'new' ? null : editing}
          sourceLang={m.sourceLang}
          targetLang={m.targetLang}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}

      <ModuleSettings
        open={settings}
        onOpenChange={setSettings}
        module={{ id: m.id, name: m.name, sourceLang: m.sourceLang, targetLang: m.targetLang, examDate: m.examDate }}
        onSaved={() => {
          setSettings(false);
          reload();
        }}
        onDeleted={() => void navigate('/modules', { replace: true })}
      />

      <Dialog open={viewer !== null} onOpenChange={(o) => !o && setViewer(null)}>
        <DialogContent className="max-w-[560px] p-2">
          <DialogTitle className="sr-only">{t('pages')}</DialogTitle>
          {viewer && <img src={`/api/images/${viewer}`} alt={t('pages')} className="max-h-[80dvh] w-full rounded-lg object-contain" />}
        </DialogContent>
      </Dialog>
    </div>
  );
}


function WordDialog({
  moduleId,
  word,
  sourceLang,
  targetLang,
  onClose,
  onSaved,
}: {
  moduleId: string;
  word: Word | null;
  sourceLang: string;
  targetLang: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const [term, setTerm] = useState(word?.term ?? '');
  const [translation, setTranslation] = useState(word?.translation ?? '');
  const [grammar, setGrammar] = useState(word?.grammar ?? '');
  const [example, setExample] = useState(word?.example ?? '');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const settle = (p: Promise<unknown>) => {
    setBusy(true);
    setFailed(false);
    p.then(onSaved, () => {
      setFailed(true);
      setBusy(false);
    });
  };
  const save = () => {
    const entry = { term: term.trim(), translation: translation.trim(), grammar: grammar.trim() || null, example: example.trim() || null };
    settle(word ? api.sendRaw('PATCH', `/api/words/${word.id}`, entry) : api.sendRaw('POST', `/api/modules/${moduleId}/words`, { entries: [entry] }));
  };
  const remove = () => {
    if (word) settle(api.sendRaw('DELETE', `/api/words/${word.id}`));
  };

  return (
    <Drawer open onOpenChange={(o) => !o && onClose()}>
      <DrawerContent className="mx-auto max-w-[480px]">
        <DrawerHeader className="flex items-center justify-between">
          <DrawerTitle>{word ? t('edit') : t('addWords')}</DrawerTitle>
          {word && <SpeakButton text={word.term} lang={sourceLang} />}
        </DrawerHeader>
        <div className="space-y-4 px-4">
          <Field id="w-term" label={t('term')} value={term} onChange={setTerm} lang={sourceLang} />
          <Field id="w-tr" label={t('translation')} value={translation} onChange={setTranslation} lang={targetLang} />
          <Field id="w-gr" label={t('grammar')} value={grammar} onChange={setGrammar} />
          <Field id="w-ex" label={t('example')} value={example} onChange={setExample} lang={sourceLang} />
          {word && word.attempts > 0 && (
            <p className="text-sm text-muted-foreground">
              {t('accuracy')} {pct(word.accuracy)} · {t('textbookAccuracy')} {pct(word.textbookAccuracy)}
            </p>
          )}
          {failed && <ErrorLine message="save failed" />}
        </div>
        <DrawerFooter className="grid grid-cols-2 gap-3">
          {word ? (
            <Button variant="outline" className="h-12 text-destructive" disabled={busy} onClick={remove}>
              {t('delete')}
            </Button>
          ) : (
            <Button variant="outline" className="h-12" onClick={onClose}>
              {t('cancel')}
            </Button>
          )}
          <Button className="h-12" disabled={busy || !term.trim() || !translation.trim()} onClick={save}>
            {t('save')}
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}

function Field({ id, label, value, onChange, lang }: { id: string; label: string; value: string; onChange: (v: string) => void; lang?: string }) {
  return (
    <div>
      <Label htmlFor={id} className="mb-1.5 block text-sm font-semibold">
        {label}
      </Label>
      <Input id={id} lang={lang} value={value} onChange={(e) => onChange(e.target.value)} className="h-12 text-base" />
    </div>
  );
}

function ModuleSettings({
  open,
  onOpenChange,
  module,
  onSaved,
  onDeleted,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  module: { id: string; name: string; sourceLang: string; targetLang: string; examDate: string | null };
  onSaved: () => void;
  onDeleted: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState(module.name);
  const [src, setSrc] = useState(module.sourceLang);
  const [tgt, setTgt] = useState(module.targetLang);
  const [exam, setExam] = useState(module.examDate ?? '');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);

  const save = () => {
    setBusy(true);
    api
      .sendRaw('PATCH', `/api/modules/${module.id}`, { name: name.trim(), sourceLang: src, targetLang: tgt, examDate: exam || null })
      .then(onSaved, () => undefined)
      .finally(() => setBusy(false));
  };

  return (
    <>
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerContent className="mx-auto max-w-[480px]">
          <DrawerHeader>
            <DrawerTitle>{t('edit')}</DrawerTitle>
          </DrawerHeader>
          <div className="space-y-4 px-4">
            <Field id="m-name" label={t('moduleName')} value={name} onChange={setName} />
            <div className="grid grid-cols-2 gap-3">
              <LanguageSelect id="m-src" label={t('learning')} value={src} onChange={setSrc} />
              <LanguageSelect id="m-tgt" label={t('meaning')} value={tgt} onChange={setTgt} />
            </div>
            <div>
              <Label htmlFor="m-exam" className="mb-1.5 block text-sm font-semibold">
                {t('examDate')}
              </Label>
              <div className="flex gap-2">
                <Input id="m-exam" type="date" value={exam} onChange={(e) => setExam(e.target.value)} className="h-12 flex-1 text-base" />
                {exam && (
                  <Button variant="ghost" className="h-12" onClick={() => setExam('')}>
                    {t('clear')}
                  </Button>
                )}
              </div>
            </div>
          </div>
          <DrawerFooter className="grid grid-cols-2 gap-3">
            <Button variant="outline" className="h-12 text-destructive" onClick={() => setConfirm(true)}>
              {t('delete')}
            </Button>
            <Button className="h-12" disabled={busy || !name.trim()} onClick={save}>
              {t('save')}
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('deleteModuleTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('deleteModuleBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                void api.sendRaw('DELETE', `/api/modules/${module.id}`).then(onDeleted);
              }}
            >
              {t('delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
