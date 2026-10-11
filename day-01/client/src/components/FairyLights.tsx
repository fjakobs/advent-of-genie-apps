const BULB_COLORS = ['#FF3621', '#E8B85A', '#38B48C', '#9FD4E8', '#A63C50', '#FFD27F'];

/** A twinkling string of fairy lights. Purely decorative. */
export function FairyLights({ count = 28 }: { count?: number }) {
  return (
    <div className="fairy-lights" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          className="fairy-bulb"
          style={{
            color: BULB_COLORS[i % BULB_COLORS.length],
            animationDelay: `${(i % 6) * 0.3}s`,
          }}
        />
      ))}
    </div>
  );
}

const SPARKLES = [
  { top: '12%', left: '6%', size: 18, delay: '0s' },
  { top: '26%', left: '92%', size: 14, delay: '0.8s' },
  { top: '64%', left: '3%', size: 12, delay: '1.6s' },
  { top: '8%', left: '78%', size: 10, delay: '2.1s' },
  { top: '48%', left: '96%', size: 16, delay: '1.2s' },
];

/** A few twinkling star sparkles scattered behind the hero (kept clear of text). */
export function SparkleField() {
  return (
    <>
      {SPARKLES.map((s, i) => (
        <svg
          key={i}
          className="sparkle"
          aria-hidden="true"
          width={s.size}
          height={s.size}
          viewBox="0 0 24 24"
          fill="currentColor"
          style={{ top: s.top, left: s.left, animationDelay: s.delay }}
        >
          <path d="M12 0l2.6 7.4L22 10l-7.4 2.6L12 20l-2.6-7.4L2 10l7.4-2.6L12 0z" />
        </svg>
      ))}
    </>
  );
}
