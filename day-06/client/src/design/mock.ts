// Contract: shared sample data for The AI Elf Council drafts.
export type ElfId = "penny" | "sparky" | "holly" | "dash" | "jingles";
export type Speaker = ElfId | "santa";
export type Phase = "opening" | "debate" | "vote" | "recommendation";
export type Stance = "for" | "against" | "cautious";
export type VoteChoice = "for" | "against";
export type ElfColor = "chart-1" | "chart-2" | "chart-3" | "chart-4" | "chart-5";
export type SantaActionId = "interrupt" | "ask" | "add-info" | "another-round" | "decide";
export type Elf = { id: ElfId; name: string; title: string; focus: string; color: ElfColor; stance: Stance };
export type Dilemma = { id: string; title: string; summary: string };
export type TranscriptLine = { id: string; round: number; phase: Phase; speaker: Speaker; repliesTo: string | null; text: string };
export type Vote = { elf: ElfId; vote: VoteChoice; reason: string; changedMind: boolean };
export type Session = { id: string; dilemma: string; date: string; outcome: string; votesFor: number; votesAgainst: number; santaDecision: string };
export type PhaseStep = { id: Phase; label: string; description: string };
export type SantaAction = { id: SantaActionId; label: string; hint: string };
export type Recommendation = { dilemmaId: string; headline: string; majority: { elves: ElfId[]; opinion: string }; minority: { elves: ElfId[]; opinion: string }; conditions: string[] };
export type NewInfo = { id: string; label: string; detail: string; reactions: Record<ElfId, string> };
// export const collection: { name: string; day: number; totalDays: number; dayLabel: string; appTitle: string; logoPath: string }
// export const elves: Elf[]
// export const dilemmas: Dilemma[]
// export const activeDilemmaId: string
// export const phases: PhaseStep[]
// export const santaActions: SantaAction[]
// export const transcript: TranscriptLine[]
// export const votes: Vote[]
// export const recommendation: Recommendation
// export const elfAnswers: Record<ElfId, string[]>
// export const interruptReplies: Record<ElfId, string>
// export const newInfoOptions: NewInfo[]
// export const anotherRoundLines: TranscriptLine[]
// export const sessions: Session[]
// export const daysUntilChristmas: number
// @end-contract

export const collection = {
  name: "Advent of Genie Apps",
  day: 8,
  totalDays: 24,
  dayLabel: "DAY 06 / 24",
  appTitle: "The AI Elf Council",
  logoPath:
    "M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z",
};

export const elves: Elf[] = [
  { id: "penny", name: "Penny", title: "Keeper of the Candy-Cane Ledger", focus: "Finance", color: "chart-1", stance: "against" },
  { id: "sparky", name: "Sparky", title: "Chief Tinkerer", focus: "Innovation", color: "chart-2", stance: "for" },
  { id: "holly", name: "Holly", title: "Warden of the Evergreen", focus: "Sustainability", color: "chart-3", stance: "for" },
  { id: "dash", name: "Dash", title: "Master of the Midnight Route", focus: "Operations", color: "chart-4", stance: "against" },
  { id: "jingles", name: "Jingles", title: "Guardian of Christmas Spirit", focus: "Christmas spirit", color: "chart-5", stance: "cautious" },
];

export const dilemmas: Dilemma[] = [
  { id: "d1", title: "Swap half the reindeer for an electric sleigh?", summary: "Sparky's workshop built a battery sleigh that is twice as fast. Do we fly it this Christmas Eve, and what happens to the reindeer?" },
  { id: "d2", title: "Let an AI sort the Naughty or Nice list", summary: "The list hit 2.1 billion names. A model could check it twice in an hour, but can a machine judge kindness?" },
  { id: "d3", title: "Wrap every gift in recycled paper only", summary: "Holly wants to stop using new paper. Recycled stock costs more and the colors are duller." },
  { id: "d4", title: "Open a second workshop in the Southern Hemisphere", summary: "A workshop near Patagonia would cut delivery time for half the world, but split the elves across two poles." },
  { id: "d5", title: "Give the elves Boxing Day off", summary: "The workshop runs straight into next year's toy prototypes. A rest day costs a day of production." },
  { id: "d6", title: "Let children track their gift in real time", summary: "A live map of every present would thrill kids, but might spoil the surprise and reveal the route." },
];

export const activeDilemmaId = "d1";

export const phases: PhaseStep[] = [
  { id: "opening", label: "Opening", description: "Each elf states a first view" },
  { id: "debate", label: "Debate", description: "The elves answer each other" },
  { id: "vote", label: "Vote", description: "Each elf casts a vote" },
  { id: "recommendation", label: "Recommendation", description: "The council's advice to Santa" },
];

export const santaActions: SantaAction[] = [
  { id: "interrupt", label: "Interrupt", hint: "Stop the current speaker and take the floor" },
  { id: "ask", label: "Ask an elf", hint: "Put a direct question to one elf" },
  { id: "add-info", label: "Add new info", hint: "Share a fact the council hasn't heard" },
  { id: "another-round", label: "Another round", hint: "Let the elves debate once more" },
  { id: "decide", label: "Make final decision", hint: "Close the session with your ruling" },
];

export const transcript: TranscriptLine[] = [
  { id: "t1", round: 1, phase: "opening", speaker: "santa", repliesTo: null, text: "Ho ho, council. Sparky's electric sleigh is ready. Do we fly it this year?" },
  { id: "t2", round: 1, phase: "opening", speaker: "sparky", repliesTo: "t1", text: "It does the whole route in 9 hours instead of 31. We'd finally have time for second helpings of cookies." },
  { id: "t3", round: 1, phase: "opening", speaker: "penny", repliesTo: "t1", text: "The batteries cost 4.2 million candy canes. That's three years of the toy budget." },
  { id: "t4", round: 1, phase: "opening", speaker: "holly", repliesTo: "t1", text: "Reindeer moss is getting scarce. An electric sleigh charged from the aurora would leave no trace in the sky." },
  { id: "t5", round: 1, phase: "opening", speaker: "dash", repliesTo: "t1", text: "One charge covers 400 million chimneys. We'd need 5 recharging stops, and nobody has tested a mid-air swap." },
  { id: "t6", round: 1, phase: "opening", speaker: "jingles", repliesTo: "t1", text: "Children leave carrots for the reindeer. What do they leave for a battery?" },
  { id: "t7", round: 2, phase: "debate", speaker: "sparky", repliesTo: "t5", text: "Dash, the reindeer could pull the sleigh during each swap. They stay part of the night." },
  { id: "t8", round: 2, phase: "debate", speaker: "penny", repliesTo: "t7", text: "So we pay for batteries and reindeer feed. Twice the cost, half the savings." },
  { id: "t9", round: 2, phase: "debate", speaker: "holly", repliesTo: "t8", text: "Penny, the sleigh lasts 50 years. Spread across that, it costs less than the hay." },
  { id: "t10", round: 2, phase: "debate", speaker: "jingles", repliesTo: "t7", text: "If Rudolph still leads the way, I can live with a little hum under the bells." },
];

export const votes: Vote[] = [
  { elf: "penny", vote: "against", reason: "The budget can't carry batteries and reindeer in the same year.", changedMind: false },
  { elf: "sparky", vote: "for", reason: "Faster delivery means fewer cold cocoa mugs going to waste.", changedMind: false },
  { elf: "holly", vote: "for", reason: "Aurora power keeps the sky clean for every Christmas to come.", changedMind: false },
  { elf: "dash", vote: "against", reason: "The mid-air battery swap hasn't flown once. Test it first.", changedMind: false },
  { elf: "jingles", vote: "for", reason: "With Rudolph leading and the reindeer pulling the swaps, the magic stays.", changedMind: true },
];

export const recommendation: Recommendation = {
  dilemmaId: "d1",
  headline: "Fly a hybrid sleigh on the Pacific route this year",
  majority: {
    elves: ["sparky", "holly", "jingles"],
    opinion: "Use the electric sleigh on one route, with Rudolph leading and the reindeer pulling during every battery swap.",
  },
  minority: {
    elves: ["penny", "dash"],
    opinion: "Wait a year. Test the mid-air swap in December trials and spread the battery cost over two budgets.",
  },
  conditions: [
    "Run three test flights before December 20",
    "Keep the full reindeer team on standby",
    "Cap battery spending at 1.5 million candy canes",
  ],
};

export const elfAnswers: Record<ElfId, string[]> = {
  penny: [
    "If we lease the batteries instead, the cost drops to 900,000 candy canes a year.",
    "The cookie budget is safe either way. I checked twice.",
  ],
  sparky: [
    "I can have a prototype swap rig ready by December 15.",
    "The sleigh also plays carols through its runners. I couldn't resist.",
  ],
  holly: [
    "Each reindeer eats 12 kilos of moss a night. The tundra needs a rest.",
    "We could plant one fir tree for every hour the sleigh saves.",
  ],
  dash: [
    "The Pacific route has the fewest chimneys per mile. It's the safest test.",
    "Give me a backup sleigh in Reykjavik and I'll sleep better.",
  ],
  jingles: [
    "Let the children hear bells, not a motor. Keep the bells.",
    "Ask the reindeer. Dasher told me he'd love an easier night.",
  ],
};

export const interruptReplies: Record<ElfId, string> = {
  penny: "Of course, Santa. I'll hold my numbers.",
  sparky: "Sorry! I get excited about volts.",
  holly: "Go ahead, Santa. The trees can wait.",
  dash: "Floor's yours. Clock's still running though.",
  jingles: "Ho ho, the big elf speaks!",
};

export const newInfoOptions: NewInfo[] = [
  {
    id: "n1",
    label: "Rudolph wants to retire after this year",
    detail: "Rudolph told Mrs. Claus his nose is getting dimmer.",
    reactions: {
      penny: "That saves on nose polish, at least.",
      sparky: "The sleigh's headlights could guide us next year.",
      holly: "Let him retire to the moss meadows. He's earned it.",
      dash: "Without Rudolph, foggy routes need the sleigh's radar.",
      jingles: "Then this year must be his best flight ever.",
    },
  },
  {
    id: "n2",
    label: "A blizzard is forecast over the North Atlantic",
    detail: "Storm winds of 140 km/h on the night of December 24.",
    reactions: {
      penny: "Storm delays cost us. Speed is worth something now.",
      sparky: "The electric sleigh is heavier. It holds steady in wind.",
      holly: "Batteries drain faster in the cold. Pack spares.",
      dash: "I'd rather the reindeer fly that leg. They know storms.",
      jingles: "A snowy Christmas Eve. The children will love it.",
    },
  },
];

export const anotherRoundLines: TranscriptLine[] = [
  { id: "r3-1", round: 3, phase: "debate", speaker: "dash", repliesTo: "t9", text: "Holly, if Sparky delivers the swap rig by the 15th, I'll fly a test myself." },
  { id: "r3-2", round: 3, phase: "debate", speaker: "penny", repliesTo: "r3-1", text: "A lease and one test route. I could sign off on that." },
  { id: "r3-3", round: 3, phase: "debate", speaker: "sparky", repliesTo: "r3-2", text: "Deal. The rig will be ready, bells and all." },
];

export const sessions: Session[] = [
  { id: "s1", dilemma: "Hire 200 seasonal elves from the Snow Village", date: "2024-12-01", outcome: "Approved with a two-week training camp", votesFor: 4, votesAgainst: 1, santaDecision: "Hired 150 elves and paired each with a mentor" },
  { id: "s2", dilemma: "Replace the coal for naughty kids with a kindness letter", date: "2024-12-02", outcome: "Approved unanimously", votesFor: 5, votesAgainst: 0, santaDecision: "Letters go out with a small chance to earn a gift" },
  { id: "s3", dilemma: "Move the toy deadline up to December 20", date: "2024-12-03", outcome: "Rejected", votesFor: 1, votesAgainst: 4, santaDecision: "Kept December 22 and added an extra night shift" },
  { id: "s4", dilemma: "Let Mrs. Claus run the cookie quality board", date: "2024-12-04", outcome: "Approved", votesFor: 5, votesAgainst: 0, santaDecision: "Mrs. Claus now tastes every batch" },
  { id: "s5", dilemma: "Make every toy repairable by children", date: "2024-12-05", outcome: "Approved for wooden toys only", votesFor: 3, votesAgainst: 2, santaDecision: "Started with wooden trains and dollhouses" },
  { id: "s6", dilemma: "Answer letters by video message", date: "2024-12-06", outcome: "Split council, Santa decided", votesFor: 2, votesAgainst: 3, santaDecision: "Kept handwritten replies for every child" },
  { id: "s7", dilemma: "Sell North Pole snow globes to fund the workshop", date: "2024-12-07", outcome: "Rejected", votesFor: 2, votesAgainst: 3, santaDecision: "No sales. Snow globes stay a gift" },
];

export const daysUntilChristmas = 17;
