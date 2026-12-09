export type StepKey = 'extract' | 'match' | 'impact' | 'plan';

export const STEPS: { key: StepKey; label: string; how: string }[] = [
  { key: 'extract', label: 'Read the recall and extract product identifiers', how: 'AI' },
  { key: 'match', label: "Search Santa's catalog and judge each candidate", how: 'SQL + AI' },
  { key: 'impact', label: 'Trace inventory and shipments', how: 'SQL' },
  { key: 'plan', label: 'Draft a prioritized response plan', how: 'AI' },
];
