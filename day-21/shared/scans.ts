// Generated from main.santa_letters_history.letter_scans and the batch index.json files under
// /Volumes/main/santa_letters_history/archives/letter_scans/. Image files are byte-for-byte copies in
// client/public/archive-scans/ (sha256 checked against the index). Nothing is fetched at runtime.

export interface ScanRegion {
  /** Pixel box of the letter on the bundled page image (from the archive's IIIF crop request). */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ScanImage {
  src: string;
  width: number;
  height: number;
  sourceUrl: string;
  sha256: string;
}

export interface LetterScan {
  /** The app's letter key (letters_raw.raw_id in the current source document). */
  letterKey: string;
  /** letter_scans.letter_id (letter_provenance.letter_id). */
  letterId: string;
  newspaperDate: string;
  newspaperPage: number;
  newspaperColumn: string;
  page: ScanImage;
  crop: ScanImage | null;
  /** Where the letter sits on the page. */
  region: ScanRegion | null;
  /**
   * 'archive': from the archive's own crop of the letter.
   * 'review': the archive gave no crop; placed by matching the transcription to the printed page.
   */
  regionSource: 'archive' | 'review' | null;
  archiveItemId: string;
  archivePageUrl: string;
  iiifManifestUrl: string;
  matchConfidence: number;
  /** Volume folder the files came from. */
  batch: string;
  /** A caution about other content on the same page. */
  contentNote?: string;
}

export const NEWSPAPER_NAME = 'Denton Record-Chronicle';
export const SCAN_ATTRIBUTION = 'Denton Public Library – The Portal to Texas History';
export const SCAN_RIGHTS =
  'Public domain according to the archive item’s metadata. Source attribution retained; the Portal’s terms of use apply.';
export const SCAN_TERMS_URL = 'https://texashistory.unt.edu/terms-of-use/';

export const SCANS: LetterScan[] = [
  {
    letterKey: '52aba2bdbd1a284f292cd53fbc7dce12a8a3801a845d5ded5b62602aafbf2f58',
    letterId: '2ef4a7080cce048fa165beb58180c7c2106b7dc09d2c5ad98b370f31097f79d2',
    newspaperDate: '1909-12-22',
    newspaperPage: 3,
    newspaperColumn: '2',
    page: {
      src: '/archive-scans/pages/1909-12-22_metapth1228332_page-3.jpg',
      width: 1500,
      height: 1989,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1228332/m1/3/full/max/0/default.jpg',
      sha256: 'e4c3e6d7eeebe3330b145c4d48866390f1979461be70ffd8bd317b31fad41a58',
    },
    crop: null,
    region: {
      x: 262,
      y: 1457,
      w: 188,
      h: 93,
    },
    regionSource: 'review',
    archiveItemId: 'ark:/67531/metapth1228332',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1228332/m1/3/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1228332/manifest/',
    matchConfidence: 0.8719,
    batch: 'verified_pilot',
  },
  {
    letterKey: '930810553845478cf2110ba474b41dd29bc2b51dcefbe4e51294ffb188ec98b4',
    letterId: '9287647b4de193c05d8e42adaad65d349d8e28fe6452db1863c6f0f32d6aa7a0',
    newspaperDate: '1910-12-16',
    newspaperPage: 12,
    newspaperColumn: '3',
    page: {
      src: '/archive-scans/pages/metapth1228308_page-12.jpg',
      width: 1500,
      height: 2021,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1228308/m1/12/full/max/0/default.jpg',
      sha256: 'f34ce34f27388dfdf29d70db6b774f725b3ecd927d5fbc7b36b10e074ca3ee2a',
    },
    crop: null,
    region: {
      x: 508,
      y: 364,
      w: 182,
      h: 70,
    },
    regionSource: 'review',
    archiveItemId: 'ark:/67531/metapth1228308',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1228308/m1/12/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1228308/manifest/',
    matchConfidence: 0.9131,
    batch: 'verified_expansion_01',
  },
  {
    letterKey: 'e366512df2ea76501b9f5b320e7a01cdc885634be11aacdcb006fb37d807fbc7',
    letterId: '795fa8ec4a0c14f572108c14041bd5389a135223bf068f65ab8e22769cd65041',
    newspaperDate: '1912-12-11',
    newspaperPage: 2,
    newspaperColumn: '5',
    page: {
      src: '/archive-scans/pages/1912-12-11_metapth1229256_page-2.jpg',
      width: 1500,
      height: 2141,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1229256/m1/2/full/max/0/default.jpg',
      sha256: '33113e44edb390fba3181ee41206db7bbefe994d3dfa57da2225a7cd835cbc93',
    },
    crop: {
      src: '/archive-scans/crops/1912-12-11_795fa8ec4a0c14f572108c14041bd5389a135223bf068f65ab8e22769cd65041.jpg',
      width: 187,
      height: 105,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1229256/m1/2/792,540,187,105/full/0/default.jpg',
      sha256: 'a00a7aafbd7e7fb9cacfe91966ef752d6ee9ff08dea50531f25f2c37f31ef411',
    },
    region: {
      x: 792,
      y: 540,
      w: 187,
      h: 105,
    },
    regionSource: 'archive',
    archiveItemId: 'ark:/67531/metapth1229256',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1229256/m1/2/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1229256/manifest/',
    matchConfidence: 0.946,
    batch: 'verified_pilot',
  },
  {
    letterKey: 'cd8df2db323263ebcba0a8c77c7d392ddf624e0e24fe43083bf6d513da8e29e0',
    letterId: '7607480fd1d81b4c6bebe6b764f4234638f623e5ea33d32090b9273ee428b2e0',
    newspaperDate: '1913-12-18',
    newspaperPage: 2,
    newspaperColumn: '3',
    page: {
      src: '/archive-scans/pages/1913-12-18_metapth1213536_page-2.jpg',
      width: 1500,
      height: 1837,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213536/m1/2/full/max/0/default.jpg',
      sha256: '791161ee5b5c02f7198c34e6c62e92c14699e890c55f3cb2edfebadbc75d97dd',
    },
    crop: null,
    region: {
      x: 440,
      y: 581,
      w: 166,
      h: 45,
    },
    regionSource: 'review',
    archiveItemId: 'ark:/67531/metapth1213536',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213536/m1/2/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213536/manifest/',
    matchConfidence: 0.9103,
    batch: 'verified_pilot',
    contentNote: 'Another letter printed on this page uses a racist term of the period.',
  },
  {
    letterKey: '22c4620037f4599ac63366343197288e252e6887b1c4b6501fd951118980bfae',
    letterId: 'b970e209d53366e5351ca6a35c6a3ac6a2558506a08f2d43aeb67b35e08f4f8f',
    newspaperDate: '1913-12-18',
    newspaperPage: 2,
    newspaperColumn: '3',
    page: {
      src: '/archive-scans/pages/1913-12-18_metapth1213536_page-2.jpg',
      width: 1500,
      height: 1837,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213536/m1/2/full/max/0/default.jpg',
      sha256: '791161ee5b5c02f7198c34e6c62e92c14699e890c55f3cb2edfebadbc75d97dd',
    },
    crop: {
      src: '/archive-scans/crops/b970e209d53366e5351ca6a35c6a3ac6a2558506a08f2d43aeb67b35e08f4f8f.jpg',
      width: 160,
      height: 77,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213536/m1/2/443,654,160,77/full/0/default.jpg',
      sha256: 'e825dc9d77648cc26a82932d1f3419ca9b7780c20e5bdd7a0c43511e8367a2bd',
    },
    region: {
      x: 443,
      y: 654,
      w: 160,
      h: 77,
    },
    regionSource: 'archive',
    archiveItemId: 'ark:/67531/metapth1213536',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213536/m1/2/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213536/manifest/',
    matchConfidence: 0.925,
    batch: 'verified_expansion_01',
    contentNote: 'Another letter printed on this page uses a racist term of the period.',
  },
  {
    letterKey: 'e07ebb51f67fb5c032b895d5b532c017367db9d803c5a3f8cbc0a56e2e5fbf85',
    letterId: '68efe493000971bce389724dc22ecd4ea7e7ca8fd9f9e4157eee7469dccf7818',
    newspaperDate: '1913-12-18',
    newspaperPage: 2,
    newspaperColumn: '3',
    page: {
      src: '/archive-scans/pages/1913-12-18_metapth1213536_page-2.jpg',
      width: 1500,
      height: 1837,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213536/m1/2/full/max/0/default.jpg',
      sha256: '791161ee5b5c02f7198c34e6c62e92c14699e890c55f3cb2edfebadbc75d97dd',
    },
    crop: {
      src: '/archive-scans/crops/1913-12-18_68efe493000971bce389724dc22ecd4ea7e7ca8fd9f9e4157eee7469dccf7818.jpg',
      width: 160,
      height: 111,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213536/m1/2/443,825,160,111/full/0/default.jpg',
      sha256: '38ef1affcd507e5d364d477cf6108f195ef52c01499aad20576a34a48cde1980',
    },
    region: {
      x: 443,
      y: 825,
      w: 160,
      h: 111,
    },
    regionSource: 'archive',
    archiveItemId: 'ark:/67531/metapth1213536',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213536/m1/2/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213536/manifest/',
    matchConfidence: 0.9429,
    batch: 'verified_pilot',
    contentNote: 'Another letter printed on this page uses a racist term of the period.',
  },
  {
    letterKey: '7b8e871b9b62d4698342967e8aff007df4851b03fdc6c98c52fcfbdb2dbfcb4b',
    letterId: '36fc301c71a5a12db1e4b845016a8fd0a957a349e7e40cfe74d385d5aca024f1',
    newspaperDate: '1913-12-18',
    newspaperPage: 2,
    newspaperColumn: '3',
    page: {
      src: '/archive-scans/pages/1913-12-18_metapth1213536_page-2.jpg',
      width: 1500,
      height: 1837,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213536/m1/2/full/max/0/default.jpg',
      sha256: '791161ee5b5c02f7198c34e6c62e92c14699e890c55f3cb2edfebadbc75d97dd',
    },
    crop: {
      src: '/archive-scans/crops/36fc301c71a5a12db1e4b845016a8fd0a957a349e7e40cfe74d385d5aca024f1.jpg',
      width: 160,
      height: 59,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213536/m1/2/445,1216,160,59/full/0/default.jpg',
      sha256: '4e0cd43f9a15d43777cf70b84b053f02f5db8a55070eab4a0c7a6b38da5de7b8',
    },
    region: {
      x: 445,
      y: 1216,
      w: 160,
      h: 59,
    },
    regionSource: 'archive',
    archiveItemId: 'ark:/67531/metapth1213536',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213536/m1/2/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213536/manifest/',
    matchConfidence: 0.9268,
    batch: 'verified_expansion_01',
    contentNote: 'Another letter printed on this page uses a racist term of the period.',
  },
  {
    letterKey: '29cfe29af459642addeaa41fc6ab5d29266436afedfc42d118bafbebfd660a37',
    letterId: 'ef677419a8d1b58829b1f7bbfe2b1db0b15c76e1d2f98c3b439011c81f5bf61c',
    newspaperDate: '1915-12-14',
    newspaperPage: 3,
    newspaperColumn: '3',
    page: {
      src: '/archive-scans/pages/1915-12-14_metapth1213767_page-3.jpg',
      width: 1500,
      height: 1837,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213767/m1/3/full/max/0/default.jpg',
      sha256: '17d590e82f9c5034211d3d10d0fef33a8d8e684227edc35b0a48daf9a0bc6b2f',
    },
    crop: {
      src: '/archive-scans/crops/ef677419a8d1b58829b1f7bbfe2b1db0b15c76e1d2f98c3b439011c81f5bf61c.jpg',
      width: 160,
      height: 80,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213767/m1/3/569,426,160,80/full/0/default.jpg',
      sha256: 'ad02626b08de9bc3596d1b3f73fb1ddbc65e8a349af7c95aafaa4782b18f99c5',
    },
    region: {
      x: 569,
      y: 426,
      w: 160,
      h: 80,
    },
    regionSource: 'archive',
    archiveItemId: 'ark:/67531/metapth1213767',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213767/m1/3/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213767/manifest/',
    matchConfidence: 0.9887,
    batch: 'verified_expansion_01',
  },
  {
    letterKey: 'd24338bc45c0d86df107cef8d8362081ce0c3e4dcc4549173beb1ea13052d8eb',
    letterId: '906262215690da31e15cd4205d6f4d451b42e89dca70964ca3b463815d62d055',
    newspaperDate: '1915-12-14',
    newspaperPage: 3,
    newspaperColumn: '3',
    page: {
      src: '/archive-scans/pages/1915-12-14_metapth1213767_page-3.jpg',
      width: 1500,
      height: 1837,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213767/m1/3/full/max/0/default.jpg',
      sha256: '17d590e82f9c5034211d3d10d0fef33a8d8e684227edc35b0a48daf9a0bc6b2f',
    },
    crop: {
      src: '/archive-scans/crops/906262215690da31e15cd4205d6f4d451b42e89dca70964ca3b463815d62d055.jpg',
      width: 191,
      height: 64,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213767/m1/3/377,703,191,64/full/0/default.jpg',
      sha256: '81141099337a60749f78645ae3696e8ff32ce977496487fadad63124f8247b46',
    },
    region: {
      x: 377,
      y: 703,
      w: 191,
      h: 64,
    },
    regionSource: 'archive',
    archiveItemId: 'ark:/67531/metapth1213767',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213767/m1/3/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213767/manifest/',
    matchConfidence: 0.9645,
    batch: 'verified_expansion_01',
  },
  {
    letterKey: '81bdd6c94e988dfdbb25cf9138f7e6b62c74b44dacae5df4cbeb8fe18c4974f1',
    letterId: '4dec2da8f20bc810b6199ebf6b8b9305b554ff3ca930f7863f02a33e057ef704',
    newspaperDate: '1915-12-14',
    newspaperPage: 3,
    newspaperColumn: '3',
    page: {
      src: '/archive-scans/pages/1915-12-14_metapth1213767_page-3.jpg',
      width: 1500,
      height: 1837,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213767/m1/3/full/max/0/default.jpg',
      sha256: '17d590e82f9c5034211d3d10d0fef33a8d8e684227edc35b0a48daf9a0bc6b2f',
    },
    crop: null,
    region: {
      x: 390,
      y: 812,
      w: 180,
      h: 62,
    },
    regionSource: 'review',
    archiveItemId: 'ark:/67531/metapth1213767',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213767/m1/3/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213767/manifest/',
    matchConfidence: 0.9418,
    batch: 'verified_pilot',
  },
  {
    letterKey: '078aa3761254134b30a39048e49968d19256af032f50129a31b0c841f061269e',
    letterId: '86a3cc1f3d58a56ee01efdfc06dd5c5923d234e1ff4816626e9ad6b980889efb',
    newspaperDate: '1915-12-14',
    newspaperPage: 3,
    newspaperColumn: '3',
    page: {
      src: '/archive-scans/pages/1915-12-14_metapth1213767_page-3.jpg',
      width: 1500,
      height: 1837,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213767/m1/3/full/max/0/default.jpg',
      sha256: '17d590e82f9c5034211d3d10d0fef33a8d8e684227edc35b0a48daf9a0bc6b2f',
    },
    crop: {
      src: '/archive-scans/crops/1915-12-14_86a3cc1f3d58a56ee01efdfc06dd5c5923d234e1ff4816626e9ad6b980889efb.jpg',
      width: 174,
      height: 88,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213767/m1/3/393,928,174,88/full/0/default.jpg',
      sha256: '8e2f4744931c7402c5e4a5277e14f0c9387bc668b073581da7a3037484713bff',
    },
    region: {
      x: 393,
      y: 928,
      w: 174,
      h: 88,
    },
    regionSource: 'archive',
    archiveItemId: 'ark:/67531/metapth1213767',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213767/m1/3/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213767/manifest/',
    matchConfidence: 0.9794,
    batch: 'verified_pilot',
  },
  {
    letterKey: '78a7dffd4b6c2f33855135919291bf388791f6e145fa816e94d529107900f657',
    letterId: '525980d541fc74aa6b9caf1cf65f2202aac39382555c509945ceec8854fc5313',
    newspaperDate: '1915-12-14',
    newspaperPage: 3,
    newspaperColumn: '3',
    page: {
      src: '/archive-scans/pages/1915-12-14_metapth1213767_page-3.jpg',
      width: 1500,
      height: 1837,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213767/m1/3/full/max/0/default.jpg',
      sha256: '17d590e82f9c5034211d3d10d0fef33a8d8e684227edc35b0a48daf9a0bc6b2f',
    },
    crop: {
      src: '/archive-scans/crops/525980d541fc74aa6b9caf1cf65f2202aac39382555c509945ceec8854fc5313.jpg',
      width: 161,
      height: 72,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213767/m1/3/406,1018,161,72/full/0/default.jpg',
      sha256: 'c37192d88be90246fb59a08b793b75121f01df03c5bd915ed69cdda5e0cb03c7',
    },
    region: {
      x: 406,
      y: 1018,
      w: 161,
      h: 72,
    },
    regionSource: 'archive',
    archiveItemId: 'ark:/67531/metapth1213767',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213767/m1/3/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213767/manifest/',
    matchConfidence: 0.9864,
    batch: 'verified_expansion_01',
  },
  {
    letterKey: 'fb53a9cb24bb4744e493600597e3e548af7ee84d8512154062a937044b454dde',
    letterId: '3da1157b6390673c1a555c3b215a596b7dd9fa4d48b6e7e6c77ecde288e5b550',
    newspaperDate: '1915-12-14',
    newspaperPage: 3,
    newspaperColumn: '3',
    page: {
      src: '/archive-scans/pages/1915-12-14_metapth1213767_page-3.jpg',
      width: 1500,
      height: 1837,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213767/m1/3/full/max/0/default.jpg',
      sha256: '17d590e82f9c5034211d3d10d0fef33a8d8e684227edc35b0a48daf9a0bc6b2f',
    },
    crop: {
      src: '/archive-scans/crops/3da1157b6390673c1a555c3b215a596b7dd9fa4d48b6e7e6c77ecde288e5b550.jpg',
      width: 161,
      height: 63,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1213767/m1/3/405,1192,161,63/full/0/default.jpg',
      sha256: '4aa7afd748bdcf728d08279949104e359210161eb75d725228fb452bb3b7ce1b',
    },
    region: {
      x: 405,
      y: 1192,
      w: 161,
      h: 63,
    },
    regionSource: 'archive',
    archiveItemId: 'ark:/67531/metapth1213767',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213767/m1/3/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1213767/manifest/',
    matchConfidence: 0.987,
    batch: 'verified_expansion_01',
  },
  {
    letterKey: '254007cd5ecb0a90f2eb930357a7b9c70d8325afa1728832d55b53d1c17e9ebe',
    letterId: 'f5745d16a01e91d4fccf4938d048e7ef9e26c2b58257fd4553004cce90ccca40',
    newspaperDate: '1916-12-12',
    newspaperPage: 2,
    newspaperColumn: '4',
    page: {
      src: '/archive-scans/pages/metapth1232466_page-2.jpg',
      width: 1500,
      height: 1874,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1232466/m1/2/full/max/0/default.jpg',
      sha256: '2d33cc214a521885194124efbb024e93c9e33e8071e39b5579039b7b03f35f52',
    },
    crop: null,
    region: {
      x: 580,
      y: 393,
      w: 160,
      h: 44,
    },
    regionSource: 'review',
    archiveItemId: 'ark:/67531/metapth1232466',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1232466/m1/2/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1232466/manifest/',
    matchConfidence: 0.9551,
    batch: 'verified_expansion_01',
  },
  {
    letterKey: 'c79d3b6653a432dc00d7ed1a47abd883d993ad8e886ffb547c21e5d936dfdc2b',
    letterId: '70a78927c6f6c09e5651c779ba4bd062ed59618fdc5a3e0dbe876a28aeedb2c5',
    newspaperDate: '1916-12-12',
    newspaperPage: 2,
    newspaperColumn: '4',
    page: {
      src: '/archive-scans/pages/metapth1232466_page-2.jpg',
      width: 1500,
      height: 1874,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1232466/m1/2/full/max/0/default.jpg',
      sha256: '2d33cc214a521885194124efbb024e93c9e33e8071e39b5579039b7b03f35f52',
    },
    crop: null,
    region: {
      x: 580,
      y: 504,
      w: 160,
      h: 55,
    },
    regionSource: 'review',
    archiveItemId: 'ark:/67531/metapth1232466',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1232466/m1/2/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1232466/manifest/',
    matchConfidence: 0.9064,
    batch: 'verified_expansion_01',
  },
  {
    letterKey: '3f6e31553c94a049ba6c2df39ce08c11f74571fe903a50eac2b74fa2aaeab863',
    letterId: '456a443651cdf18281aa2e6dcf7ba011a14870bb86f696d0691976a11ccebd79',
    newspaperDate: '1917-12-12',
    newspaperPage: 3,
    newspaperColumn: '4',
    page: {
      src: '/archive-scans/pages/metapth1229239_page-3.jpg',
      width: 1500,
      height: 1827,
      sourceUrl: 'https://texashistory.unt.edu/iiif/ark:/67531/metapth1229239/m1/3/full/max/0/default.jpg',
      sha256: '260064d759c9a0d9983b49de7d5907263cbbca376503851c8a5af2ac49dc80fb',
    },
    crop: null,
    region: {
      x: 590,
      y: 381,
      w: 160,
      h: 54,
    },
    regionSource: 'review',
    archiveItemId: 'ark:/67531/metapth1229239',
    archivePageUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1229239/m1/3/',
    iiifManifestUrl: 'https://texashistory.unt.edu/ark:/67531/metapth1229239/manifest/',
    matchConfidence: 0.8604,
    batch: 'verified_expansion_01',
  },
];

const BY_KEY = new Map(SCANS.map((s) => [s.letterKey, s]));

/** The bundled scan for a letter key, if the letter has an original scan. */
export function scanFor(letterKey: string | null | undefined): LetterScan | undefined {
  return letterKey ? BY_KEY.get(letterKey) : undefined;
}

/** Other scanned letters printed on the same newspaper page. */
export function samePage(scan: LetterScan): LetterScan[] {
  return SCANS.filter((s) => s.page.src === scan.page.src && s.letterKey !== scan.letterKey);
}

export const SCAN_KEYS: string[] = SCANS.map((s) => s.letterKey);
