/**
 * Gift and theme lexicon used to read the historical letters.
 *
 * Most letters in the archive have no AI enrichment, so the app recognises
 * wishes by transparent text matching. Each pattern is a lowercase regular
 * expression that works in both JavaScript and Spark SQL (`rlike`).
 * The SQL query files in config/queries embed this same list as a `lex` VALUES
 * table; keep both in sync when an entry changes.
 */

export type LexiconKind = 'gift' | 'theme';

export interface LexiconEntry {
  id: string;
  label: string;
  kind: LexiconKind;
  category: string;
  pattern: string;
}

export const GIFT_CATEGORIES = [
  'Dolls & playthings',
  'Toys & games',
  'On the move',
  'Bang & boom',
  'Sweets & fruit',
  'Books',
  'Clothing',
  'Keepsakes',
  'Tools',
  'Music',
  'Animals',
] as const;

export const THEME_CATEGORY = 'Wishes beyond gifts';

export const LEXICON: LexiconEntry[] = [
  // Dolls & playthings
  { id: 'doll', label: 'Doll', kind: 'gift', category: 'Dolls & playthings', pattern: String.raw`\bdolls?\b` },
  { id: 'sleepy_doll', label: 'Sleepy doll', kind: 'gift', category: 'Dolls & playthings', pattern: String.raw`sleepy|sleeping doll|go to sleep|shuts? (?:its|her) eyes|opens? and shuts?` },
  { id: 'kewpie', label: 'Kewpie doll', kind: 'gift', category: 'Dolls & playthings', pattern: String.raw`kewpie` },
  { id: 'doll_buggy', label: 'Doll buggy', kind: 'gift', category: 'Dolls & playthings', pattern: String.raw`doll buggy|doll carriage|go-cart|go cart|baby buggy` },
  { id: 'tea_set', label: 'Tea set & dishes', kind: 'gift', category: 'Dolls & playthings', pattern: String.raw`tea.?set|set of dishes|\bdishes\b` },
  { id: 'stove', label: 'Toy stove', kind: 'gift', category: 'Dolls & playthings', pattern: String.raw`\bstove\b` },
  { id: 'teddy', label: 'Teddy bear', kind: 'gift', category: 'Dolls & playthings', pattern: String.raw`teddy` },
  { id: 'cradle', label: 'Doll bed & cradle', kind: 'gift', category: 'Dolls & playthings', pattern: String.raw`cradle|doll bed|doll trunk` },
  // Toys & games
  { id: 'train', label: 'Toy train', kind: 'gift', category: 'Toys & games', pattern: String.raw`\btrains?\b` },
  { id: 'wagon', label: 'Wagon', kind: 'gift', category: 'Toys & games', pattern: String.raw`wagon` },
  { id: 'rocking_horse', label: 'Rocking horse', kind: 'gift', category: 'Toys & games', pattern: String.raw`rock(?:y|ing).?horse` },
  { id: 'ball', label: 'Ball', kind: 'gift', category: 'Toys & games', pattern: String.raw`football|foot ball|base.?ball|basket.?ball|\bballs?\b` },
  { id: 'drum', label: 'Drum', kind: 'gift', category: 'Toys & games', pattern: String.raw`\bdrums?\b` },
  { id: 'horn', label: 'Horn', kind: 'gift', category: 'Toys & games', pattern: String.raw`\bhorns?\b` },
  { id: 'top_marbles', label: 'Tops & marbles', kind: 'gift', category: 'Toys & games', pattern: String.raw`\btops?\b|marbles` },
  { id: 'mechanical', label: 'Mechanical toy', kind: 'gift', category: 'Toys & games', pattern: String.raw`mechanical|wind.?up|erector|tinker.?toy|steam engine` },
  // On the move
  { id: 'automobile', label: 'Automobile', kind: 'gift', category: 'On the move', pattern: String.raw`\bautos?\b|automobile` },
  { id: 'bicycle', label: 'Bicycle', kind: 'gift', category: 'On the move', pattern: String.raw`bicycle|\bbikes?\b|velocipede|tricycle` },
  { id: 'skates', label: 'Skates', kind: 'gift', category: 'On the move', pattern: String.raw`skates` },
  { id: 'sled', label: 'Sled', kind: 'gift', category: 'On the move', pattern: String.raw`\bsled\b|sleigh` },
  { id: 'airplane', label: 'Airplane', kind: 'gift', category: 'On the move', pattern: String.raw`aeroplane|airplane|air plane|flying machine` },
  { id: 'irish_mail', label: 'Irish mail & kiddie car', kind: 'gift', category: 'On the move', pattern: String.raw`irish.?mail|kiddie car|kiddy car|scooter` },
  // Bang & boom
  { id: 'fireworks', label: 'Fireworks', kind: 'gift', category: 'Bang & boom', pattern: String.raw`fire.?works|fire.?crackers|sky.?rockets?|roman candles?|sparklers` },
  { id: 'air_gun', label: 'Air gun', kind: 'gift', category: 'Bang & boom', pattern: String.raw`air.?guns?|air.?rifle` },
  { id: 'pistol', label: 'Toy pistol & gun', kind: 'gift', category: 'Bang & boom', pattern: String.raw`pistol|cap gun|\bguns?\b` },
  { id: 'sword', label: 'Sword', kind: 'gift', category: 'Bang & boom', pattern: String.raw`\bswords?\b` },
  // Sweets & fruit
  { id: 'candy', label: 'Candy', kind: 'gift', category: 'Sweets & fruit', pattern: String.raw`cand(?:y|ies)` },
  { id: 'nuts', label: 'Nuts', kind: 'gift', category: 'Sweets & fruit', pattern: String.raw`\bnuts\b` },
  { id: 'oranges', label: 'Oranges', kind: 'gift', category: 'Sweets & fruit', pattern: String.raw`oranges?` },
  { id: 'apples', label: 'Apples', kind: 'gift', category: 'Sweets & fruit', pattern: String.raw`\bapples?\b` },
  { id: 'bananas', label: 'Bananas', kind: 'gift', category: 'Sweets & fruit', pattern: String.raw`bananas?` },
  // Books
  { id: 'book', label: 'Story book', kind: 'gift', category: 'Books', pattern: String.raw`\bbooks?\b` },
  // Clothing
  { id: 'shoes', label: 'Shoes & boots', kind: 'gift', category: 'Clothing', pattern: String.raw`shoes|boots|overshoes|slippers` },
  { id: 'gloves', label: 'Gloves & mittens', kind: 'gift', category: 'Clothing', pattern: String.raw`gloves|mittens` },
  { id: 'coat', label: 'Coat, dress & sweater', kind: 'gift', category: 'Clothing', pattern: String.raw`\bcoat\b|raincoat|sweater|\bdress\b|cloak` },
  { id: 'cap', label: 'Cap & hat', kind: 'gift', category: 'Clothing', pattern: String.raw`\bcap\b|\bhat\b|tam.?o.?shanter` },
  // Keepsakes
  { id: 'watch', label: 'Watch', kind: 'gift', category: 'Keepsakes', pattern: String.raw`\bwatch\b|wrist watch` },
  { id: 'ring', label: 'Ring', kind: 'gift', category: 'Keepsakes', pattern: String.raw`\brings?\b` },
  { id: 'jewelry', label: 'Necklace & bracelet', kind: 'gift', category: 'Keepsakes', pattern: String.raw`necklace|bracelet|locket|beads` },
  { id: 'purse', label: 'Purse', kind: 'gift', category: 'Keepsakes', pattern: String.raw`purse|pocket.?book` },
  // Tools
  { id: 'knife', label: 'Pocket knife', kind: 'gift', category: 'Tools', pattern: String.raw`knife` },
  { id: 'tools', label: 'Tool chest', kind: 'gift', category: 'Tools', pattern: String.raw`\btools?\b|hammer|\bvise\b|hatchet` },
  { id: 'flashlight', label: 'Flashlight', kind: 'gift', category: 'Tools', pattern: String.raw`flash.?light|electric` },
  // Music
  { id: 'piano', label: 'Toy piano', kind: 'gift', category: 'Music', pattern: String.raw`piano` },
  { id: 'harp', label: 'Harmonica', kind: 'gift', category: 'Music', pattern: String.raw`harmonica|mouth.?harp|french harp` },
  { id: 'phonograph', label: 'Phonograph', kind: 'gift', category: 'Music', pattern: String.raw`phonograph|victrola|talking machine|graphophone` },
  // Animals
  { id: 'pony', label: 'Pony', kind: 'gift', category: 'Animals', pattern: String.raw`pony|ponies` },
  { id: 'puppy', label: 'Puppy & kitten', kind: 'gift', category: 'Animals', pattern: String.raw`pupp(?:y|ies)|\bdog\b|kitten|\bkitty\b` },
  // Wishes beyond gifts
  { id: 'war', label: 'Soldiers & the war', kind: 'theme', category: THEME_CATEGORY, pattern: String.raw`soldiers?|\barmy\b|\bwar\b|france|kaiser|\bnavy\b|red cross` },
  { id: 'poor_children', label: 'Remember the poor', kind: 'theme', category: THEME_CATEGORY, pattern: String.raw`orphans?|poor (?:little )?(?:children|boys|girls|people|folks|kids|ones)|children who|have no (?:papa|mama|mother|father|home)` },
  { id: 'for_family', label: 'Gifts for family', kind: 'theme', category: THEME_CATEGORY, pattern: String.raw`(?:for|bring|forget|remember) (?:my |our )?(?:little |baby |big )?(?:brothers?|sisters?|baby|mama|mamma|papa|mother|father|grandma|grandmother|grandpa|cousins?)` },
  { id: 'dont_forget', label: '“Don’t forget me”', kind: 'theme', category: THEME_CATEGORY, pattern: String.raw`don.?t forget|do not forget|please remember` },
  { id: 'sickness', label: 'Sickness at home', kind: 'theme', category: THEME_CATEGORY, pattern: String.raw`\bsick\b|hospital|\bill\b` },
  { id: 'being_good', label: 'Promising to be good', kind: 'theme', category: THEME_CATEGORY, pattern: String.raw`(?:been|be|am|i.?m) (?:a )?(?:very |real |real good |pretty )?good (?:boy|girl)|been good|been a good|will be good` },
  { id: 'caring_santa', label: 'Caring for Santa', kind: 'theme', category: THEME_CATEGORY, pattern: String.raw`reindeer|chimney|mrs\.? santa|your wife|be careful|don.?t get cold|freeze` },
];

export const LEXICON_BY_ID: Record<string, LexiconEntry> = Object.fromEntries(LEXICON.map((e) => [e.id, e]));

/** Lexicon ids whose pattern occurs in the text. */
export function matchLexicon(text: string): string[] {
  const lower = text.toLowerCase();
  return LEXICON.filter((e) => new RegExp(e.pattern).test(lower)).map((e) => e.id);
}

/** Character ranges in `text` that match any gift pattern (for highlighting). */
export function giftRanges(text: string, kinds: LexiconKind[] = ['gift']): Array<{ start: number; end: number; id: string }> {
  const lower = text.toLowerCase();
  const out: Array<{ start: number; end: number; id: string }> = [];
  for (const e of LEXICON) {
    if (!kinds.includes(e.kind)) continue;
    const re = new RegExp(e.pattern, 'g');
    let m: RegExpExecArray | null;
    while ((m = re.exec(lower)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex += 1;
        continue;
      }
      out.push({ start: m.index, end: m.index + m[0].length, id: e.id });
    }
  }
  return out;
}
