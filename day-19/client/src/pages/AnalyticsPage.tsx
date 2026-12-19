import { Skeleton } from '@databricks/appkit-ui/react';

export function AnalyticsPage() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-10 w-72" />
      <Skeleton className="h-[520px] w-full rounded-3xl" />
    </div>
  );
}
