// Storybook illustrations generated for the most-documented figures, saved under /illustrations/<entity_id>.jpg.
const ILLUSTRATED = new Set<string>([
  'entity_03911af89051',
  'entity_1029c3935b3c',
  'entity_11f2646c5023',
  'entity_12db95c5a191',
  'entity_2d190070bca4',
  'entity_3f225a0cc20e',
  'entity_4718ce25588b',
  'entity_533845f66cda',
  'entity_55db9ba510af',
  'entity_5a63be4aa6d8',
  'entity_644311b63b60',
  'entity_67c0b7b3614e',
  'entity_6c5f4a51d409',
  'entity_7ab7df3f4425',
  'entity_7bff8877e6ab',
  'entity_8f3d5903d5c9',
  'entity_915b5757fe46',
  'entity_92e2cf901fe4',
  'entity_a1e704ca160a',
  'entity_a43216c103f8',
  'entity_a9ae8ecc9a9a',
  'entity_b09ee4f830bb',
  'entity_bbbbb2c3313d',
  'entity_c2f0f3381e29',
  'entity_c75c21260615',
  'entity_ca8e056898d1',
  'entity_ce6585432087',
  'entity_e1d3b33fae0a',
  'entity_ed5830ee0fac',
  'entity_fb0cba0d7a2d',
]);

export function illustrationFor(entityId: string): string | null {
  return ILLUSTRATED.has(entityId) ? `/illustrations/${entityId}.jpg` : null;
}
