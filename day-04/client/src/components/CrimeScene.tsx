import { useState } from 'react';
import {
  HOTSPOTS,
  type ChatTurn,
  type GameLocation,
  type PublicClue,
  type PublicSuspect,
} from '../lib/game';
import { Pill } from './ui';
import { Portrait } from './Portrait';
import { Interrogation } from './Interrogation';

/**
 * The interactive crime scene: a hand-illustrated vector of Santa's workshop
 * with clickable hotspots. Searching a spot reveals the clues hidden there and
 * files them onto the evidence board.
 */
export function CrimeScene({
  locations,
  cluesByLocation,
  searched,
  onSearch,
  suspects,
  chats,
  activeSuspect,
  onSelectSuspect,
  onUpdateChat,
  gameId,
  primeSuspectId,
}: {
  locations: GameLocation[];
  cluesByLocation: Record<string, PublicClue[]>;
  searched: Set<string>;
  onSearch: (locationId: string) => void;
  suspects: PublicSuspect[];
  chats: Record<string, ChatTurn[]>;
  activeSuspect: string | null;
  onSelectSuspect: (id: string | null) => void;
  onUpdateChat: (suspectId: string, turns: ChatTurn[]) => void;
  gameId: string;
  primeSuspectId: string | null;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [sceneFailed, setSceneFailed] = useState(false);
  const activeSuspectObj = suspects.find((s) => s.id === activeSuspect) ?? null;

  const open = (id: string) => {
    if (!searched.has(id)) onSearch(id);
    setSelected(id);
  };

  const selectedLoc = locations.find((l) => l.id === selected) ?? null;
  const selectedClues = selected ? (cluesByLocation[selected] ?? []) : [];
  const selHotspot = HOTSPOTS.find((h) => h.id === selected) ?? null;

  return (
    <div className="space-y-5">
      {/* ----- Illustrated workshop (full width) ----- */}
      <div className="glass relative overflow-hidden p-2 sm:p-3">
        {/* Persons of interest — integrated into the scene card */}
        <div className="mb-2 flex items-center gap-2 px-1 pt-1">
          <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.14em] text-[#8ba0a0]">
            Suspects
          </span>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5 py-1">
            {suspects.map((s) => {
              const active = activeSuspect === s.id;
              const asked = (chats[s.id] ?? []).filter((t) => t.role === 'user').length;
              return (
                <button
                  key={s.id}
                  onClick={() => onSelectSuspect(active ? null : s.id)}
                  aria-pressed={active}
                  title={`${s.name} — ${s.role}`}
                  aria-label={`Interrogate ${s.name}`}
                  className={`focusable relative shrink-0 rounded-full p-0.5 transition-all ${
                    active ? 'bg-[#E8B85A]' : 'bg-white/10 hover:bg-white/25'
                  }`}
                  style={active ? { filter: 'drop-shadow(0 0 7px rgba(232,184,90,0.55))' } : undefined}
                >
                  <Portrait id={s.id} size={40} />
                  {asked > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#176B53] px-0.5 font-mono text-[9px] font-bold text-white ring-2 ring-[#16343b]">
                      {asked}
                    </span>
                  )}
                  {primeSuspectId === s.id && (
                    <span className="absolute -left-1 -top-1 text-[11px]" aria-hidden>
                      ⭐
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <div className="gold-divider mb-2 opacity-50" />

        {/* Compact toolbar header */}
        <div className="mb-2 flex items-center justify-between gap-3 px-1">
          <div className="flex min-w-0 items-center gap-2 text-[13px] text-[#c7d2d2]">
            <span aria-hidden>🔍</span>
            <span className="truncate">
              <span className="font-semibold text-[#FFE3A2]">Search the workshop</span>
              <span className="hidden sm:inline"> — click a glowing magnifier to examine it</span>
            </span>
          </div>
          <Pill tone="gold" className="shrink-0 whitespace-nowrap">
            {searched.size}/{HOTSPOTS.length} searched
          </Pill>
        </div>
        <div className="scene-cursor relative w-full" style={{ aspectRatio: '1000 / 560' }}>
          {sceneFailed ? (
            <WorkshopArt />
          ) : (
            <img
              src="/art/crime-scene.jpg"
              alt="An illustration of Santa's workshop"
              onError={() => setSceneFailed(true)}
              className="absolute inset-0 h-full w-full rounded-[12px] object-cover"
            />
          )}

          {/* Crime-scene camera framing */}
          <span className="pointer-events-none absolute inset-0 z-[1] rounded-[12px] shadow-[inset_0_0_90px_rgba(0,0,0,0.55)]" />
          <span className="cam-bracket left-2 top-2 rounded-tl-md border-l-2 border-t-2" />
          <span className="cam-bracket right-2 top-2 rounded-tr-md border-r-2 border-t-2" />
          <span className="cam-bracket bottom-2 left-2 rounded-bl-md border-b-2 border-l-2" />
          <span className="cam-bracket bottom-2 right-2 rounded-br-md border-b-2 border-r-2" />
          <span className="pointer-events-none absolute left-3 top-2.5 z-[3] font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#FFD27F]/85">
            ◉ REC · Scene 004
          </span>

          {/* Numbered evidence markers */}
          {HOTSPOTS.map((h, idx) => {
            const isSearched = searched.has(h.id);
            const isSel = selected === h.id;
            const found = (cluesByLocation[h.id] ?? []).length;
            return (
              <button
                key={h.id}
                onClick={() => open(h.id)}
                className="focusable group absolute z-[4] -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${h.left}%`, top: `${h.top}%` }}
                aria-label={`Search ${h.label}${isSearched ? ` (${found} clue${found === 1 ? '' : 's'} found)` : ''}`}
              >
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-full border-2 font-mono text-[15px] font-bold transition-all duration-200 sm:h-11 sm:w-11 ${
                    isSel
                      ? 'scale-110 border-[#FFD27F] bg-[#E8B85A] text-[#0B2026]'
                      : isSearched
                        ? 'border-[rgba(47,174,122,0.95)] bg-[rgba(47,174,122,0.4)] text-[#d6ffe9]'
                        : 'marker-pulse border-[#FFD27F] bg-[rgba(232,184,90,0.35)] text-[#0B2026]'
                  }`}
                >
                  {isSearched ? <CheckIcon className={isSel ? 'text-[#0B2026]' : 'text-[#d6ffe9]'} /> : idx + 1}
                </span>
                <span className="pointer-events-none absolute left-1/2 top-full mt-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-[#0B2026]/90 px-2 py-0.5 text-[10px] font-semibold text-[#FFE3A2] opacity-0 transition-opacity group-hover:opacity-100 sm:text-[11px]">
                  {h.label}
                </span>
              </button>
            );
          })}

          {/* Clue popover anchored to the clicked marker */}
          {selectedLoc && selHotspot && (
            <>
              <button
                className="absolute inset-0 z-[3] cursor-default"
                aria-label="Dismiss clue"
                onClick={() => setSelected(null)}
              />
              <div
                className="absolute z-[6] w-[min(84vw,320px)]"
                style={{
                  left: `${selHotspot.left}%`,
                  top: `${selHotspot.top}%`,
                  transform: `translate(${selHotspot.left > 55 ? 'calc(-100% - 16px)' : '16px'}, ${
                    selHotspot.top > 42 ? 'calc(-100% - 16px)' : '16px'
                  })`,
                }}
              >
                <div className="anim-pop glass-strong p-3">
                <div className="mb-1 flex items-start justify-between gap-2">
                  <h4 className="text-[14px] font-bold leading-tight text-[#FFF8EB]">{selectedLoc.name}</h4>
                  <button
                    onClick={() => setSelected(null)}
                    aria-label="Close"
                    className="focusable -mr-1 -mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[14px] text-[#9fb3b3] hover:bg-white/10 hover:text-white"
                  >
                    ✕
                  </button>
                </div>
                <p className="mb-2 text-[11px] italic leading-snug text-[#9fb3b3]">{selectedLoc.description}</p>
                <div className="scroll-dark max-h-[230px] space-y-2 overflow-y-auto pr-1">
                  {selectedClues.length === 0 ? (
                    <p className="text-[12.5px] text-[#9fb3b3]">
                      You search carefully but find nothing of interest here.
                    </p>
                  ) : (
                    selectedClues.map((clue) => (
                      <div
                        key={clue.id}
                        className="rounded-[8px] border border-[rgba(232,184,90,0.3)] bg-[rgba(232,184,90,0.1)] p-2.5"
                      >
                        <div className="mb-1 flex items-start gap-1.5">
                          <span className="mt-0.5 shrink-0">
                            <ClueIcon />
                          </span>
                          <span className="text-[13px] font-bold leading-snug text-[#FFE3A2]">{clue.title}</span>
                        </div>
                        <p className="text-[12px] leading-snug text-[#eef4f4]">{clue.text}</p>
                      </div>
                    ))
                  )}
                </div>
                </div>
              </div>
            </>
          )}

          {/* Right-aligned interrogation popover over the scene */}
          {activeSuspectObj && (
            <>
              <button
                className="absolute inset-0 z-[7] cursor-default bg-[#030c10]/45"
                aria-label="Close interrogation"
                onClick={() => onSelectSuspect(null)}
              />
              <div className="anim-rise absolute bottom-2 right-2 top-2 z-[8] w-[min(92%,380px)]">
                <div className="glass-strong h-full overflow-hidden rounded-[14px]">
                  <Interrogation
                    gameId={gameId}
                    suspect={activeSuspectObj}
                    chat={chats[activeSuspectObj.id] ?? []}
                    onUpdateChat={(turns) => onUpdateChat(activeSuspectObj.id, turns)}
                    onClose={() => onSelectSuspect(null)}
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function CheckIcon({ className = '' }: { className?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
      <path d="M5 12.5l4.5 4.5L19 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
function ClueIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M12 2a7 7 0 00-4 12.7V17a1 1 0 001 1h6a1 1 0 001-1v-2.3A7 7 0 0012 2z"
        stroke="#FFD27F"
        strokeWidth="1.8"
      />
      <path d="M9 21h6M10 18.5h4" stroke="#FFD27F" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** The illustrated workshop backdrop. */
function WorkshopArt() {
  return (
    <svg
      viewBox="0 0 1000 560"
      className="absolute inset-0 h-full w-full rounded-[12px]"
      preserveAspectRatio="xMidYMid slice"
      aria-label="An illustration of Santa's workshop"
    >
      <defs>
        <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3a2a24" />
          <stop offset="100%" stopColor="#2a1d18" />
        </linearGradient>
        <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#5a3f2e" />
          <stop offset="100%" stopColor="#432e22" />
        </linearGradient>
        <radialGradient id="sky" cx="40%" cy="35%" r="80%">
          <stop offset="0%" stopColor="#13415a" />
          <stop offset="100%" stopColor="#0a2436" />
        </radialGradient>
        <radialGradient id="warmlight" cx="50%" cy="20%" r="70%">
          <stop offset="0%" stopColor="rgba(255,221,150,0.22)" />
          <stop offset="100%" stopColor="rgba(255,221,150,0)" />
        </radialGradient>
      </defs>

      {/* Walls & floor */}
      <rect x="0" y="0" width="1000" height="400" fill="url(#wall)" />
      <rect x="0" y="380" width="1000" height="180" fill="url(#floor)" />
      <rect x="0" y="378" width="1000" height="6" fill="#2a1d18" />
      <rect x="0" y="0" width="1000" height="560" fill="url(#warmlight)" />
      {/* floor boards */}
      {[120, 320, 520, 720, 920].map((x) => (
        <line key={x} x1={x} y1="384" x2={x - 30} y2="560" stroke="#2a1d18" strokeWidth="3" opacity="0.5" />
      ))}

      {/* String lights */}
      <path d="M0 26 Q250 70 500 30 T1000 34" stroke="#143b2e" strokeWidth="3" fill="none" />
      {Array.from({ length: 14 }).map((_, i) => {
        const colors = ['#ff5a4a', '#ffd27f', '#4fd49a', '#78c6e8'];
        const x = 40 + i * 68;
        const y = 40 + Math.sin(i) * 10 + (i % 2) * 6;
        return <circle key={i} cx={x} cy={y} r="5" fill={colors[i % 4]} opacity="0.95" />;
      })}

      {/* Window with moon + snow (upper-left, above cooling rack) */}
      <g>
        <rect x="90" y="70" width="230" height="150" rx="8" fill="#1a2d33" />
        <rect x="98" y="78" width="214" height="134" rx="4" fill="url(#sky)" />
        <circle cx="150" cy="118" r="26" fill="#f4efd8" opacity="0.9" />
        <circle cx="162" cy="110" r="22" fill="#1a2d33" opacity="0.5" />
        {Array.from({ length: 20 }).map((_, i) => (
          <circle
            key={i}
            cx={104 + (i * 53) % 202}
            cy={86 + ((i * 37) % 118)}
            r={1.4 + (i % 3) * 0.6}
            fill="#ffffff"
            opacity="0.8"
          />
        ))}
        <line x1="205" y1="78" x2="205" y2="212" stroke="#1a2d33" strokeWidth="6" />
        <line x1="98" y1="145" x2="312" y2="145" stroke="#1a2d33" strokeWidth="6" />
      </g>

      {/* Cooling rack (crime scene) beneath window ~20%,50% */}
      <g>
        <rect x="120" y="258" width="170" height="12" rx="3" fill="#8a6a3a" />
        <rect x="128" y="248" width="154" height="12" rx="3" fill="#b58a4a" />
        {Array.from({ length: 9 }).map((_, i) => (
          <line key={i} x1={132 + i * 17} y1="248" x2={132 + i * 17} y2="260" stroke="#8a6a3a" strokeWidth="2" />
        ))}
        {/* a couple of stray crumbs */}
        <circle cx="150" cy="246" r="2.5" fill="#d8a24a" />
        <circle cx="235" cy="245" r="2" fill="#d8a24a" />
        <text x="150" y="300" fill="#ffb3a8" fontSize="15" fontWeight="700" fontFamily="DM Sans">
          EMPTY!
        </text>
        <rect x="120" y="270" width="170" height="70" fill="#5a3f2e" opacity="0.4" />
      </g>

      {/* Ledger stand (center ~57%,42%) */}
      <g>
        <rect x="548" y="300" width="12" height="100" fill="#8a6a3a" />
        <rect x="520" y="394" width="70" height="10" rx="3" fill="#6a4a2a" />
        <g transform="rotate(-6 555 250)">
          <rect x="512" y="214" width="90" height="70" rx="5" fill="#7a2531" />
          <rect x="520" y="222" width="74" height="54" rx="3" fill="#f0e6cf" />
          {[232, 242, 252, 262].map((y) => (
            <line key={y} x1="528" y1={y} x2="586" y2={y} stroke="#b7a888" strokeWidth="2" />
          ))}
          <text x="528" y="236" fill="#7a2531" fontSize="9" fontWeight="700" fontFamily="DM Mono">
            NICE
          </text>
        </g>
      </g>

      {/* Mixing station (center ~45%,70%) */}
      <g>
        <rect x="360" y="400" width="220" height="90" rx="6" fill="#6a4a30" />
        <rect x="360" y="400" width="220" height="14" rx="6" fill="#8a6a3a" />
        {/* big bowl */}
        <path d="M400 400 a46 46 0 0 0 92 0 Z" fill="#d8d2c6" />
        <ellipse cx="446" cy="400" rx="46" ry="10" fill="#efe9dd" />
        <ellipse cx="446" cy="398" rx="34" ry="7" fill="#caa15a" />
        {/* rolling pin */}
        <rect x="500" y="388" width="70" height="12" rx="6" fill="#c89a63" transform="rotate(-8 535 394)" />
        <rect x="492" y="390" width="12" height="8" rx="3" fill="#8a6a3a" transform="rotate(-8 498 394)" />
      </g>

      {/* Toy workbench (lower-left ~15%,80%) */}
      <g>
        <rect x="60" y="430" width="200" height="90" rx="6" fill="#5c3f2a" />
        <rect x="60" y="430" width="200" height="12" rx="6" fill="#7a5436" />
        {/* toy soldier */}
        <rect x="92" y="396" width="20" height="38" rx="4" fill="#b3261e" />
        <circle cx="102" cy="392" r="10" fill="#f3c49a" />
        <rect x="94" y="380" width="16" height="8" fill="#20323a" />
        {/* little blocks */}
        <rect x="170" y="408" width="22" height="22" rx="3" fill="#4fd49a" />
        <rect x="196" y="412" width="18" height="18" rx="3" fill="#78c6e8" />
        {/* saw */}
        <path d="M226 420 l24 -8 l2 8 Z" fill="#cfd6d8" />
        <rect x="222" y="418" width="10" height="7" rx="2" fill="#8a6a3a" />
      </g>

      {/* Chimney with stockings (right ~86%,40%) */}
      <g>
        <rect x="820" y="150" width="150" height="250" fill="#7a4a3a" />
        {/* brick lines */}
        {[180, 212, 244, 276, 308, 340, 372].map((y) => (
          <line key={y} x1="820" y1={y} x2="970" y2={y} stroke="#5c3326" strokeWidth="3" opacity="0.7" />
        ))}
        {Array.from({ length: 24 }).map((_, i) => (
          <line
            key={i}
            x1={820 + (i % 4) * 38 + (Math.floor(i / 4) % 2) * 19}
            y1={150 + Math.floor(i / 4) * 32}
            x2={820 + (i % 4) * 38 + (Math.floor(i / 4) % 2) * 19}
            y2={182 + Math.floor(i / 4) * 32}
            stroke="#5c3326"
            strokeWidth="3"
            opacity="0.6"
          />
        ))}
        {/* mantel */}
        <rect x="800" y="300" width="190" height="20" rx="4" fill="#9a6a4a" />
        {/* dark firebox */}
        <rect x="848" y="320" width="94" height="80" rx="4" fill="#160d0a" />
        <circle cx="880" cy="388" r="8" fill="#ff7a3d" opacity="0.6" />
        <circle cx="905" cy="390" r="6" fill="#ffb03d" opacity="0.6" />
        {/* stockings */}
        <path d="M835 300 l0 26 q-12 2 -12 14 l20 0 q10 0 10 -14 l0 -26 Z" fill="#b3261e" />
        <rect x="833" y="296" width="16" height="7" fill="#fff" />
        <path d="M905 300 l0 26 q-12 2 -12 14 l20 0 q10 0 10 -14 l0 -26 Z" fill="#176b53" />
        <rect x="903" y="296" width="16" height="7" fill="#fff" />
      </g>

      {/* Reindeer stable arch (right ~72%,83%) */}
      <g>
        <path d="M620 520 L620 440 Q720 388 820 440 L820 520 Z" fill="#3a2a1e" />
        <path d="M636 520 L636 452 Q720 410 804 452 L804 520 Z" fill="#20160f" />
        {/* hay */}
        <path d="M650 512 l20 -16 M662 512 l16 -14 M690 512 l10 -12 M740 512 l-14 -16 M770 512 l-18 -14"
          stroke="#c9a24a" strokeWidth="3" strokeLinecap="round" opacity="0.8" />
        {/* a hanging lantern */}
        <line x1="720" y1="440" x2="720" y2="458" stroke="#8a6a3a" strokeWidth="2" />
        <rect x="712" y="458" width="16" height="20" rx="3" fill="#ffd27f" opacity="0.9" />
      </g>

      {/* Little Christmas tree (far left corner) */}
      <g>
        <polygon points="360,250 410,250 385,200" fill="#176b53" />
        <polygon points="352,290 418,290 385,232" fill="#176b53" />
        <polygon points="345,330 425,330 385,268" fill="#1d7a5f" />
        <rect x="378" y="330" width="14" height="18" fill="#6a4a2a" />
        <circle cx="385" cy="198" r="6" fill="#ffd27f" />
        <circle cx="368" cy="278" r="4" fill="#ff5a4a" />
        <circle cx="402" cy="300" r="4" fill="#78c6e8" />
        <circle cx="378" cy="312" r="4" fill="#ffd27f" />
      </g>
    </svg>
  );
}
