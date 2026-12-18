import { Button, Skeleton } from '@databricks/appkit-ui/react';
import { ArrowLeft, Printer } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { Reservation } from '../../../shared/travel';
import { Photo } from '@/components/Photo';
import { api } from '@/lib/api';
import { money, plural, shortDate } from '@/lib/format';
import { destinationPhoto } from '@/lib/photos';

export function VoucherPage() {
  const { ref = '' } = useParams();
  const [r, setR] = useState<Reservation | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.reservation(ref).then((x) => setR(x.reservation)).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Voucher not found'));
  }, [ref]);

  if (error) {
    return (
      <div className="mx-auto max-w-[1200px] px-4 py-24 sm:px-8" role="alert">
        <h1 className="display text-4xl">{error}</h1>
        <p className="mt-4"><Link to="/trips" className="underline underline-offset-4">See your holidays</Link></p>
      </div>
    );
  }
  if (!r) return <div className="mx-auto max-w-3xl px-4 py-10"><Skeleton className="h-[520px] rounded-3xl" /></div>;

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-8">
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3">
        <Button variant="link" className="h-auto px-0 text-muted-foreground" asChild>
          <Link to={`/holiday/${r.planId}`}><ArrowLeft className="size-4" aria-hidden="true" />Back to the brochure</Link>
        </Button>
        <Button variant="outline" onClick={() => window.print()}><Printer className="size-4" aria-hidden="true" />Print voucher</Button>
      </div>

      <p className="no-print mb-4 text-center text-sm text-muted-foreground" role="status">
        Reserved. Your voucher reference is {r.ref}.
      </p>

      <article className="overflow-hidden rounded-3xl border border-gold/60 bg-card shadow-sm" aria-labelledby="voucher-title">
        <Photo photo={destinationPhoto(r.property.destination, r.property.propertyType)} className="aspect-[21/9]" eager />
        <div className="p-6 sm:p-10">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-sm text-gold-ink">Holiday voucher</p>
              <h1 id="voucher-title" className="display mt-1 text-4xl text-balance">{r.holidayTitle}</h1>
            </div>
            <div className="rounded-xl border border-border px-4 py-2 text-right">
              <p className="text-xs text-muted-foreground">Reference</p>
              <p className="font-mono text-lg tracking-wider">{r.ref}</p>
            </div>
          </div>

          <dl className="mt-8 grid grid-cols-1 gap-x-8 gap-y-5 border-t border-border pt-6 text-[15px] sm:grid-cols-2">
            <div><dt className="text-sm text-muted-foreground">Issued to</dt><dd>{r.travellerName}</dd></div>
            <div><dt className="text-sm text-muted-foreground">Issued on</dt><dd>{shortDate(r.createdAt)}</dd></div>
            <div><dt className="text-sm text-muted-foreground">Stay</dt><dd>{r.property.title}</dd></div>
            <div><dt className="text-sm text-muted-foreground">Destination</dt><dd>{r.property.destination}, {r.property.country}</dd></div>
            <div><dt className="text-sm text-muted-foreground">Party</dt><dd>{plural(r.trip.travellers, 'traveller')}</dd></div>
            <div><dt className="text-sm text-muted-foreground">Length</dt><dd>{plural(r.trip.nights, 'night')}, {r.trip.season}</dd></div>
            <div className="sm:col-span-2 border-t border-border pt-5">
              <dt className="text-sm text-muted-foreground">Estimated accommodation cost</dt>
              <dd className="text-2xl">{money(r.estimatedCost, true)}</dd>
            </div>
          </dl>

          <p className="mt-8 rounded-xl bg-muted p-4 text-sm text-muted-foreground">
            This is a simulated reservation for demonstration. No property has been booked and no payment has been taken.
          </p>
          <p className="mt-6 text-center text-sm text-muted-foreground">Elf Winter Travel Agency · Advent of Genie Apps</p>
        </div>
      </article>
    </div>
  );
}
