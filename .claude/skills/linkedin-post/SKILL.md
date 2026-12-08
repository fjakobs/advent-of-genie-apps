---
name: linkedin-post
description: Write the LinkedIn post announcing one Advent of Genie Apps day. Use when asked for a LinkedIn post, social post, or announcement for a day.
---

# LinkedIn post for a day

One post per day, announcing that day's app. Every post has the same shape, so the series reads as one.

## Gather the facts first

Base every claim on the repo, not on memory. Read the app's folder: `day-NN/` on `main` if it's published, else `apps/<slug>/` on the branch `app/<slug>`:

- `README.md` for what the app does and the resources the bundle creates.
- `prompts.md` for how it was built: the first prompt, and how many follow-ups there were and what they asked for.
- `databricks.yml`, `app.yaml`, and `server/` to confirm which Databricks services the app really uses (e.g. the analytics plugin means Databricks SQL; `genie()` means AI/BI Genie; a model name means Foundation Model APIs or Unity Gateway).

## Format

Plain text, no emojis, no hashtags unless the user asks. Write in the first person singular: the user posts it as themselves, so use "I" ("I asked Genie for…"), never "we".

1. **Title:** `Advent of Genie Apps Day N: <App name>`, using the name from the day's README (e.g. "Advent of Genie Apps Day 2: Santa's Delivery Command"). No zero-padding in the day number.
2. **The app, in holiday terms:** one paragraph. Open with the festive problem it solves, then what the user can do, told as a holiday story ("Santa", "elves", "the office Secret Santa"), not as a feature list. Mention a privacy or safety property if the app has one.
3. **How it was built (optional):** one or two sentences, only if `prompts.md` has something worth telling: e.g. one prompt plus a few small follow-ups, a visual reference image, or a second session for design polish. Start with "How it was built:".
4. **Databricks resources used:** a short bullet list under "Databricks resources used:". Name each Databricks service and say in a few words what it does in this app (e.g. "Lakebase Postgres, storing exchanges and wishlists, and scaling to zero when nobody's using it"). Always include Databricks Apps (with AppKit if the app uses it). Leave out Declarative Automation Bundles and Genie app builder itself.
5. **Close with:** "The code, the prompts I gave Genie, and the full builder chat are on GitHub. Link is in the comments."

Keep the whole post short: about 150–200 words.

## Check before handing it over

- Every feature and service in the post appears in the day's code or README.
- If the app isn't published yet (it's still in `apps/<slug>/`), it has no day number: ask which day it will be for the title, and tell the user the GitHub link won't work until they run `/publish-app <slug> <N>`.
- Use the project name exactly: "Advent of Genie Apps".

## Example

```
Advent of Genie Apps Day 3: Secret Santa Organizer

Every office has one: the colleague who runs the Secret Santa from a spreadsheet, tears names out of a notebook, and still ends up with someone drawing their own name. Day 3 retires the hat. [...] Nobody else sees the pairs, not even the organizer.

How it was built: Genie app builder created the app from a single prompt describing the exchange, the draw rules and the privacy requirements. After that it only needed a few small follow-ups: [...]

Databricks resources used:
- Databricks Apps, with AppKit (TypeScript, Express and React)
- Lakebase Postgres, storing exchanges, wishlists, the draw and the anonymous messages, and scaling to zero when nobody's using it

The code, the prompts I gave Genie, and the full builder chat are on GitHub. Link is in the comments.
```
