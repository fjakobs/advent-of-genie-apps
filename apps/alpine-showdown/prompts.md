# Alpine Showdown: Human vs. AI — Prompts

Everything typed into Genie app builder while building `gaoc-day-11`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## Session 1 (2026-10-15): Build Day 11: Alpine Showdown — Human vs. AI, a fast-paced,…

### 2026-10-15 08:38 UTC

_Attached: [`Low-Poly Twin-Lane Ski Run.png`](<attachments/Low-Poly Twin-Lane Ski Run.png>), [`advent-of-genie-design-system.txt`](<../shared/advent-of-genie-design-system.txt>), [`image-generation.md`](<../shared/image-generation.md>)_

Build Day 11: Alpine Showdown — Human vs. AI, a fast-paced, visually polished downhill skiing survival game where a human player competes against an AI opponent powered by Databricks AI_DECIDE.

Gameplay

Two skiers race simultaneously down separate, side-by-side slopes within the same mountain landscape.

The human controls their skier using the left and right arrow keys (also support A/D).

The AI controls its own skier, using Databricks AI_DECIDE to make steering decisions based on upcoming obstacles and the current game state.

Both skiers face identical obstacle sequences to ensure a fair competition.

Obstacles include pine trees, rocks, and other alpine hazards.

Both skiers automatically move downhill, with speed and difficulty gradually increasing.

Hitting any obstacle immediately eliminates that skier.

The surviving skier continues until they also crash. Whoever survives the longest distance wins.

Allow instant restarts and keep track of wins, losses, and personal best distances.

Visual experience

Use the attached image as the primary visual reference.

Recreate its beautiful minimalist, low-poly alpine aesthetic: white snow, angular dark cliffs, geometric evergreen trees, pastel teal mountain backgrounds, and soft shadows.

Use a near-top-down camera angle, looking down onto both slopes.

Present both slopes together within one continuous, full-screen mountain environment, separated naturally by a rocky ridge rather than two independent game windows.

Keep both skiers roughly in the top third of the screen. The skiers remain at a relatively fixed vertical position while the mountain terrain and obstacles scroll beneath them, creating the sensation of continuous downhill movement.

Skiers move horizontally to dodge obstacles, leaning into turns and leaving curved ski tracks and subtle snow particles.

Make the environment feel alive through smooth scrolling, gently winding slopes, atmospheric depth, and occasional changes in mountain scenery.

Keep the interface minimal: Human and AI labels, live distance counters, and a clear indication when a skier crashes.

Add satisfying crash animations, a dramatic winner announcement, and a quick Play Again option.

Prioritize fluid gameplay, responsive controls, and a premium arcade-game feel.

AI opponent

Use Databricks AI_DECIDE as the actual decision-making mechanism for the computer-controlled skier, not just as a decorative integration.

Give the AI information about its position, nearby obstacles, available escape paths, and current speed.

Let AI_DECIDE choose between steering left, steering right, or continuing straight.

Make the AI competitive but imperfect so the human has a realistic chance of winning.

Design the AI integration to preserve smooth, real-time gameplay even when model decisions take time.

Include a subtle optional visualization of the AI's decisions to demonstrate that Databricks AI is actively controlling the opponent.

Overall goal

Create a genuinely fun, addictive, replayable browser game that demonstrates how Databricks AI_DECIDE can power an autonomous game opponent.

The experience should feel like a real indie arcade game, not a Databricks demo dashboard. Use the supplied image as visual guidance and prioritize the gameplay experience over additional features.[Low-Poly Twin-Lane Ski Run.png][advent-of-genie-design-system.txt][image-generation.md] use image gen models to generate game assets if neccessary

### 2026-10-15 09:07 UTC

It's too easy

### 2026-10-15 09:07 UTC

and game over when one of the players dies

### 2026-10-15 09:22 UTC

make the ai as good as possible. don't lmit it

### 2026-10-15 09:33 UTC

now the AI doesn't do anything and just goes straight. Add the first obstacle to that going straight causes a crash and fix the AI

### 2026-10-15 09:56 UTC

don't you use the ai_decide REST endpoint?

### 2026-10-15 09:56 UTC

you MUST use ai functions REST API

### 2026-10-15 10:09 UTC

add gate that the skiers need to go through or it's game over so they have to move more. we might have to reduce obstacles and make sure that there are no obstacles right before and after a gate

### 2026-10-15 10:27 UTC

the gates look ugly. Replace them with two flags that the skiers need to pass through

### 2026-10-15 10:27 UTC

also make the game progressivley more difficult by incresing speed and number of obstacles. Make sure bother skiers have the same gates and obstacles

### 2026-10-15 10:27 UTC

add "p" as hotkey for pause

### 2026-10-15 10:27 UTC

flags should both point right

### 2026-10-15 10:38 UTC

the triangles on the right side of the rightmost the slope look odd

## Session 2 (2026-10-15): I want to experiment with the design and the rendering. To…

### 2026-10-15 12:13 UTC

I want to experiment with the design and the rendering. To do that add a separate page under "/design" where we only render the game screen without any interactive gameplay. Add a HUD style UI to tweak UI elements such a number of trees, colors, angles, etc. Keep the HUD very simple to start with

### 2026-10-15 12:13 UTC

add a pause/play button for the animation and have it paused by default

### 2026-10-15 12:13 UTC

make it so that you (the agent) can read the values of the HUB through the design API

### 2026-10-15 12:13 UTC

the animation of the edges is jumpy and not smooth. I want smooth animation of the slope scrolling down

### 2026-10-15 12:13 UTC

the edge itself can be edgy but scrolling needs to be smooth

### 2026-10-15 12:27 UTC

i want to give the game a more simetric look. let's start by rotating the slopes 20 degree to the right and make the angle configurable in the HUD

### 2026-10-15 12:27 UTC

also add a HUD entry to control the jitter of the slope edges

### 2026-10-15 12:34 UTC

open the design page

### 2026-10-15 12:37 UTC

add a boolean option to keep flags and trees straigh (no rotation)

### 2026-10-15 12:37 UTC

apply 12 deg rotation and 0.024 jitter

### 2026-10-15 12:37 UTC

default to upright

### 2026-10-15 12:46 UTC

now to the mountain rendering. i want straight lines from each of the vertices on the right edge to the bottom of the page. make the angle configurable but start with 0 degrees (straight down). then fill the areas such that it looks like shadows. Keep same shades of gray as we have now

### 2026-10-15 12:46 UTC

draw from left to right so the right slope overwrite the mountain of the left slope

### 2026-10-15 12:55 UTC

render order is wrong. first rock on left edge, then slope, then rock on right edge, then repeat for the second slope

### 2026-10-15 12:55 UTC

also no trees outside of the slope

### 2026-10-15 12:55 UTC

you draw the rocks from the wrong edge of the slope

### 2026-10-15 13:12 UTC

the mointains disappear with negative angles - should be visible

### 2026-10-16 08:35 UTC

this looks better but on animation the rock segments cycle colors. each rock segment should have a fixed color that doesn;t change

### 2026-10-16 08:39 UTC

open design view

### 2026-10-16 08:41 UTC

i want to simulate lighing by computing the angle between the fictional sun and the rock wall. we can use the angle of the edge as an approximation.

### 2026-10-16 09:10 UTC

open design view

### 2026-10-16 09:11 UTC

set shadow angle to -15

### 2026-10-16 09:11 UTC

as the edges are scrolled out of view at the top, the rock faces also disappear, which results in an ugly black gap at the top

### 2026-10-16 09:58 UTC

the rock angle is still wrong

### 2026-10-16 10:53 UTC

open design mode. I want to modify the angle

### 2026-10-16 10:53 UTC

I can't seem to change the angle of the rocks anymore

### 2026-10-16 11:20 UTC

take values from hud. shadow angle on the left (relative to the screen) side of the slope screen should be same as on the right side.

### 2026-10-16 11:31 UTC

add a small animation when passing through a gate. use design mode. add a button to the hud to trigger the animation

### 2026-10-16 13:26 UTC

enter design mode. I want to adjust the angles

### 2026-10-16 13:27 UTC

apply the changed values

### 2026-10-16 13:27 UTC

some of the rock faces still disappear too early as the slope scrolls out of view

### 2026-10-16 13:27 UTC

you need to go to design page for debugging

### 2026-10-16 13:27 UTC

fixed!

### 2026-10-16 13:58 UTC

/deploy

### 2026-10-16 14:51 UTC

_Attached: [`Screenshot 2026-10-15 at 10.00.52.png`](<attachments/Screenshot 2026-10-15 at 10.00.52.png>)_

instead of having a black background in the left screen side I'd want something that looks more like the background on this picture: [Screenshot 2026-10-15 at 10.00.52.png]. go to design mode

## Session 3 (2026-10-16): instead of having a black background in the left screen…

### 2026-10-16 14:57 UTC

_Attached: [`Screenshot 2026-10-15 at 10.00.52.jpg`](<attachments/Screenshot 2026-10-15 at 10.00.52.jpg>)_

instead of having a black background in the left screen side I'd want something that looks more like the background on this picture: [Screenshot 2026-10-15 at 10.00.52.jpg]. go to design mode

### 2026-10-16 14:57 UTC

try navigating again. I messed with it

### 2026-10-16 14:57 UTC

also apply 16 deg rotation and 22 deg shadow angle

### 2026-10-16 15:01 UTC

the background is not anything like the green backgrond from the referenced image. It's just a different shade of gray

### 2026-10-16 15:02 UTC

now the rock is green. keep the colors for the rock

### 2026-10-16 15:03 UTC

no _ i want the rock colors like before. Then add some details to the green background like mountain shapes

### 2026-10-16 15:10 UTC

the green horizon looks good but I don't want it on the to. I only want it between the left side of the screen and the slope

### 2026-10-16 15:15 UTC

deploy

### 2026-10-16 15:15 UTC

apply the changes from the UI

### 2026-10-16 15:30 UTC

add a bit more obstacles

### 2026-10-16 15:33 UTC

deploy
