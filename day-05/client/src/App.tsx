import { useAnalyticsQuery } from '@databricks/appkit-ui/react';
import { Loader2, TriangleAlert } from 'lucide-react';
import { AdventHeader } from './components/AdventHeader';
import { TimeMachine } from './components/TimeMachine';
import type { RawTrip } from './engine/mapEngine';

const APP_TITLE = "Santa's NYC Delivery Time Machine";
const DAY = 5;

export default function App() {
  const { data, loading, error } = useAnalyticsQuery('trips');
  const trips = (data ?? []) as unknown as RawTrip[];

  return (
    <div className="flex h-screen w-screen flex-col bg-[#071a22]">
      <AdventHeader title={APP_TITLE} day={DAY} />
      {loading && <LoadingStage />}
      {error && <ErrorStage message={String(error)} />}
      {!loading && !error && <TimeMachine trips={trips} />}
    </div>
  );
}

function LoadingStage() {
  return (
    <div
      className="relative flex flex-1 flex-col items-center justify-center overflow-hidden"
      style={{
        background:
          'radial-gradient(circle at 70% 20%, rgba(25,125,91,0.35), transparent 45%), radial-gradient(circle at 15% 80%, rgba(255,54,33,0.14), transparent 40%), linear-gradient(135deg,#071a22 0%,#0b2026 52%,#10483f 100%)',
      }}
    >
      <Loader2 className="h-10 w-10 animate-spin text-[#ffe3a2]" />
      <div className="mt-5 text-lg font-bold text-[#fff8eb]">Warming up the sleigh engines…</div>
      <div className="mt-1 text-sm text-[#aed9c9]">
        Loading thousands of deliveries across New York City
      </div>
    </div>
  );
}

function ErrorStage({ message }: { message: string }) {
  return (
    <div className="flex flex-1 items-center justify-center bg-[#071a22] p-6">
      <div className="stage-glass max-w-md rounded-2xl p-6 text-center">
        <TriangleAlert className="mx-auto h-8 w-8 text-[#ff725f]" />
        <h2 className="mt-3 text-xl font-bold text-[#fff8eb]">The time machine stalled</h2>
        <p className="mt-2 text-sm text-[#aed9c9]">
          We couldn&apos;t load delivery data from the NYC taxi sample.
        </p>
        <p className="mt-3 break-words rounded-md bg-black/30 p-3 text-left text-xs text-[#e59b8f]">{message}</p>
      </div>
    </div>
  );
}
