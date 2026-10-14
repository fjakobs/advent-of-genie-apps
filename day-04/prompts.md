# Day 4 — Prompts

Everything typed into Genie app builder while building `aogc-day-4`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-10-14 09:17 UTC

_Attached: [`advent-of-genie-design-system.txt`](../shared/advent-of-genie-design-system.txt)_

Build an interactive Christmas mystery game called "Who Stole Santa's Cookies?" for Day 4 of Advent of Genie Apps.

Santa's freshly baked cookies have mysteriously disappeared from his workshop. The player is a detective tasked with solving the crime.

The game should include:

Crime scene: An interactive illustration of Santa's workshop where players can discover hidden clues.

Suspects: Five quirky Christmas characters, each with a distinct personality, motive, alibi, and secrets.

Interrogations: Players can freely question suspects using natural language. Characters respond in character, revealing information based on what they know.

Evidence board: Collect clues, examine evidence, and connect discoveries to suspects.

AI-generated mystery: Each new game randomly selects the culprit and creates a consistent mystery with clues, motives, and misleading evidence.

Accusation: Players choose the culprit and explain their reasoning. The game evaluates their theory against the actual evidence.

Grand reveal: A funny, dramatic ending reveals what really happened, including the culprit's motive.

Replayability: Each playthrough features a different mystery, encouraging players to investigate again.

Make the experience playful, surprising, and humorous, with memorable characters and satisfying detective gameplay.

## 2026-10-14 10:11 UTC

_Selected element: `<div>` at `client/src/components/Interrogation.tsx:104:14` ("*adjusts apron with ...")_

i want markdown rendering here

## 2026-10-14 10:20 UTC

/deploy

## 2026-10-14 10:25 UTC

_Attached: [`image-generation.md`](../shared/image-generation.md)_

use image generation to create better artwork

## 2026-10-14 11:01 UTC

_Selected element: `<img>` at `client/src/components/CrimeScene.tsx:40:12` ("")_

i want this image to take much more space. Full width

## 2026-10-14 11:05 UTC

_Selected element: `<div>` at `client/src/components/CrimeScene.tsx:92:10` ("🔍Search the worksho...")_

this should be in top of the image but must be much smaller. maybe more like a header toolbar

## 2026-10-14 11:10 UTC

this still looks more like a business app than like a game. how can we make it look more like a game? Only contraint is to maintain the color scheme and the header

## 2026-10-14 11:52 UTC

_Selected element: `<div>` at `client/src/components/CrimeScene.tsx:123:18` ("The Empty RackThe co...")_

the clues should be popovers next to the mouse click. The bottom box should be gone

## 2026-10-14 12:05 UTC

i'd like to combine the crime scene and the suspects pages. maybe show small images of the suspects at the top and clicking them would fold out a chat window

## 2026-10-14 12:17 UTC

integrate the suspects into the card of the crime scene. the chat should be a popover the crome scene and right alinged

## 2026-10-14 12:28 UTC

_Selected element: `<button>` at `client/src/components/CrimeScene.tsx:70:16` ("")_

shadow is cut off at the top and bottom

## 2026-10-14 12:48 UTC

_Selected element: `<button>` at `client/src/components/CrimeScene.tsx:70:16` ("")_

glow is still cut off
