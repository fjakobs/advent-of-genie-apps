import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@databricks/appkit-ui/react';
import { CircleCheck } from 'lucide-react';
import type { Impact } from '@/lib/api';
import { fmt, fmtDate } from '@/lib/format';

function Kpi({
  label,
  value,
  sub,
  contained,
  containedLabel,
  delay,
}: {
  label: string;
  value: number;
  sub: string;
  contained: boolean;
  containedLabel: string;
  delay: number;
}) {
  return (
    <div
      className={`reveal rounded-2xl border bg-card p-4 shadow-card transition-colors duration-500 sm:p-5 ${contained ? 'border-evergreen bg-evergreen-soft' : 'border-border'}`}
      style={{ animationDelay: `${delay}ms` }}
    >
      <p className="text-sm font-semibold text-muted-foreground">{label}</p>
      <p
        className={`tabular mt-1 font-mono text-[32px] font-bold leading-10 tracking-[-0.025em] ${contained ? 'text-evergreen-dark' : 'text-foreground'}`}
      >
        {fmt.int(value)}
      </p>
      <p className="mt-1 text-xs leading-[18px] text-muted-foreground">
        {contained ? (
          <span className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-evergreen-dark">
            <CircleCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {containedLabel}
          </span>
        ) : (
          sub
        )}
      </p>
    </div>
  );
}

export function ImpactView({ impact, completedKinds }: { impact: Impact; completedKinds: Set<string> }) {
  const t = impact.totals;
  const rows = impact.warehouses.filter(
    (w) => w.confirmed_on_hand + w.in_transit_units + w.pending_units + w.potential_on_hand > 0
  );
  const q = completedKinds.has('quarantine');
  const i = completedKinds.has('intercept');
  const h = completedKinds.has('hold_dispatch');
  const n = completedKinds.has('household_notice');

  if (t.confirmed_products + t.potential_products === 0) {
    return (
      <p className="text-[15px] text-muted-foreground">
        No affected products, so there is no inventory or shipment exposure.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi
          label="Still in warehouses"
          value={t.confirmed_on_hand}
          sub={`units in ${t.warehouses_affected} distribution centers`}
          contained={q}
          containedLabel="Quarantined"
          delay={0}
        />
        <Kpi
          label="Already dispatched"
          value={t.in_transit_units}
          sub={`units on ${t.in_transit_shipments} shipments in transit`}
          contained={i}
          containedLabel="Intercepts ordered"
          delay={90}
        />
        <Kpi
          label="Queued for dispatch"
          value={t.pending_units}
          sub="units being prepared or staged"
          contained={h}
          containedLabel="Dispatch stopped"
          delay={180}
        />
        <Kpi
          label="Delivered to homes"
          value={t.delivered_units}
          sub="units already with families"
          contained={n}
          containedLabel="Notices prepared"
          delay={270}
        />
      </div>
      {t.potential_on_hand > 0 && (
        <p className="text-sm text-gold-dark">
          Plus {fmt.int(t.potential_on_hand)} units of look-alike products awaiting review (not counted above).
        </p>
      )}

      <div className="reveal rounded-2xl border border-border bg-card shadow-card" style={{ animationDelay: '360ms' }}>
        <div className="border-b border-border px-4 py-4 sm:px-6">
          <h4 className="text-base font-bold text-foreground">Affected distribution centers</h4>
          <p className="text-sm text-muted-foreground">Confirmed products only · units · fictional North Pole data</p>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Distribution center</TableHead>
                <TableHead className="text-right">In stock</TableHead>
                <TableHead className="text-right">In transit</TableHead>
                <TableHead className="text-right">Queued</TableHead>
                <TableHead className="text-right">Delivered</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((w) => {
                const needs = w.confirmed_on_hand + w.in_transit_units + w.pending_units > 0;
                const done =
                  (w.confirmed_on_hand === 0 || q) && (w.in_transit_units === 0 || i) && (w.pending_units === 0 || h);
                return (
                  <TableRow key={w.warehouse_id} className="h-11">
                    <TableCell>
                      <span className="font-semibold text-foreground">{w.warehouse_name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {w.warehouse_id} · {w.region}
                      </span>
                    </TableCell>
                    <TableCell className="tabular text-right">{fmt.int(w.confirmed_on_hand)}</TableCell>
                    <TableCell className="tabular text-right">{fmt.int(w.in_transit_units)}</TableCell>
                    <TableCell className="tabular text-right">{fmt.int(w.pending_units)}</TableCell>
                    <TableCell className="tabular text-right">{fmt.int(w.delivered_units)}</TableCell>
                    <TableCell>
                      {!needs ? (
                        <span className="text-xs text-muted-foreground">Review only</span>
                      ) : done ? (
                        <span className="inline-flex h-6 items-center gap-1 rounded-full bg-evergreen-soft px-2 text-xs font-semibold text-evergreen-dark">
                          <CircleCheck className="h-3.5 w-3.5" aria-hidden="true" /> Contained
                        </span>
                      ) : (
                        <span className="inline-flex h-6 items-center rounded-full bg-primary-soft px-2 text-xs font-semibold text-primary">
                          Exposed
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </div>

      {impact.inTransit.length > 0 && (
        <div
          className="reveal rounded-2xl border border-border bg-card shadow-card"
          style={{ animationDelay: '450ms' }}
        >
          <div className="border-b border-border px-4 py-4 sm:px-6">
            <h4 className="text-base font-bold text-foreground">Shipments already dispatched</h4>
            <p className="text-sm text-muted-foreground">
              {impact.inTransit.length} in-transit shipments of confirmed products, largest first
            </p>
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tracking</TableHead>
                  <TableHead>Product</TableHead>
                  <TableHead>From</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead>Shipped</TableHead>
                  <TableHead className="text-right">Units</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {impact.inTransit.slice(0, 8).map((s) => (
                  <TableRow key={s.shipment_id} className="h-11">
                    <TableCell className="font-mono text-xs">{s.tracking_number}</TableCell>
                    <TableCell className="max-w-[220px] truncate">{s.product_name}</TableCell>
                    <TableCell className="font-mono text-xs">{s.warehouse_id}</TableCell>
                    <TableCell>
                      {s.destination_region}
                      <span className="block text-xs text-muted-foreground">{s.delivery_method}</span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap">{fmtDate(s.ship_date)}</TableCell>
                    <TableCell className="tabular text-right">
                      {fmt.int(s.quantity)}
                      {i && <span className="block text-xs font-semibold text-evergreen-dark">Intercept ordered</span>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </div>
  );
}
