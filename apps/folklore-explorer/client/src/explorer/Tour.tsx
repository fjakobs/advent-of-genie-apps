import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import type { UniverseEntity } from '../lib/types';
import { starColor } from '../lib/palette';

/**
 * Five iconic traditions, ordered as a journey from midwinter's ancient roots to the gift-bringers.
 * Narration is editorial framing written for the tour; the detail panel at each stop shows the sourced record.
 */
export const TOUR_STOPS: { name: string; heading: string; narration: string }[] = [
  {
    name: 'Saturnalia',
    heading: 'Where midwinter began',
    narration: 'Rome’s December festival of feasting, gift-giving and role reversal. Many later winter customs are often traced back to it.',
  },
  {
    name: 'Yule',
    heading: 'The northern midwinter',
    narration: 'The Germanic midwinter season, whose name and customs, from Yule logs to feasting, still run through Christmas today.',
  },
  {
    name: 'Saint Nicholas',
    heading: 'The bishop behind the legend',
    narration: 'A 4th-century bishop of Myra, remembered for secret gifts. His legend travelled across Europe and grew into Sinterklaas and Santa Claus.',
  },
  {
    name: 'Krampus',
    heading: 'The shadow at his side',
    narration: 'The horned figure of the Alps who walks with Saint Nicholas and punishes children who misbehaved. Every gift-bringer has a dark twin somewhere.',
  },
  {
    name: 'Befana',
    heading: 'A gift-bringer of her own',
    narration: 'Italy’s old woman on a broomstick who fills stockings on the eve of Epiphany. The map places her near the frost spirits, not beside Santa.',
  },
];

export interface TourStop {
  entity: UniverseEntity;
  heading: string;
  narration: string;
}

/** Resolve the tour against the loaded universe; stops whose entity is missing are skipped. */
export function resolveTour(entities: UniverseEntity[]): TourStop[] {
  return TOUR_STOPS.flatMap((s) => {
    const entity = entities.find((e) => e.name.toLowerCase() === s.name.toLowerCase());
    return entity ? [{ entity, heading: s.heading, narration: s.narration }] : [];
  });
}

export function TourCard({
  stops,
  index,
  clusterName,
  onGo,
  onEnd,
}: {
  stops: TourStop[];
  index: number;
  clusterName: string | undefined;
  onGo: (index: number) => void;
  onEnd: () => void;
}) {
  const stop = stops[index];
  if (!stop) return null;
  const last = index === stops.length - 1;
  return (
    <section
      aria-label="Guided tour"
      aria-live="polite"
      className="glass pointer-events-auto w-full rounded-2xl p-4 sm:p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-[12px] font-medium tabular-nums text-gold-bright">
          Tour · stop {index + 1} of {stops.length}
        </p>
        <button type="button" onClick={onEnd} aria-label="End the tour" className="rounded-md p-1 text-starlight-muted hover:text-starlight">
          <X className="size-4" />
        </button>
      </div>

      <h2 className="mt-1.5 text-[19px] font-semibold leading-snug text-starlight">{stop.heading}</h2>
      <p className="mt-0.5 flex items-center gap-1.5 text-[13px] text-starlight-muted">
        <span className="inline-block size-2 rounded-full" style={{ background: starColor(stop.entity.clusterId, 1) }} aria-hidden="true" />
        <span className="font-medium text-starlight">{stop.entity.name}</span>
        {clusterName && <span>· {clusterName}</span>}
      </p>
      <p className="mt-2.5 text-[14.5px] leading-relaxed text-starlight">{stop.narration}</p>

      <div className="mt-4 flex items-center justify-between gap-3">
        <ol className="flex items-center gap-1.5" aria-label="Tour stops">
          {stops.map((s, i) => (
            <li key={s.entity.id}>
              <button
                type="button"
                onClick={() => onGo(i)}
                aria-label={`Stop ${i + 1}: ${s.entity.name}`}
                aria-current={i === index ? 'step' : undefined}
                className="tour-dot"
              />
            </li>
          ))}
        </ol>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onGo(index - 1)}
            disabled={index === 0}
            className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-[13.5px] font-medium text-starlight-muted hover:text-starlight disabled:opacity-40"
          >
            <ArrowLeft className="size-3.5" /> Back
          </button>
          <button
            type="button"
            onClick={() => (last ? onEnd() : onGo(index + 1))}
            className="ask-submit flex items-center gap-1 rounded-lg px-3.5 py-1.5 text-[13.5px] font-semibold"
          >
            {last ? 'Explore freely' : 'Next'} {!last && <ArrowRight className="size-3.5" />}
          </button>
        </div>
      </div>
    </section>
  );
}
