/**
 * The starting style suggestions (K-pop first). Each button is arranged by the built-in style
 * arranger (shared/compose/arranger.ts): no model call, the same plan every time for the same song.
 * The brief stays as the plain-language description shown in the chat and kept with the version.
 */
export const STYLE_IDS = [
  'kpop',
  'reggae',
  'calypso',
  'samba',
  'waltz',
  'jazz',
  'chip',
  'cathedral',
  'brass',
  'harp',
  'fireside',
  'shanty',
  'pizzicato',
  'candlelight',
  'lounge',
] as const;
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
  chip: {
    label: '8-bit Christmas',
    detail: '4/4 · 132 BPM',
    progress: 'Writing an 8-bit arrangement',
    brief:
      'A game-console band in 4/4 at 132 QPM. Triangle bass bouncing root to octave in eighths, a fast pulse arpeggio on each chord, noise drums with jingle bells; chime echoes answer the lines in the second verse, and a pulse lead joins for the final level.',
  },
  cathedral: {
    label: 'Cathedral carols',
    detail: '4/4 · 76 BPM',
    progress: 'Writing a cathedral arrangement',
    brief:
      'Cathedral organ in 4/4 at 76 QPM holding half-note chords over a bowed cello; a church choir joins in the second verse and the last verse adds a French horn and a single drum on each downbeat.',
  },
  brass: {
    label: 'Brass & bells',
    detail: '4/4 · 104 BPM',
    progress: 'Writing a brass and bells march',
    brief:
      'A festive march in 4/4 at 104 QPM: a horn section punching chords on 2 and 4, a marching bass, snare and tambourine; tubular bells ring the downbeats from the second verse and the full brass plays the last.',
  },
  harp: {
    label: 'Silent night harp',
    detail: '4/4 · 72 BPM',
    progress: 'Writing a harp arrangement',
    brief:
      'Concert harp in 4/4 at 72 QPM rippling root–fifth–octave–tenth arpeggios; a bowed cello enters in the second verse and soft strings swell under the last.',
  },
  fireside: {
    label: 'Fireside folk',
    detail: '4/4 · 96 BPM',
    progress: 'Writing a fireside folk arrangement',
    brief:
      'Fingerpicked nylon guitar in 4/4 at 96 QPM with an alternating thumb bass and an upright pizzicato bass; brushes join in the second verse, and the last verse strums while an accordion answers the lines.',
  },
  shanty: {
    label: 'Three ships shanty',
    detail: '4/4 · 112 BPM',
    progress: 'Writing a sea shanty',
    brief:
      'A sea shanty in 4/4 at 112 QPM: accordion oom-pah with bass buttons on 1 and 3 and chords on 2 and 4, a stamping frame drum, and a chamber choir singing the harmony like a deck crew in the last verse.',
  },
  pizzicato: {
    label: 'Sugar plum pizzicato',
    detail: '4/4 · 108 BPM',
    progress: 'Writing a pizzicato arrangement',
    brief:
      'Plucked strings in 4/4 at 108 QPM tiptoeing on the off-beats over a pizzicato bass; a celesta answers each line from the second verse and glockenspiel sparkles in the last.',
  },
  candlelight: {
    label: 'Candlelight choir',
    detail: '4/4 · 68 BPM',
    progress: 'Writing a choir arrangement',
    brief:
      'A hushed chamber choir in 4/4 at 68 QPM humming the harmony over a bowed cello; a harp ripples in the second verse and the grand choir opens up on the last.',
  },
  lounge: {
    label: 'Velvet lounge',
    detail: '4/4 · 100 BPM bossa',
    progress: 'Writing a bossa nova',
    brief:
      'A late-night bossa nova in 4/4 at 100 QPM: nylon guitar on the bossa pattern, upright bass on roots and fifths, brushes and rim clicks; electric piano sevenths join in the second verse and soft strings in the last.',
  },
};
