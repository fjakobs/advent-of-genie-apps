const two = new Intl.NumberFormat(undefined, { minimumIntegerDigits: 2, maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

/** 83.4 → "1:23" */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${two.format(s % 60)}`;
}

/** 12.34 → "12.3 s" */
export function formatSeconds(seconds: number): string {
  return `${oneDecimal.format(seconds)} s`;
}

export function formatFps(fps: number): string {
  return `${whole.format(fps)} fps`;
}

export function formatPercent(v: number): string {
  return `${whole.format(v * 100)}%`;
}
