/** Public "Try a carol" catalog. Only these two public-domain Wikimedia scans ship with the app. */
export interface SampleCrop {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Sample {
  id: string;
  title: string;
  subtitle: string;
  image: string;
  width: number;
  height: number;
  credit: string;
  edition: string;
  rightsUrl: string;
  /** Proposed, adjustable crop (normalized 0–1); null = whole page. */
  crop: SampleCrop | null;
  challenge: boolean;
}

export const SAMPLES: Sample[] = [
  {
    id: 'o-tannenbaum-1901',
    title: 'O Tannenbaum',
    subtitle: 'Printed songbook, 1901',
    image: '/samples/o-tannenbaum-1901.jpg',
    width: 813,
    height: 1277,
    credit: 'Der Tannenbaum — text August Zarnack, melody Ernst Anschütz. Public domain, via Wikimedia Commons.',
    edition: 'Kleiner Liederschatz für die Schule und den Familienkreis, Bethel College, Newton, Kansas, 1901, p. 89',
    rightsUrl: 'https://commons.wikimedia.org/wiki/File:Ernst_Anschuetz_-_Der_Tannenbaum.jpg',
    // From the "Der Tannenbaum" heading through the last verse; the song above is left out.
    crop: { x: 0.02, y: 0.447, w: 0.96, h: 0.5 },
    challenge: false,
  },
  {
    id: 'stille-nacht-autograph',
    title: 'Stille Nacht',
    subtitle: 'Handwritten by Franz Xaver Gruber, c. 1860',
    image: '/samples/stille-nacht-autograph.jpg',
    width: 2048,
    height: 1528,
    credit: 'Franz Xaver Gruber, autograph VII, circa 1860. Stille-Nacht-Gesellschaft. Public domain, via Wikimedia Commons.',
    edition: 'Autograph manuscript VII',
    rightsUrl: 'https://commons.wikimedia.org/wiki/File:Autograph_Gruber_VII_Stille_Nacht.jpg',
    crop: null,
    challenge: true,
  },
];
