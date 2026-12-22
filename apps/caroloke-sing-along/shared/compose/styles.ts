/**
 * The starting style suggestions (K-pop first). Each button is arranged by the built-in style
 * arranger (shared/compose/arranger.ts): no model call, the same plan every time for the same song.
 * The brief stays as the plain-language description shown in the chat and kept with the version.
 */
export const STYLE_IDS = ['kpop', 'reggae', 'calypso', 'samba', 'waltz', 'jazz'] as const;
export type StyleId = (typeof STYLE_IDS)[number];

export const STYLES: Record<StyleId, { label: string; detail: string; progress: string; brief: string }> = {
  kpop: {
    label: 'K-Pop · First Snow',
    detail: '4/4 · 120 BPM',
    progress: 'Writing a K-pop arrangement',
    brief:
      'K-pop in 4/4 at 120 QPM. Verse: glass pluck answers, tight muted guitar, dry finger snaps, syncopated bass. Pre-chorus: the bass climbs, the synth pad filter opens, a sixteenth snare build, then the band drops out so the pickup is sung alone. Chorus: full band on the downbeat with four-on-the-floor kick, stacked claps, bouncing octave bass, wide saw chords and the pluck hook.',
  },
  reggae: {
    label: 'Reggae',
    detail: '4/4 · 82 BPM',
    progress: 'Writing a reggae one-drop',
    brief:
      'Reggae one-drop in 4/4 at 82 QPM. Guitar upstrokes on the "and" of every beat, an organ bubble, a mobile melodic bass, kick and rim together on beat 3 (the one-drop), light hat eighths; a steelpan joins in the last verse.',
  },
  calypso: {
    label: 'Calypso',
    detail: '4/4 · 106 BPM',
    progress: 'Writing a calypso backing',
    brief:
      'Calypso in 4/4 at 106 QPM. Steelpan answers between the sung lines with rolls on long notes, a light down-up guitar strum, congas and cowbell, shaker and a bouncing root-fifth bass.',
  },
  samba: {
    label: 'Samba',
    detail: '2/4 · 104 BPM',
    progress: 'Writing a samba backing',
    brief:
      'Samba in 2/4 at 104 QPM. Muted high surdo on beat 1 and open low surdo on beat 2, syncopated tamborim, pandeiro, ganzá sixteenths and agogô from the middle on, a syncopated cavaquinho, bass on roots and fifths with the surdo.',
  },
  waltz: {
    label: 'Viennese waltz',
    detail: '3/4 · 144 BPM',
    progress: 'Writing a Viennese waltz',
    brief:
      'Viennese waltz in 3/4 at 144 QPM for strings. Pizzicato cello on beat 1, detached violas on beats 2 and 3, violins answering between the sung lines, each period swelling; the last period is bowed.',
  },
  jazz: {
    label: 'Midnight jazz',
    detail: '4/4 · 120 BPM swing',
    progress: 'Writing a jazz trio arrangement',
    brief:
      'Medium swing in 4/4 at 120 QPM for a jazz trio. Walking bass on every beat, piano comping with seventh chords in a Charleston rhythm, brushes and a swung ride; a quiet guitar joins on quarter-note chords in the second verse, and the last verse adds ninths and a bigger ride.',
  },
};
