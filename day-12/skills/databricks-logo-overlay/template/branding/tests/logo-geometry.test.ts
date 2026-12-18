import { describe, expect, it } from 'vitest';
import rawParams from '../databricks-logo.json';
import { layerY, logoBars, logoParamsSchema, logoRotation } from '../logo-geometry';

const p = logoParamsSchema.parse(rawParams);
const h = p.squareSize / 2;

describe('Databricks logo geometry', () => {
  it('has a chevron per layer, two shortened back edges on top and three connectors', () => {
    // 4 layers × 2 front edges + 2 top back edges + 3 connectors.
    expect(logoBars(p)).toHaveLength(4 * 2 + 2 + 3);
  });

  it('leaves the top opening on the back-right edge, next to the right corner', () => {
    const top = layerY(p, 0);
    const back = { x: h, z: -h };
    const bars = logoBars(p).filter((b) => Math.abs(b.from.y - top) < 1e-9 && Math.abs(b.to.y - top) < 1e-9);
    const backRight = bars.filter((b) => b.from.x === h && b.to.x === h);
    expect(backRight).toHaveLength(1);
    // Starts at the back corner, ends topOpening * size before the right corner.
    const [edge] = backRight;
    expect(edge?.from.z).toBeCloseTo(back.z);
    expect(edge?.to.z).toBeCloseTo(h - p.topOpening * p.squareSize);
  });

  it('keeps the top-left back edge closed', () => {
    const top = layerY(p, 0);
    const backCorner = { x: h, z: -h };
    const ends = logoBars(p)
      .flatMap((b) => [b.from, b.to])
      .filter((v) => Math.abs(v.y - top) < 1e-9);
    const nearest = Math.min(...ends.map((v) => Math.hypot(v.x - backCorner.x, v.z - backCorner.z)));
    expect(nearest).toBeCloseTo(0);
  });

  it('alternates vertical connectors right, left, right', () => {
    const verticals = logoBars(p).filter((b) => b.from.x === b.to.x && b.from.z === b.to.z);
    expect(verticals.map((b) => (b.from.x > 0 ? 'right' : 'left'))).toEqual(['right', 'left', 'right']);
  });

  it('tilts only around X with the specified sinusoid', () => {
    const deg = Math.PI / 180;
    const q = p.animationPeriod / 4;
    expect(logoRotation(p, 0).x).toBeCloseTo(p.rotationX * deg);
    expect(logoRotation(p, q).x).toBeCloseTo((p.rotationX + p.animationAmplitude) * deg);
    expect(logoRotation(p, 3 * q).x).toBeCloseTo((p.rotationX - p.animationAmplitude) * deg);
    expect(logoRotation(p, 5).y).toBeCloseTo(45 * deg);
    expect(logoRotation(p, 5).z).toBe(0);
  });
});
