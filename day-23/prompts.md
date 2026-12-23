# Day 23 — Prompts

Everything typed into Genie app builder while building `app-di79`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## Session 1 (2026-12-21): [advent-of-genie-des…

### 2026-12-21 10:16 UTC

_Attached: [`Caroloke-02-App-Builder-Sing-Along.txt`](<attachments/Caroloke-02-App-Builder-Sing-Along.txt>), [`advent-of-genie-design-system.txt`](<../shared/advent-of-genie-design-system.txt>), [`image-generation.md`](<../shared/image-generation.md>)_


## Session 2 (2026-12-21): 

### 2026-12-21 10:57 UTC

_Attached: [`Caroloke-03-Read-Music-After-Ingest.txt`](<attachments/Caroloke-03-Read-Music-After-Ingest.txt>)_


## Session 3 (2026-12-21): 

### 2026-12-21 11:59 UTC

_Attached: [`Caroloke-04-App-Builder-Compose (1).txt`](<attachments/Caroloke-04-App-Builder-Compose (1).txt>)_


### 2026-12-21 15:46 UTC

resume

### 2026-12-21 16:12 UTC

is there a better replacement for sol? maybe an anthropic model?

### 2026-12-21 16:12 UTC

use haiku

### 2026-12-21 16:16 UTC

_Attached: [`Caroloke-Audio-Eval.txt`](<attachments/Caroloke-Audio-Eval.txt>)_


## Session 4 (2026-12-21): 

### 2026-12-21 18:42 UTC

_Attached: [`Caroloke-K-P-Pop-and-Live-Bands.txt`](<attachments/Caroloke-K-P-Pop-and-Live-Bands.txt>)_


## Session 5 (2026-12-21): fetch artifacts from…

### 2026-12-21 19:28 UTC

_Attached: [`Caroloke-Winter-Studio.txt`](<attachments/Caroloke-Winter-Studio.txt>)_

fetch artifacts from https://e2-dogfood.staging.cloud.databricks.com/browse/folders/3576426451094563?o=6051921418418893

### 2026-12-21 19:32 UTC

check this /Workspace/Users/fabian.jakobs@databricks.com/aogc/day22/Caroloke-Winter-Studio

### 2026-12-21 19:38 UTC

_Attached: `Caroloke-Winter-Studio-Part-2.zip`_

part 1

### 2026-12-21 19:40 UTC

_Attached: `Caroloke-Winter-Studio-Part-1.zip`_

part 2

### 2026-12-21 19:41 UTC

Redesign the Sing Along stage with the new art

### 2026-12-21 19:54 UTC

Redesign the Remix chat beside the stage

### 2026-12-21 20:07 UTC

Redesign the Compare takes view

### 2026-12-21 20:13 UTC

Redesign the My presets screen

### 2026-12-21 20:25 UTC

apply the same design to the scan screens

### 2026-12-21 20:38 UTC

Find out why the reading stalls at 78%

### 2026-12-21 20:38 UTC

figure out why scanning takes to long and make sure to give more feedback while importing

### 2026-12-21 20:39 UTC

don't be afraid of re-designs

### 2026-12-21 20:54 UTC

Make double-checks faster with a lighter check

### 2026-12-21 20:59 UTC

Use the careful check for handwriting only

### 2026-12-21 21:01 UTC

Improve Caroloke's musical performance engine.

I have attached a reference recording generated independently from the exact same O Tannenbaum MusicXML file. It sounds considerably more musical than the current app.

Use this recording as your acoustic reference. Reproduce its qualities through procedural synthesis and improve upon them.

Preserve the existing UI, functionality, AI integration and arrangements.

Do not use recorded samples, SoundFonts or prerecorded backing tracks.

STEP 1 — Establish the baseline

Use the existing browser and backend audio evaluation APIs to capture the current performance.

Listen to both the current performance and the attached reference using an audio-capable model.

Identify the audible differences.

Previous independent analysis of the current application found:

- All 42 comparable melody pitches were correct.  
- The initial C4 pickup was missing from the recording.  
- Melody fundamental amplitude varied by only 1.5 dB.  
- Repeated musical passages had 99.994% waveform correlation.  
- The lead instrument sounded excessively synthetic.  
- The accompaniment was rigid and repetitive.

Investigate these findings before making changes.

STEP 2 — Implement the reference piano synthesizer

The attached reference was generated with a relatively simple additive piano synthesizer.

Implement an equivalent instrument in the application's existing audio engine.

Use 12 harmonic partials with these relative amplitudes:

[1.0, 0.49, 0.26, 0.12, 0.08, 0.068,  
 0.035, 0.021, 0.010, 0.015, 0.006, 0.003]

For harmonic h, starting at 1, use stretched partial frequencies:

frequency = fundamental * h *  
            sqrt(1 + 0.000105 * (h*h - 1))

For each partial, combine two slightly detuned oscillators:

60% at the calculated frequency  
40% at frequency * 1.00125

Apply velocity-sensitive harmonic brightness.

partialAmplitude =  
    harmonicAmplitude * velocity^(0.31 * (h - 1))

Higher velocities should produce a brighter sound.

Apply independent exponential decay to each partial:

decayRate =  
    0.68 + fundamental / 830 + 0.31 * (h - 1)

envelope =  
    exp(-time * decayRate) *  
    (0.69 + 0.31 * exp(-time * 9))

Use a fast, smooth attack:

attack = 1 - exp(-time * 370)

After note release:

release = exp(-timeSinceRelease * 11)

Allow previous notes to decay naturally underneath subsequent notes.

Skip frequencies above Nyquist.

Add subtle algorithmic room reverberation with approximately 22 ms initial delay, a rapidly decaying diffuse tail and an initial wet level around 18%.

Maintain sufficient headroom.

Implement this efficiently using an AudioWorklet or an equivalent procedural DSP engine. Avoid creating excessive numbers of independent Web Audio nodes.

Use these parameters as a reproducible starting point, then refine by listening.

STEP 3 — Introduce musical interpretation

This is critical.

The MusicXML contains the melody and chord symbols, but does not contain expressive dynamics, phrasing or articulation.

Introduce a separate musical interpretation layer.

Score  
→ Arrangement  
→ Expressive performance  
→ Instrument synthesis  
→ Mix

Never modify the original score to achieve expressive playback.

The reference recording used the following normalized melody velocities for the three phrases.

Opening A:

[0.54, 0.90, 0.42, 0.67, 0.59,  
 0.98, 0.44, 0.74, 0.47, 0.77,  
 0.56, 0.88, 0.55, 0.69, 0.57]

Middle B:

[0.65, 0.91, 0.52, 1.00,  
 0.60, 0.87, 0.54, 0.79,  
 0.43, 0.69, 0.50, 0.92,  
 0.60, 0.76, 0.44, 0.55]

Returning A:

[0.44, 0.78, 0.36, 0.61, 0.58,  
 0.88, 0.46, 0.74, 0.50, 0.79,  
 0.55, 0.89, 0.53, 0.62, 0.48]

Use these values as a reference fixture to validate the engine.

Then implement a general interpretation algorithm that produces similar musical qualities for arbitrary songs.

Consider:

- Phrase structure  
- Strong and weak beats  
- Natural word stress  
- Musical tension and resolution  
- Melodic direction  
- Note duration  
- Repeated notes  
- Breathing points  
- Cadences  
- Differences between recurring sections

Preserve explicit dynamics and articulation from imported scores.

Use approximately 97% of the written note duration for ordinary connected notes, with natural release tails.

Where appropriate, shorten notes immediately before breathing points to approximately 70%.

Allow the final note to resonate.

Keep melody onset times precise for karaoke.

Avoid uniform velocity, indiscriminate randomization and excessive artificial rubato.

STEP 4 — Improve the accompaniment

The current accompaniment sounds too much like an automatic keyboard accompaniment preset.

For the default arrangement, create an intimate piano performance.

The reference used:

- A clearly articulated piano melody  
- A much quieter bass note at the beginning of each measure  
- Gentle broken chords  
- Occasional sustained chord voicings  
- Natural voice leading  
- Different accompaniment patterns across measures  
- Space between phrases  
- No percussion  
- No bells  
- No dominant flute

Bass velocity was approximately 0.39.

Inner accompaniment voices used velocities between 0.23 and 0.31.

The bass entered approximately 12 ms after the melody downbeat.

Use different inversions and accompaniment patterns according to the harmony and musical phrase.

Give the melody priority.

Avoid playing every instrument continuously.

Ensure the melody guide remains independently adjustable and can be completely muted.

STEP 5 — Make AI responsible for musical interpretation

Extend the existing automatic AI model routing with a musical interpretation task using the strongest available music reasoning model.

Give it the normalized score, lyrics, harmony, phrase structure, selected instruments and intended mood.

Have it produce a validated, structured performance plan containing:

- Phrase-level dynamic curves  
- Melodic emphasis  
- Articulation  
- Breathing points  
- Accompaniment patterns  
- Instrument entrances and exits  
- Harmonic voicings  
- Repeated-section variation  
- Cadence treatment

The AI acts as a musical director.

The deterministic audio engine performs the resulting plan.

Do not have the model generate raw audio or executable synthesis code.

Cache and persist the resolved interpretation with the song or arrangement.

Provide a deterministic musical interpretation fallback when AI is unavailable.

Do not invoke AI during ordinary playback.

STEP 6 — Improve the default sound

Make the new expressive piano arrangement the default for learning a melody-only Christmas song.

Preserve existing saved arrangements.

Offer these performance choices through the existing controls and Remix chat:

- Solo piano  
- Intimate acoustic  
- Warm Christmas ensemble  
- As written

Make it possible to say:

"Play it more gently."  
"Make it sound like someone playing piano at home."  
"Give it more emotion."  
"Leave more space between phrases."  
"Make the accompaniment less busy."

Interpret these as musical performance instructions.

STEP 7 — Validate the result by listening

Use the existing audio evaluation APIs yourself during development.

Capture:

A. The original application performance.  
B. The attached reference recording.  
C. The new application performance.

Compare loudness-matched versions using blind listening with a verified audio-capable model.

Evaluate:

- Piano realism  
- Musical phrasing  
- Expressiveness  
- Natural articulation  
- Accompaniment quality  
- Balance  
- Ease of singing along  
- Mechanical repetition

Ask for timestamped, actionable feedback.

Iterate up to three times.

The objective is to achieve at least the musical quality of the attached reference recording.

STEP 8 — Acceptance tests

For the O Tannenbaum practice edition:

- All 46 melody attacks are audible.  
- Initial C4 begins correctly.  
- First F4 occurs 625 ms after C4.  
- The musical timeline remains 22.500 seconds, excluding release tails.  
- Tempo remains 96 BPM.  
- All melody pitches remain unchanged.  
- The returning A phrase has intentional expressive differences.  
- Melody dynamics follow the musical phrases.  
- Karaoke timing remains within 50 ms.  
- No clipping, clicks, dropouts or voice stealing.  
- Playback works on mobile and desktop.

Also test at least two other imported Christmas songs to demonstrate that the improvement generalizes.

Do not hardcode the production implementation for O Tannenbaum.

Return downloadable before-and-after audio recordings, actual listening results, measured performance metrics and remaining limitations.

Do not declare completion based solely on code compilation or automated unit tests. Verify the musical result.

### 2026-12-21 21:03 UTC

_Attached: `Caroloke-Piano.mp3.zip`_


### 2026-12-21 21:40 UTC

_Attached: [`preview-drawing-1.png`](<attachments/preview-drawing-1.png>)_

<feedback>{"url":"/","viewport":{"width":1150,"height":861},"scroll":{"x":0,"y":532},"page":{"width":1140,"height":1393},"image":{"x":0,"y":532,"width":1140,"height":861},"shapes":[{"type":"pen","color":"red","x":47,"y":1135,"width":263,"height":51,"points":[[254,1135],[239,1135],[182,1135],[113,1135],[68,1137],[51,1155],[52,1168],[99,1172],[134,1178],[144,1184],[166,1185],[186,1186],[205,1186],[229,1187],[263,1185],[295,1183],[307,1181],[309,1178],[310,1160],[297,1155],[273,1152],[250,1144],[236,1142],[235,1140]],"elements":[{"tagName":"button","source":null,"textContent":"My scanned song"}]},{"type":"text","color":"red","x":299,"y":1144,"text":"this should be derived from the scan"}]}</feedback>

### 2026-12-21 21:56 UTC

_Attached: [`preview-drawing-2.png`](<attachments/preview-drawing-2.png>)_

<feedback>{"url":"/sing","viewport":{"width":1150,"height":861},"scroll":{"x":0,"y":0},"page":{"width":1150,"height":861},"image":{"x":0,"y":0,"width":1150,"height":861},"shapes":[{"type":"pen","color":"red","x":442,"y":65,"width":294,"height":72,"points":[[584,71],[577,71],[561,71],[531,71],[503,75],[475,85],[455,96],[445,105],[442,113],[446,119],[474,130],[520,137],[569,137],[626,137],[665,137],[711,137],[731,137],[736,131],[731,117],[704,95],[642,72],[576,66],[547,68],[527,65]],"elements":[{"tagName":"h1","source":null,"textContent":"O Tannenbaum"}]}]}</feedback>

### 2026-12-21 21:58 UTC

_Attached: [`preview-drawing-3.png`](<attachments/preview-drawing-3.png>)_

<feedback>{"url":"/","viewport":{"width":1150,"height":861},"scroll":{"x":0,"y":0},"page":{"width":1140,"height":1393},"image":{"x":0,"y":0,"width":1140,"height":861},"shapes":[{"type":"text","color":"red","x":170,"y":163,"text":"this page needs to be re-designed as well"}]}</feedback>

### 2026-12-21 22:02 UTC

add jazz as a preset

### 2026-12-21 22:08 UTC

add a "download wav" or mp3 feature

### 2026-12-21 22:20 UTC

Add the remix name to downloaded files

### 2026-12-22 08:35 UTC

rename the app to "MerryMix"

### 2026-12-22 08:43 UTC

I'm playimg joy to thje world. At 0:14 i hear a pause which is too long. then again between then line transitions. figure out what went wrong. either at import or at playback. I can provide the imported image

### 2026-12-22 08:47 UTC

in that case first make sure that songs, remixes, uploaded images, and chat history are all persisted in a database

### 2026-12-22 09:02 UTC

Rescan Joy to the World and find the pause

### 2026-12-22 09:03 UTC

_Attached: [`Joy-to-the-World.jpg`](<attachments/Joy-to-the-World.jpg>)_


### 2026-12-22 09:56 UTC

what was the problem?

### 2026-12-22 09:57 UTC

make playing more karaoke style with a symbol (dot, start, etc) per not and then jump from note to note

### 2026-12-22 09:57 UTC

the "joy to the world" image contains the lyrics of four verses. make sure the import functioanlty can import multiple verses and the player can play them with a small pause in between

### 2026-12-22 10:28 UTC

Expand the existing application's instrument library with 10 new high-quality synthesized instruments and a dedicated 8-bit Christmas preset with its own sound engine.

Preserve the existing UI, song library, MusicXML import, AI composition, chat, arrangements, presets and playback architecture.

Read the existing project documentation and inspect the current synthesis engine before implementing.

The priority is musical quality, expressiveness and distinctive instrument character.

All sounds must be synthesized procedurally. No recorded samples, SoundFonts, prerecorded loops or external audio generation services.

Implement this in four checkpoints.

==================================================  
CHECKPOINT 1 — NEW INSTRUMENTS  
==================================================

Add the following ten instruments to the existing instrument registry.

Each instrument must have:

- A distinctive synthesis implementation  
- Velocity-sensitive dynamics and timbre  
- Natural attack, sustain and release  
- Appropriate playable range  
- Instrument-specific articulations  
- Suitable musical roles  
- Polyphony limits  
- Mixer controls  
- A matching illustrated stage asset  
- Support for AI arrangement and instrument selection  
- Deterministic offline rendering  
- Independent preview and solo functionality

Reuse existing DSP components where appropriate.

1. CELESTA

Create a delicate, magical orchestral keyboard sound.

Use modal synthesis with a soft hammer excitation.

Starting frequency ratios:  
1.0, 2.01, 3.98, 5.43, 7.12

Relative amplitudes:  
1.0, 0.38, 0.22, 0.09, 0.035

Use a fast but rounded attack, independently decaying partials and a long, delicate resonance.

Higher partials should decay faster.

Add subtle sympathetic resonance.

Make the celesta softer, warmer and less piercing than the existing glockenspiel.

Musical roles:  
- Christmas melodies  
- Sparkling countermelodies  
- Delicate introductions  
- Orchestral arrangements

2. RHODES ELECTRIC PIANO

Create a warm, expressive vintage electric piano.

Use a combination of FM synthesis and additive synthesis to model the tine and resonator.

Implement:  
- Velocity-sensitive FM modulation  
- Bell-like initial transient  
- Warm sustained fundamental  
- Increasing harmonic complexity at higher velocities  
- Subtle mechanical key noise generated procedurally  
- Soft amplifier saturation  
- Optional stereo tremolo  
- Optional subtle chorus

Soft playing should sound mellow and round.  
Hard playing should produce a characteristic bright bark.

Musical roles:  
- Jazz  
- Soul  
- Bossa nova  
- Contemporary Christmas arrangements  
- K-pop ballads

3. CHURCH ORGAN

Implement a pipe organ with selectable registrations.

Synthesize individual ranks using combinations of sine waves and carefully shaped harmonic spectra.

Support these stops:

- 16-foot Bourdon  
- 8-foot Principal  
- 8-foot Flute  
- 4-foot Octave  
- 2-foot Super Octave  
- Mixture  
- Optional soft reed

Implement realistic pipe attack, subtle air noise, individual pipe tuning variation and natural release.

Provide three registrations:

- Chapel  
- Cathedral  
- Grand Organ

Use a dedicated algorithmic cathedral reverb with adjustable decay and pre-delay.

Avoid overwhelming the melody with low frequencies or excessive reverberation.

4. ACCORDION

Implement a convincing free-reed instrument.

Use multiple band-limited reed oscillators with a controlled harmonic spectrum.

Include:

- Two or three slightly detuned reeds  
- Musette tuning  
- Bellows-pressure modulation  
- Direction-dependent articulation  
- Natural attack and release  
- Subtle mechanical noise  
- Independent bass and chord registers

Long notes should develop through simulated bellows pressure.

Phrase boundaries should influence bellows movement.

Musical roles:  
- French chanson  
- Alpine folk music  
- Waltz  
- Tango-inspired arrangements

5. HARP

Implement a plucked-string physical model using fractional delay lines or digital waveguide synthesis.

Include:

- Frequency-dependent damping  
- Plucking-position filtering  
- Velocity-sensitive excitation  
- Soundboard resonances  
- Sympathetic string resonance  
- Long natural decay  
- Explicit damping articulation

Support idiomatic:

- Broken chords  
- Rolled chords  
- Ascending and descending arpeggios  
- Glissandi constrained to the current harmony or scale

Avoid making it sound like a generic synthesizer pluck.

6. NYLON-STRING GUITAR

Extend the existing guitar synthesis architecture with a dedicated classical guitar model.

Implement:

- Six individually tuned strings  
- Softer excitation than the electric guitar  
- Finger and fingernail excitation variations  
- Body resonances  
- Warm, rapidly decaying upper harmonics  
- Fractional-delay pitch correction  
- Natural string damping  
- Subtle generated finger movement noise

Support:

- Fingerpicking  
- Arpeggios  
- Bass-and-chord accompaniment  
- Soft strumming  
- Muted strokes  
- Bossa nova syncopation

Generate physically plausible guitar voicings.

Respect string ranges and avoid impossible simultaneous notes on the same string.

7. BRUSHED DRUMS

Create an expressive acoustic jazz brush kit.

Synthesize:

- Circular brush sweeps  
- Short brush accents  
- Soft snare taps  
- Muted kick  
- Light ride cymbal  
- Pedal hi-hat

Use filtered noise excitation, resonant membranes and metallic resonators.

Model continuous circular brush movement with changing pressure and spectral colour.

Vary individual strokes according to musical accents.

Support subtle swing patterns.

Avoid repetitive identical noise bursts.

Musical roles:  
- Intimate jazz  
- Lounge  
- Acoustic Christmas  
- Bossa nova

8. FRENCH HORN

Implement a warm orchestral brass instrument.

Use a band-limited harmonic excitation source with dynamic spectral shaping and resonant brass-body filtering.

Include:

- Soft breath-driven attack  
- Gradual harmonic development  
- Velocity-dependent brightness  
- Smooth legato transitions  
- Controlled vibrato  
- Crescendo and diminuendo  
- Natural release  
- Optional ensemble mode

Provide distinct soft, sustained and accented articulations.

The horn should sound noble, warm and rounded.

Avoid excessive brightness or a generic sawtooth brass sound.

9. PIZZICATO STRINGS

Extend the existing orchestral string engine with dedicated plucked articulations.

Support:

- Violin pizzicato  
- Viola pizzicato  
- Cello pizzicato  
- Double bass pizzicato

Use short physical-model string excitation combined with instrument-specific body resonances.

Implement different decay times, attack characteristics and damping for each register.

Support both individual instruments and small ensembles.

Musical roles:  
- Playful orchestral accompaniment  
- Light classical arrangements  
- Waltzes  
- Rhythmic Christmas arrangements  
- Cinematic accents

10. SYNTHESIZED CHOIR

Treat this as a flagship instrument.

Create a convincing wordless choir entirely through procedural vocal synthesis.

Implement four independently controlled sections:

- Soprano  
- Alto  
- Tenor  
- Bass

Use a glottal excitation model with harmonic spectral tilt, breath noise and parallel formant resonators.

Support the vowels:

- Ah  
- Oh  
- Ooh  
- Ee  
- Mm

Use register-appropriate formant frequencies.

Allow smooth interpolation between vowel shapes.

Simulate multiple individual singers per section with:

- Small independent tuning differences  
- Independent vibrato phase and speed  
- Subtle entrance-time variation  
- Individual spectral characteristics  
- Shared phrase dynamics  
- Staggered breathing  
- Natural consonant-free attacks

Avoid chorus effects that simply duplicate one identical oscillator.

Provide three ensemble sizes:

- Chamber choir  
- Church choir  
- Grand choir

Support sustained chord voicings, gentle harmonic movement, dynamic swells and short responses between vocal phrases.

Keep the choir behind the human singer by default.

Do not attempt intelligible lyrics in this iteration.

==================================================  
CHECKPOINT 2 — 8-BIT CHRISTMAS  
==================================================

Create a dedicated preset called "8-bit Christmas".

It should sound like a beautifully arranged Christmas soundtrack from a late-1980s home video game console.

Create an original chiptune arrangement engine with authentic hardware-inspired limitations.

This requires dedicated instruments.

11. CHIP PULSE LEAD

Band-limited pulse oscillator.

Selectable duty cycles:

- 12.5%  
- 25%  
- 50%  
- 75%

Implement:

- Stepped volume envelopes  
- Fast pitch slides  
- Delayed vibrato  
- Duty-cycle modulation  
- Short ornamental notes  
- Retrigger articulation

Use this as the primary melody guide.

12. CHIP PULSE HARMONY

Second independent pulse channel.

Support:

- Countermelodies  
- Echo responses  
- Rapid arpeggios  
- Rhythmic chord stabs  
- Duty-cycle contrast with the lead

Use rapid cycling through chord tones to simulate polyphony on a monophonic channel.

13. CHIP TRIANGLE BASS

Implement a stepped triangle waveform with a hardware-inspired 32-step sequence.

Use a rounded low-frequency sound with limited amplitude modulation.

Support:

- Root and fifth patterns  
- Walking bass  
- Octave jumps  
- Syncopation  
- Brief pitch slides

14. CHIP NOISE DRUMS

Implement a deterministic linear-feedback shift register noise generator.

Use different clock rates, envelopes and noise modes to produce:

- Snare  
- Hi-hat  
- Cymbal  
- Percussion accents

Use fast downward pitch sweeps from a synthesized oscillator or the triangle channel for kick drum effects.

No recorded percussion.

15. CHIP ARPEGGIATOR

Implement a reusable musical pattern generator.

Support:

- Ascending  
- Descending  
- Up and down  
- Root, fifth, octave  
- Chord cycling  
- Broken octaves  
- Alternating harmony patterns

Allow hardware-inspired rapid note cycling, for example 30–60 pitch updates per second, as well as tempo-synchronized subdivisions.

Ensure the resulting pitches belong to the current harmony.

The arpeggiator consumes an existing pulse channel when authentic mode is active.

8-BIT ARRANGEMENT RULES

Provide two modes:

Authentic  
- Two monophonic pulse channels  
- One monophonic triangle channel  
- One noise channel  
- Strict voice allocation  
- No modern effects by default  
- No simultaneous notes on a single pulse channel

Enhanced  
- Additional harmony channels  
- Wider stereo image  
- Subtle delay  
- Additional synthesized percussion  
- Richer arrangement while retaining the chiptune character

Default to Authentic.

The preset should create a genuine arrangement with:

- A short recognizable musical introduction when enabled  
- Clear melody  
- Driving bass  
- Rapid harmonic arpeggios  
- Rhythmic percussion  
- Countermelodies during vocal rests  
- Variation between repeated sections  
- A satisfying ending flourish

Preserve the melody and lyric mapping.

Respect the singing rhythm lock.

Allow the user to request variations through chat, including:

"Make it sound like an old platform game."  
"Give it a faster arcade feel."  
"Make it more mysterious."  
"Turn it into a retro boss battle."  
"Make it sound like a peaceful snowy village."  
"Use only four channels."  
"Add more arpeggios."

Create original musical patterns without copying existing game soundtracks.

8-BIT VISUAL TREATMENT

When 8-bit Christmas is active, give the existing stage a tasteful temporary pixel-art interpretation.

Preserve the mature Winter Studio aesthetic.

Use:

- Pixel-art versions of the active instruments  
- A limited winter colour palette  
- Pixelated stage lighting  
- Small channel activity meters  
- An animated pixel star following the melody  
- Subtle pixel snow  
- Short visual accents synchronized to percussion

Keep typography and lyrics highly readable.

Do not change the global Advent header or songbook design.

Restore the regular stage when switching to another preset.

==================================================  
CHECKPOINT 3 — NEW MUSICAL PRESETS  
==================================================

Use the expanded instrument collection to create the following additional presets.

Each preset must contain its own arrangement logic, instrument selection, voicing, phrasing, dynamics and mixing.

1. Christmas in Vienna  
Strings, French horn, harp and celesta.  
Flowing classical orchestration with elegant dynamic movement.

2. Midnight Jazz Club  
Rhodes, upright bass, brushed drums and optional existing saxophone.  
Warm lounge atmosphere, tasteful reharmonization and subtle swing.

3. Christmas Cathedral  
Church organ, synthesized choir and existing bells.  
Spacious sacred arrangement with carefully controlled reverberation.

4. Enchanted Music Box  
Celesta, harp and pizzicato strings.  
Delicate, playful and magical.

5. Christmas in Paris  
Accordion, nylon-string guitar and upright bass.  
Expressive melodic replies and light French waltz accompaniment.

6. Bossa Christmas  
Nylon-string guitar, Rhodes, brushed percussion and soft bass.  
Relaxed syncopation with sophisticated chord voicings.

7. Alpine Christmas  
Accordion, acoustic guitar, pizzicato bass and bells.  
Traditional acoustic folk character.

8. Cinematic Christmas  
Orchestral strings, French horn, harp and choir.  
Gradual build from an intimate opening to a rich orchestral finale.

9. 8-bit Christmas  
Use the dedicated chiptune engine described above.

Preserve all existing presets.

Give each new preset a distinctive album cover matching the existing vintage screen-printed artwork direction.

Integrate all instruments and presets into:

- Instrument registry  
- Instrument selection  
- Mixer  
- AI arrangement capabilities  
- Musical interpretation layer  
- Remix chat  
- Preset management  
- Saved versions  
- A/B comparison  
- Offline audio rendering  
- Audio evaluation

Allow users to combine styles and instruments conversationally.

Examples:

"Add a soft choir to the last verse."  
"Replace the piano with a Rhodes."  
"Keep the reggae rhythm but add an accordion."  
"Make the harp more prominent."  
"Add a French horn response after each phrase."  
"Turn the accompaniment into 8-bit but keep the acoustic piano melody."

Style combinations must preserve locked settings and existing user edits.

==================================================  
CHECKPOINT 4 — AUDIO QUALITY AND VALIDATION  
==================================================

Use the existing callable audio evaluation APIs yourself during development.

Do not rely exclusively on automated event tests.

Create a diagnostic audition for each new instrument containing:

- Soft and loud notes  
- Multiple registers  
- Repeated notes  
- Short and sustained articulation where applicable  
- A musical phrase  
- Chords where supported

Render and listen to each instrument individually.

Evaluate whether it is recognizable, musically expressive and clearly distinguishable from related instruments.

Specifically compare:

- Celesta versus glockenspiel  
- Rhodes versus acoustic piano  
- Accordion versus organ  
- Harp versus nylon guitar  
- Pizzicato versus bowed strings  
- Brushed drums versus ordinary drums  
- Synthesized choir versus generic synth pads  
- Chip pulse lead versus ordinary synthesizer

Render O Tannenbaum using all nine new presets.

Also test at least two other imported songs.

Use verified audio-capable model evaluation to identify:

- Mechanical phrasing  
- Unpleasant resonances  
- Excessive brightness  
- Artificial repetition  
- Poor voice leading  
- Unbalanced mixing  
- Clipping  
- Lack of stylistic identity  
- Interference with the human singer

Iterate on the weakest instruments and arrangements.

TECHNICAL ACCEPTANCE

Verify:

- All 15 new instrument or pattern-generator capabilities work.  
- All nine presets produce playable arrangements.  
- Every sound is generated locally without samples.  
- The authentic 8-bit mode respects its four-channel limit.  
- No aliasing from partials above Nyquist.  
- Stable tuning at 44.1 and 48 kHz.  
- No dropped notes, stuck voices or clicks.  
- No uncontrolled CPU or memory growth.  
- Existing saved arrangements remain playable.  
- Switching instruments during playback works.  
- Instrument animations follow actual audible events.  
- Lyrics remain synchronized within 50 ms.  
- The melody guide can be muted independently.  
- Transposition preserves unpitched percussion.  
- Saved arrangements reopen without AI inference.  
- Mobile and desktop playback remain responsive.

Use adaptive synthesis quality on slower devices.

Reduce unison voices and quiet upper partials first.  
Protect melody, bass and rhythmic timing.

Provide downloadable audio previews of the new instruments and presets.

Return a compact acceptance report with actual results, measured performance, listening feedback and remaining limitations.

Update the project documentation and agent instructions to cover the expanded instrument registry and chiptune architecture.

Do not declare completion based solely on a successful build.

### 2026-12-22 10:28 UTC

commit what you have now and then procees

### 2026-12-22 14:59 UTC

Move on to the 8-bit Christmas voices

### 2026-12-22 14:59 UTC

i did like the bars that visualized the notes before. bring them back and combine it with the caraoke dots

### 2026-12-22 15:10 UTC

resume with the 8bit voices and preset

### 2026-12-23 10:53 UTC

Make the 8-bit flute sound more retro

### 2026-12-23 11:00 UTC

improve instrucments. yu might have to re-create some

### 2026-12-23 12:35 UTC

in "O tannenbaum" i feel that the pause at 0:08 between "oTannenBaum" and "Ein Stern ..." is too short. check the source materis and check it we have an import error or a player error or if it is ok

### 2026-12-23 12:51 UTC

_Selected element: `<div>` at `None` ("The new arrangement ...")_

Fix the comments:  
1. what's wrong?
