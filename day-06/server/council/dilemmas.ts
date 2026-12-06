export type Dilemma = { id: string; title: string; summary: string };

export const DILEMMAS: Dilemma[] = [
  {
    id: 'electric-drones',
    title: 'Replace the reindeer with electric drones?',
    summary:
      'A fleet of autonomous electric delivery drones could cover the whole Christmas Eve route. Should the sleigh team of reindeer be retired in favour of drones?',
  },
  {
    id: 'ai-toy-factory',
    title: 'Automate the toy factory with AI',
    summary:
      'AI-driven robots could design and build most toys, tripling output and cutting errors. What happens to the craft, the elves and the quality of the toys?',
  },
  {
    id: 'four-day-week',
    title: 'Introduce a four-day working week',
    summary:
      'Elves would work four longer days instead of five, all year round, including the busy run-up to Christmas. Will happier elves make up for lost workshop days?',
  },
  {
    id: 'premium-subscription',
    title: 'Launch a premium Christmas subscription',
    summary:
      '"Christmas Plus" would offer families early delivery, gift tracking and bonus surprises for a yearly fee. Extra income for the North Pole, or the end of Christmas for everyone?',
  },
];
