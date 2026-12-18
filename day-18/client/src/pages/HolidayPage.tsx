import { Button, Skeleton } from '@databricks/appkit-ui/react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MonitorPlay,
  Printer,
  RefreshCw,
  Ticket,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { accommodationEstimate, type Brochure, type Plan } from '../../../shared/travel';
import { Photo } from '@/components/Photo';
import { api } from '@/lib/api';
import { money, plural } from '@/lib/format';
import { destinationPhoto, photo, propertyGallery, type Photo as PhotoT } from '@/lib/photos';

type Experience = Brochure['experiences'][number];

const CATEGORY_PHOTO: Record<Experience['category'], PhotoT> = {
  snow: photo('ski-powder', 'Illustrative skier in fresh powder'),
  wellness: photo('spa-relax', 'Illustrative spa treatment room'),
  christmas: photo('alpine-christmas-market', 'Illustrative Christmas market'),
  culture: photo('museum-hall', 'Illustrative painted gallery hall'),
  scenic: photo('snowshoe-forest', 'Illustrative snowy forest trail'),
  beach: photo('beach-sunset', 'Illustrative beach at sunset'),
  food: photo('mountain-dinner', 'Illustrative candlelit dinner'),
  adventure: photo('snowshoe-forest', 'Illustrative snowshoe trail'),
  city: photo('winter-cafe', 'Illustrative winter café'),
};
const CATEGORY_LABEL: Record<string, string> = {
  arrival: 'Arrival', departure: 'Departure', snow: 'Snow', wellness: 'Wellness', christmas: 'Festive', culture: 'Culture',
  scenic: 'Scenery', beach: 'Beach', food: 'Food', adventure: 'Adventure', city: 'City',
};

const STEPS = [
  'Reading your stay’s listing',
  'Gathering highlights from the destination guide',
  'Writing your brochure',
  'Linking each highlight to its guide quote',
];

function Generating() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setStep((s) => Math.min(s + 1, STEPS.length - 1)), 6000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center sm:px-8" aria-live="polite" aria-busy="true">
      <Loader2 className="mx-auto size-8 animate-spin text-gold" aria-hidden="true" />
      <h1 className="display mt-6 text-4xl">Preparing your brochure</h1>
      <ol className="mt-8 space-y-3 text-left">
        {STEPS.map((s, i) => (
          <li key={s} className={`flex items-center gap-3 text-[15px] ${i > step ? 'text-muted-foreground opacity-60' : ''}`}>
            {i < step ? <Check className="size-4 text-primary" aria-hidden="true" /> : i === step ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <span className="size-4" />}
            {s}
          </li>
        ))}
      </ol>
      <p className="mt-8 text-sm text-muted-foreground">This usually takes 20–40 seconds.</p>
    </div>
  );
}

function SourceQuote({ quote }: { quote: string | null }) {
  if (!quote) return null;
  return (
    <p className="mt-2 border-l-2 border-gold pl-3 text-sm italic leading-relaxed text-muted-foreground">
      “{quote}” <span className="not-italic">— destination guide</span>
    </p>
  );
}

function Section({ id, title, children, className = '' }: { id: string; title: string; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={`print-avoid ${className}`}>
      <div className="gold-rule mb-4" aria-hidden="true" />
      <h2 id={id} className="display text-3xl sm:text-4xl">{title}</h2>
      <div className="mt-6">{children}</div>
    </section>
  );
}

function BrochureView({ plan, b }: { plan: Plan; b: Brochure }) {
  const p = plan.property;
  const est = accommodationEstimate(p.price, plan.trip.nights, plan.trip.travellers);
  const gallery = propertyGallery({ destination: p.destination, propertyType: p.propertyType, features: b.home.reasons });
  return (
    <article className="space-y-20">
      <header className="relative isolate -mx-4 overflow-hidden sm:mx-0 sm:rounded-3xl">
        <Photo photo={destinationPhoto(p.destination, p.propertyType)} className="absolute inset-0 -z-10" eager zoom label={false} />
        <div className="photo-scrim-full absolute inset-0 -z-10" aria-hidden="true" />
        <div className="flex min-h-[560px] flex-col justify-end p-6 text-on-photo sm:p-12 lg:min-h-[640px]">
          <p className="text-sm opacity-90">A holiday brochure prepared by the Elf Winter Travel Agency</p>
          <h1 className="display mt-3 max-w-3xl text-5xl text-balance sm:text-7xl">{b.title}</h1>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed opacity-90 sm:text-xl">{b.subtitle}</p>
          <p className="mt-6 text-sm opacity-90">
            {plural(plan.trip.travellers, 'traveller')} · {plural(plan.trip.nights, 'night')} · {plan.trip.season} · {p.title}, {p.destination}
          </p>
          <p className="mt-2 text-xs opacity-70">Illustrative photography</p>
        </div>
      </header>

      <Section id="home" title="Your home for the week">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <p className="text-pretty text-lg leading-relaxed">{b.home.intro}</p>
            <ul className="mt-6 space-y-2">
              {b.home.reasons.map((r) => (
                <li key={r} className="flex gap-2 text-[15px]"><Check className="mt-1 size-4 flex-none text-primary" aria-hidden="true" />{r}</li>
              ))}
            </ul>
            <dl className="mt-8 grid grid-cols-2 gap-4 border-t border-border pt-6 text-sm sm:grid-cols-4">
              <div><dt className="text-muted-foreground">Sleeps</dt><dd className="text-lg">{p.maxGuests}</dd></div>
              <div><dt className="text-muted-foreground">Bedrooms</dt><dd className="text-lg">{p.bedrooms}</dd></div>
              <div><dt className="text-muted-foreground">A night</dt><dd className="text-lg">{money(p.price, true)}</dd></div>
              <div><dt className="text-muted-foreground">Accommodation</dt><dd className="text-lg">{money(est.total)}</dd></div>
            </dl>
          </div>
          <div className="grid grid-cols-2 gap-3 lg:col-span-6">
            {gallery.slice(1, 4).map((g, i) => (
              <Photo key={g.src} photo={g} className={`rounded-2xl ${i === 0 ? 'col-span-2 aspect-[16/10]' : 'aspect-square'}`} />
            ))}
          </div>
        </div>
      </Section>

      <Section id="destination" title={`Discover ${p.destination}`}>
        <p className="max-w-3xl text-pretty text-lg leading-relaxed">{b.destination.intro}</p>
        <ul className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
          {b.destination.highlights.map((h) => (
            <li key={h.text} className="rounded-2xl border border-border bg-card p-6">
              <p className="text-[15px] leading-relaxed">{h.text}</p>
              <SourceQuote quote={h.quote} />
            </li>
          ))}
        </ul>
      </Section>

      <Section id="experiences" title="Experiences we’d recommend">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {b.experiences.map((e) => (
            <article key={e.title} className="print-avoid overflow-hidden rounded-2xl border border-border bg-card">
              <Photo photo={CATEGORY_PHOTO[e.category]} className="aspect-[3/2]" />
              <div className="p-5">
                <p className="text-xs font-medium text-gold-ink">{CATEGORY_LABEL[e.category]}</p>
                <h3 className="mt-1 text-lg font-medium">{e.title}</h3>
                <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{e.description}</p>
                <SourceQuote quote={e.quote} />
              </div>
            </article>
          ))}
        </div>
      </Section>

      <Section id="itinerary" title="Your days, suggested">
        <ol className="relative space-y-8 border-l border-gold/60 pl-6 sm:pl-10">
          {b.itinerary.map((d) => (
            <li key={d.day} className="print-avoid relative">
              <span className="absolute -left-[33px] top-1 grid size-4 place-items-center rounded-full border border-gold bg-background sm:-left-[49px]" aria-hidden="true" />
              <p className="text-sm text-gold-ink">Day {d.day} · {CATEGORY_LABEL[d.category]}</p>
              <h3 className="mt-1 text-xl font-medium">{d.title}</h3>
              <p className="mt-2 max-w-3xl text-[15px] leading-relaxed">{d.plan}</p>
              <SourceQuote quote={d.quote} />
            </li>
          ))}
        </ol>
        <p className="mt-6 text-sm text-muted-foreground">Itinerary days are suggestions, not bookings. Check seasonal opening before you go.</p>
      </Section>

      <section className="print-avoid rounded-3xl bg-primary p-8 text-primary-foreground sm:p-12">
        <p className="display text-3xl text-balance sm:text-4xl">{b.closing}</p>
        <dl className="mt-8 grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
          <div><dt className="opacity-80">{money(p.price, true)} × {plural(plan.trip.nights, 'night')}</dt><dd className="text-2xl">{money(est.total, true)}</dd></div>
          <div><dt className="opacity-80">Per traveller</dt><dd className="text-2xl">{money(est.perTraveller, true)}</dd></div>
          <div><dt className="opacity-80">Includes</dt><dd className="text-base">Accommodation only, from the listed base price</dd></div>
        </dl>
      </section>
    </article>
  );
}

type Slide = { key: string; photo: PhotoT; kicker: string; title: string; body: string; quote?: string | null };

function slidesOf(plan: Plan, b: Brochure): Slide[] {
  const p = plan.property;
  const gallery = propertyGallery({ destination: p.destination, propertyType: p.propertyType, features: b.home.reasons });
  const est = accommodationEstimate(p.price, plan.trip.nights, plan.trip.travellers);
  return [
    { key: 'cover', photo: destinationPhoto(p.destination, p.propertyType), kicker: `${p.destination}, ${p.country}`, title: b.title, body: b.subtitle },
    { key: 'home', photo: gallery[1] ?? gallery[0] ?? destinationPhoto(p.destination), kicker: p.title, title: 'Your home for the week', body: b.home.intro },
    { key: 'destination', photo: destinationPhoto(p.destination, p.propertyType), kicker: 'The destination', title: `Discover ${p.destination}`, body: b.destination.intro, quote: b.destination.highlights[0]?.quote },
    ...b.experiences.map((e, i) => ({ key: `exp-${i}`, photo: CATEGORY_PHOTO[e.category], kicker: CATEGORY_LABEL[e.category] ?? 'Experience', title: e.title, body: e.description, quote: e.quote })),
    ...b.itinerary.map((d) => ({ key: `day-${d.day}`, photo: d.category === 'arrival' || d.category === 'departure' ? (gallery[1] ?? destinationPhoto(p.destination)) : CATEGORY_PHOTO[d.category], kicker: `Day ${d.day}`, title: d.title, body: d.plan, quote: d.quote })),
    { key: 'closing', photo: destinationPhoto(p.destination, p.propertyType), kicker: `${plural(plan.trip.nights, 'night')} · ${money(est.total)} accommodation`, title: b.closing, body: 'Prepared by the Elf Winter Travel Agency.' },
  ];
}

function Presentation({ plan, b, onClose }: { plan: Plan; b: Brochure; onClose: () => void }) {
  const slides = slidesOf(plan, b);
  const [i, setI] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);
  const count = slides.length;
  const next = () => setI((x) => Math.min(x + 1, count - 1));
  const prev = () => setI((x) => Math.max(x - 1, 0));
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); setI((x) => Math.min(x + 1, count - 1)); }
      if (e.key === 'ArrowLeft') setI((x) => Math.max(x - 1, 0));
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
  }, [count, onClose]);
  const s = slides[i];
  if (!s) return null;
  return (
    <div role="dialog" aria-modal="true" aria-label="Brochure presentation" className="fixed inset-0 z-[100] bg-scrim text-on-photo">
      <Photo key={s.key} photo={s.photo} className="absolute inset-0" zoom label={false} />
      <div className="photo-scrim-full absolute inset-0" aria-hidden="true" />
      <div key={`t-${s.key}`} className="rise-in absolute inset-x-0 bottom-0 mx-auto max-w-[1200px] px-6 pb-28 sm:px-12">
        <p className="text-sm opacity-90">{s.kicker}</p>
        <h2 className="display mt-2 max-w-4xl text-4xl text-balance sm:text-6xl">{s.title}</h2>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed opacity-90 sm:text-xl">{s.body}</p>
        {s.quote && <p className="mt-4 max-w-2xl border-l-2 border-gold pl-4 text-sm italic opacity-85">“{s.quote}”</p>}
      </div>
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-4 px-6 py-6 sm:px-12">
        <p className="text-sm opacity-80" aria-live="polite">{i + 1} / {slides.length} · Illustrative photography</p>
        <div className="flex gap-2">
          <Button variant="secondary" size="icon" onClick={prev} disabled={i === 0} aria-label="Previous slide"><ChevronLeft className="size-5" /></Button>
          <Button variant="secondary" size="icon" onClick={next} disabled={i === slides.length - 1} aria-label="Next slide"><ChevronRight className="size-5" /></Button>
        </div>
      </div>
      <Button ref={closeRef} variant="secondary" size="sm" className="absolute right-4 top-4" onClick={onClose}>
        <X className="size-4" aria-hidden="true" />Exit presentation
      </Button>
    </div>
  );
}

export function HolidayPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [presenting, setPresenting] = useState(false);
  const [reserving, setReserving] = useState(false);
  const started = useRef(false);

  const generate = async () => {
    setGenerating(true);
    setGenError(null);
    await api.generateBrochure(id).then(
      (r) => {
        if (r.plan) setPlan(r.plan);
        setNotice(r.notice);
      },
      (err: unknown) => setGenError(err instanceof Error ? err.message : 'The brochure could not be written.'),
    );
    setGenerating(false);
  };

  useEffect(() => {
    let live = true;
    api.plan(id)
      .then(({ plan: p }) => {
        if (!live) return;
        setPlan(p);
        if (!p.brochure && !started.current) {
          started.current = true;
          setGenerating(true);
          api.generateBrochure(id).then(
            (r) => { if (r.plan) setPlan(r.plan); setNotice(r.notice); setGenerating(false); },
            (err: unknown) => { setGenError(err instanceof Error ? err.message : 'The brochure could not be written.'); setGenerating(false); },
          );
        }
      })
      .catch((err: unknown) => { if (live) setLoadError(err instanceof Error ? err.message : 'Holiday not found'); });
    return () => { live = false; };
  }, [id]);

  const reserve = async () => {
    setReserving(true);
    try {
      const { reservation } = await api.reserve(id);
      void navigate(`/voucher/${reservation.ref}`);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Could not reserve this holiday');
      setReserving(false);
    }
  };

  if (loadError) {
    return (
      <div className="mx-auto max-w-[1200px] px-4 py-24 sm:px-8" role="alert">
        <h1 className="display text-4xl">{loadError}</h1>
        <p className="mt-4"><Link to="/trips" className="underline underline-offset-4">See your holidays</Link></p>
      </div>
    );
  }
  if (!plan) return <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-8"><Skeleton className="h-[560px] rounded-3xl" /></div>;
  if (generating && !plan.brochure) return <Generating />;

  const b = plan.brochure;
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 sm:px-8">
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3">
        <Button variant="link" className="h-auto px-0 text-muted-foreground" asChild>
          <Link to={`/stay/${plan.property.propertyId}`}><ArrowLeft className="size-4" aria-hidden="true" />Back to the stay</Link>
        </Button>
        {b && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setPresenting(true)}><MonitorPlay className="size-4" aria-hidden="true" />Present</Button>
            <Button variant="outline" onClick={() => window.print()}><Printer className="size-4" aria-hidden="true" />Print or save as PDF</Button>
            <Button variant="outline" onClick={() => void generate()} disabled={generating}>
              {generating ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="size-4" aria-hidden="true" />}
              {generating ? 'Rewriting…' : 'Rewrite'}
            </Button>
            {plan.reservationRef ? (
              <Button asChild><Link to={`/voucher/${plan.reservationRef}`}><Ticket className="size-4" aria-hidden="true" />View voucher</Link></Button>
            ) : (
              <Button onClick={() => void reserve()} disabled={reserving}>
                {reserving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Ticket className="size-4" aria-hidden="true" />}
                Reserve this holiday
              </Button>
            )}
          </div>
        )}
      </div>

      {(notice || b?.generatedBy === 'template') && (
        <p className="no-print mb-6 rounded-xl border border-border bg-card p-4 text-sm" role="status">
          {notice ?? 'This brochure was assembled directly from the catalogue and guide.'}
        </p>
      )}
      {genError && (
        <div role="alert" className="no-print mb-6 flex flex-wrap items-center gap-3 rounded-xl border border-destructive/40 bg-card p-4">
          <AlertCircle className="size-5 text-destructive" aria-hidden="true" />
          <span>{genError}</span>
          <Button variant="outline" size="sm" onClick={() => void generate()}>Try again</Button>
        </div>
      )}

      {b ? (
        <>
          <BrochureView plan={plan} b={b} />
          <div className="no-print mt-12 flex flex-col items-center gap-3 text-center">
            {plan.reservationRef ? (
              <Button size="lg" asChild><Link to={`/voucher/${plan.reservationRef}`}>View your voucher<ArrowRight className="size-4" aria-hidden="true" /></Link></Button>
            ) : (
              <Button size="lg" onClick={() => void reserve()} disabled={reserving}>Reserve this holiday<ArrowRight className="size-4" aria-hidden="true" /></Button>
            )}
            <p className="text-sm text-muted-foreground">A simulated reservation: nothing is booked or charged.</p>
          </div>
          {presenting && <Presentation plan={plan} b={b} onClose={() => setPresenting(false)} />}
        </>
      ) : (
        !generating && (
          <div className="py-16 text-center">
            <Button size="lg" onClick={() => void generate()}>Write my brochure</Button>
          </div>
        )
      )}
    </div>
  );
}
