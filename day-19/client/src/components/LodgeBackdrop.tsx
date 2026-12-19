/** Deterministic pseudo-random in [0, 1) so the scene is identical on every render. */
function rand(i: number, salt: number) {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Fixed, non-interactive scene behind every page: an AI-generated painting of a Christmas lodge
 * (client/public/art/lodge.webp), darkened for legibility, with a flickering hearth glow and a few
 * twinkling lights layered on top.
 */
export function LodgeBackdrop() {
  return (
    <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden" aria-hidden>
      <div className="lodge-photo" />
      <div className="hearth-glow" />
      {Array.from({ length: 14 }, (_, i) => (
        <span
          key={i}
          className="tree-twinkle"
          style={{
            right: `${3 + rand(i, 1) * 17}%`,
            top: `${12 + rand(i, 2) * 78}%`,
            animationDelay: `${(rand(i, 3) * 4).toFixed(2)}s`,
            animationDuration: `${(2 + rand(i, 4) * 3).toFixed(2)}s`,
          }}
        />
      ))}
      <div className="lodge-veil" />
    </div>
  );
}
