/** The three starting suggestions. Each button sends its brief straight to the arranger. */
export const STYLE_IDS = ['reggae', 'samba', 'waltz'] as const;
export type StyleId = (typeof STYLE_IDS)[number];

export const STYLES: Record<StyleId, { label: string; detail: string; progress: string; brief: string }> = {
  reggae: {
    label: 'Reggae',
    detail: '4/4 · 82 BPM',
    progress: 'Writing a reggae one-drop',
    brief:
      'Reggae one-drop in 4/4 at about 82 QPM. Short, damped chord stabs on the offbeats ("and" of every beat) on guitar or organ; a spacious, melodic bass that leaves room and moves between chord tones with approach notes; drums with kick and rim together on beat 3 (the one-drop), nothing on beat 1, light hat eighths. Refit the melody to 4/4 so stressed syllables land on strong beats, keep a one-beat pickup and a short final bar if that fits.',
  },
  samba: {
    label: 'Samba',
    detail: '2/4 · 104 BPM',
    progress: 'Writing a samba backing',
    brief:
      'Samba in 2/4 at about 104 QPM. Syncopated guitar or piano comping (partido-alto feel, anticipating the next bar), interlocking shaker sixteenths and syncopated tamborim, alternating surdo: muted high surdo on beat 1, open low surdo on beat 2. Bass follows the surdo on roots and fifths. Refit the melody to 2/4 with stressed syllables on beats.',
  },
  waltz: {
    label: 'Viennese waltz',
    detail: '3/4 · 144 BPM',
    progress: 'Writing a Viennese waltz',
    brief:
      'Viennese waltz in 3/4 at about 144 QPM. Bass root on beat 1 only; two light chord responses on beats 2 and 3 (piano, short); strings counter-line that answers between sung lines (long notes where the voice rests, never doubling the tune); no drums or very soft. Keep the melody rhythm in 3/4, stressed syllables on beat 1.',
  },
};
