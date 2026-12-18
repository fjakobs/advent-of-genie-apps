import { Button, Skeleton } from '@databricks/appkit-ui/react';
import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import type { Plan, Reservation } from '../../../shared/travel';
import { Photo } from '@/components/Photo';
import { SaveButton } from '@/components/PropertyCard';
import { api } from '@/lib/api';
import { money, plural, shortDate } from '@/lib/format';
import { destinationPhoto } from '@/lib/photos';
import { useSaved } from '@/lib/saved';

export function TripsPage() {
  const { saved, available, error: savedError } = useSaved();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [vouchers, setVouchers] = useState<Reservation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.plans(), api.reservations()])
      .then(([p, r]) => { setPlans(p.plans); setVouchers(r.reservations); })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Your holidays could not be loaded'));
  }, []);

  const remove = async (id: string) => {
    setDeleting(id);
    await api.deletePlan(id).then(
      () => setPlans((x) => x?.filter((p) => p.id !== id) ?? null),
      (e: unknown) => setError(e instanceof Error ? e.message : 'Could not remove that holiday'),
    );
    setDeleting(null);
  };

  return (
    <div className="mx-auto max-w-[1200px] space-y-16 px-4 py-10 sm:px-8">
      <header>
        <h1 className="display text-4xl sm:text-5xl">My holidays</h1>
        <p className="mt-3 text-muted-foreground">Your brochures, vouchers and saved stays, kept for whenever you sign in.</p>
        {(error || savedError || !available) && (
          <p className="mt-4 text-sm text-destructive" role="alert">{error ?? savedError ?? 'Saved holidays are unavailable right now.'}</p>
        )}
      </header>

      <section aria-labelledby="brochures">
        <h2 id="brochures" className="display text-3xl">Brochures</h2>
        {plans === null && !error ? (
          <Skeleton className="mt-6 h-48 rounded-2xl" />
        ) : plans && plans.length > 0 ? (
          <ul className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2">
            {plans.map((p) => (
              <li key={p.id} className="flex overflow-hidden rounded-2xl border border-border bg-card">
                <Photo photo={destinationPhoto(p.property.destination, p.property.propertyType)} className="w-36 flex-none sm:w-48" label={false} />
                <div className="flex flex-1 flex-col gap-2 p-5">
                  <h3 className="text-lg font-medium leading-snug">
                    <Link to={`/holiday/${p.id}`} className="hover:underline focus-visible:outline-2 focus-visible:outline-ring">{p.brochure?.title ?? p.title}</Link>
                  </h3>
                  <p className="text-sm text-muted-foreground">{p.property.title} · {plural(p.trip.nights, 'night')} · {plural(p.trip.travellers, 'traveller')}</p>
                  <p className="text-sm text-muted-foreground">
                    {p.reservationRef ? `Reserved · ${p.reservationRef}` : p.brochure ? 'Brochure ready' : 'Brochure not written yet'} · {shortDate(p.updatedAt)}
                  </p>
                  <div className="mt-auto flex flex-wrap gap-2 pt-2">
                    <Button size="sm" asChild><Link to={`/holiday/${p.id}`}>Open brochure</Link></Button>
                    <Button size="sm" variant="ghost" onClick={() => void remove(p.id)} disabled={deleting === p.id} aria-label={`Remove ${p.title}`}>
                      <Trash2 className="size-4" aria-hidden="true" />Remove
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-muted-foreground">
            No brochures yet. <Link to="/" className="underline underline-offset-4">Plan an escape</Link> and choose “Create my holiday brochure” on a stay you like.
          </p>
        )}
      </section>

      <section aria-labelledby="vouchers">
        <h2 id="vouchers" className="display text-3xl">Vouchers</h2>
        {vouchers && vouchers.length > 0 ? (
          <ul className="mt-6 divide-y divide-border rounded-2xl border border-border bg-card">
            {vouchers.map((v) => (
              <li key={v.ref} className="flex flex-wrap items-center justify-between gap-3 p-5">
                <div>
                  <p className="font-medium">{v.holidayTitle}</p>
                  <p className="text-sm text-muted-foreground">{v.property.destination} · {money(v.estimatedCost)} · <span className="font-mono">{v.ref}</span></p>
                </div>
                <Button size="sm" variant="outline" asChild><Link to={`/voucher/${v.ref}`}>View voucher</Link></Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-muted-foreground">No reservations yet.</p>
        )}
      </section>

      <section aria-labelledby="saved">
        <h2 id="saved" className="display text-3xl">Saved stays</h2>
        {saved.length > 0 ? (
          <ul className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {saved.map((s) => (
              <li key={s.propertyId} className="overflow-hidden rounded-2xl border border-border bg-card">
                <Link to={`/stay/${s.propertyId}`} className="block focus-visible:outline-2 focus-visible:outline-ring">
                  <Photo photo={destinationPhoto(s.destination, s.propertyType)} className="aspect-[3/2]" />
                </Link>
                <div className="flex items-start justify-between gap-2 p-5">
                  <div>
                    <Link to={`/stay/${s.propertyId}`} className="font-medium hover:underline">{s.title}</Link>
                    <p className="text-sm text-muted-foreground">{s.destination} · {money(s.price, true)} a night · sleeps {s.maxGuests}</p>
                  </div>
                  <SaveButton snapshot={s} compact />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-muted-foreground">Tap the heart on any stay to keep it here.</p>
        )}
      </section>
    </div>
  );
}
