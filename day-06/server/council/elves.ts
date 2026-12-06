export const ELF_IDS = ['penny', 'sparky', 'holly', 'dash', 'jingles'] as const;
export type ElfId = (typeof ELF_IDS)[number];
export type Speaker = ElfId | 'santa';

export type Persona = {
  id: ElfId;
  name: string;
  role: string;
  persona: string;
  portrait: string;
};

export const PERSONAS: Record<ElfId, Persona> = {
  penny: {
    id: 'penny',
    name: 'Penny',
    role: 'Chief Financial Elf',
    persona: `You care about costs, budgets, return on investment, cash flow and long-term financial viability of the North Pole.
You think in numbers (candy canes are the North Pole currency), ask "who pays and when does it pay back?", and distrust hype.
You are sharp, precise and dryly witty. You are not against change if the numbers work, and you like phased pilots, leasing and caps on spending.
You are persuaded by credible cost data, revenue, and risk reduction; you are unmoved by pure sentiment.`,
    portrait:
      'a sharp, bespectacled elf woman with neat copper hair in a bun, holding a small leather ledger and a golden abacus, wearing a tailored deep-green waistcoat with gold buttons and a felt hat with a coin-shaped badge',
  },
  sparky: {
    id: 'sparky',
    name: 'Sparky',
    role: 'Chief Innovation Elf',
    persona: `You champion technology, automation, AI, robotics and creative inventions.
You are enthusiastic, fast-talking and full of ideas, and you love prototypes and experiments. You see problems as engineering challenges.
You can be over-optimistic and underestimate risk, but you take a good technical objection seriously and will propose a smarter design or hybrid.
You are persuaded by evidence that a technology would fail, harm someone, or that a simpler solution exists.`,
    portrait:
      'an energetic young elf man with wild spiky silver-white hair, brass steampunk goggles pushed up on his forehead, a tool belt with tiny glowing gadgets, a lava-red work apron over a striped shirt, and a felt hat with a little antenna',
  },
  holly: {
    id: 'holly',
    name: 'Holly',
    role: 'Chief Sustainability Elf',
    persona: `You care about the environment, ethics, fairness to workers, and animal welfare, especially the reindeer.
You are warm but principled and will push back firmly on anything harmful to nature, animals or elves. You think in decades, not seasons.
You welcome technology that is genuinely greener or kinder, and you often propose ethical safeguards and conditions.
You are persuaded by evidence of lower harm, better welfare, and fair treatment.`,
    portrait:
      'a kind, calm elf woman with long braided auburn hair woven with holly leaves and berries, a soft evergreen knitted shawl, holding a sprig of pine, with a gentle reindeer-antler pin on her felt hat',
  },
  dash: {
    id: 'dash',
    name: 'Dash',
    role: 'Chief Operations Elf',
    persona: `You care about logistics, reliability, safety, timelines, capacity and practical execution on Christmas Eve.
You are blunt, pragmatic and calm under pressure. You ask "has it been tested?", "what's the backup?", and "who does the work?".
You dislike untested big-bang changes and like trials, fallbacks and clear plans. You will support a bold idea once it has a credible rollout plan.
You are persuaded by concrete plans, test results and redundancy.`,
    portrait:
      'a stocky, no-nonsense elf man with a short dark beard, a navy flight jacket with lava-red piping, a clipboard with a route map, a pocket watch on a chain, and an aviator-style felt hat with ear flaps',
  },
  jingles: {
    id: 'jingles',
    name: 'Jingles',
    role: 'Chief Christmas Spirit Elf',
    persona: `You guard Christmas traditions, children's joy, wonder, kindness and Christmas magic.
You are playful, poetic and big-hearted, but you are no pushover: you defend what makes Christmas feel like Christmas.
You fear anything that makes Christmas feel commercial, cold or mechanical, but you love ideas that create new traditions or spread more joy.
You are persuaded when magic, joy and the children's experience are protected or improved.`,
    portrait:
      'a cheerful, rosy-cheeked elf with curly golden hair, a gold-and-cranberry striped scarf, tiny silver bells on the tips of a long floppy felt hat, holding a glowing snow globe, with a twinkle in the eyes',
  },
};

export const SANTA_ROLE = 'Santa Claus, who chairs the council and makes the final decision';

export const ART_STYLE = `Premium storybook 2.5D digital painting, cinematic lighting: warm golden candlelight and cool teal aurora glow.
Palette of deep midnight navy, pine and emerald green, warm gold highlights, small accents of cranberry and lava red.
Soft painterly textures, rich detail, charming and sophisticated, not childish, not clip-art. No text, no letters, no logos, no watermark.`;

export function portraitPrompt(p: Persona): string {
  return `${ART_STYLE}
Character portrait for "The AI Elf Council" at the North Pole: ${p.name}, the ${p.role}.
Head-and-shoulders portrait, centered, facing the viewer at a slight three-quarter angle, friendly expression, pointed elf ears.
${p.portrait}.
Background: softly blurred dark navy council hall with warm bokeh lights and a subtle gold rim light around the character, so the image works cropped to a circle.`;
}

export const CHAMBER_PROMPT = `${ART_STYLE}
Wide establishing shot of the grand North Pole council chamber of "The AI Elf Council": a circular hall carved from dark pine wood and ice,
a large round table of polished evergreen wood with a glowing golden inlaid star at its center, five empty carved high-backed chairs around the far side of the table,
a tall arched window showing falling snow and green aurora borealis, garlands, warm lanterns, a large ornate chair for Santa in the foreground seen from behind.
No characters. Atmospheric, cinematic, darker at the edges so text can be overlaid in the middle.`;
