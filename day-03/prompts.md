# Day 3 — Prompts

Everything typed into Genie app builder while building `aogc-day-3`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-10-13 08:48 UTC

_Attached: [`advent-of-genie-design-system.txt`](../shared/advent-of-genie-design-system.txt)_

Build Day 3 — Secret Santa Organizer, a festive app for organizing Secret Santa gift exchanges with friends, family, or colleagues.

Users should be able to:

Create a Secret Santa exchange with a name, gift budget, exchange date, and optional instructions.

Invite participants through a shareable link.

Join an exchange and provide their name and optional gift preferences.

Create and update personal wishlists with gift ideas and interests.

Define matching exclusions, such as partners or previous year's recipients.

Have the organizer initiate a randomized draw that respects all exclusions and guarantees everyone gives and receives exactly one gift.

Privately reveal each participant's assigned recipient and their wishlist.

Allow participants to anonymously ask their recipient questions.

Track participation, wishlist completion, and gift readiness without revealing assignments.

Prevent anyone, including the organizer, from viewing other participants' assignments.

Remember all exchanges, participants, wishlists, assignments, messages, and gift statuses so users can return to them across sessions.

Ensure assignments remain confidential, participants can securely return to their exchanges, and organizers receive clear feedback if matching constraints make a valid draw impossible.

Make the experience playful, intuitive, and accessible to non-technical users. Follow the shared Advent of Genie Apps design system, using its fun-app variant.

## 2026-10-13 09:35 UTC

_Selected element: `<div>` at `client/src/pages/ExchangePage.tsx:449:18` ("<redacted-email>")_

don't display emails here. Only names

## 2026-10-13 09:37 UTC

_Selected element: `<select>` at `client/src/pages/ExchangePage.tsx:729:14` ("Select…Fabian Jakobs...")_

the dropdown arrow is too close to the edge and doesn't look balanced

## 2026-10-13 09:40 UTC

add a secret button to populate the app with sample data so i can more easily record a video to demo

## 2026-10-13 09:47 UTC

I don't see the button
