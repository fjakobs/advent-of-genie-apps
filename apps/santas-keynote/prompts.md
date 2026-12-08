# Santa's Keynote: Reindeer vs. Electric Drones — Prompts

Everything typed into Genie app builder while building `aogc-day-7`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-10-16 16:43 UTC

_Attached: [`advent-of-genie-design-system.txt`](<../shared/advent-of-genie-design-system.txt>), [`image-generation.md`](<../shared/image-generation.md>)_

**Live Presentation Sessions — Presenter & Participant Modes**

Turn Santa's presentation into a live, interactive, multiplayer experience with two connected modes.

**Presenter Mode**  
- Present the six-slide Santa's Reindeer vs. Electric Drones keynote in an immersive full-screen experience.  
- Start a live presentation session with a unique session code and QR code.  
- Control slide navigation, animations, and the opening and closing of audience polls.  
- Display live audience participation and poll results directly on the relevant slides, with smooth animated updates as votes arrive.  
- Show how many participants have joined the session.  
- Keep presenter controls unobtrusive so that the slides remain cinematic and visually engaging.

**Participant Mode**  
- Join a live presentation from a phone using a QR code or short session code.  
- No account or login required for participants.  
- See the current slide title and any available interactive activity, rather than duplicating the entire presentation.  
- Vote on questions, respond to polls, and participate in interactive decisions.  
- Show confirmation when a vote has been submitted, and prevent duplicate votes within the same session.  
- Automatically follow the presenter as slides change.

**Interactive Polls**  
Include audience participation at key moments in the story:

- Slide 2: "What's Santa's biggest delivery challenge?" — Multiple-choice poll.  
- Slide 4: "Who will deliver faster: reindeer or drones?" — Audience prediction before the animated simulation.  
- Slide 5: "How much should Santa invest in drones?" — Interactive budget allocation or range slider.  
- Slide 6: "Should we replace the reindeer?" — Final vote: Keep Reindeer / Go All-In on Drones / Hybrid Fleet.

Votes must be shared across all participants in the same session and persist reliably. Results should synchronize automatically and appear on the presenter's slide as they arrive, without refreshing.

Use live results to influence the narrative where appropriate. For example, the final slide should reveal the audience's chosen strategy with a celebratory animation featuring the winning option.

**Visual Experience**  
- Maintain the established cinematic 3D Christmas art direction and consistent AI-generated imagery across all slides.  
- Make live vote results part of the presentation visuals, not a separate dashboard.  
- Animate result bars, counters, and other visual elements smoothly.  
- Support multiple independent presentation sessions without mixing participant votes.  
- Allow the presenter to reset polls for a new presentation.

The result should feel like a magical, interactive Christmas keynote where the audience becomes Santa's board of directors and helps determine the future of Christmas deliveries.

## 2026-10-19 13:36 UTC

for demo purposes I want each user to provide a user name when opening the participant view and manage sessions in memory. use session storage to maintain the client session per browser window. Use websockets between clients and server. server is a single machine so we can keep state in memory

## 2026-10-19 14:12 UTC

/deploy

## 2026-10-20 11:20 UTC

I want to add add least one slide with a diagram with live data. Maybe treat the nyctaxi data as reindeer deliveries and draw some interesting conclusions from it
