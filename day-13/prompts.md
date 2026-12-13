# Day 13 — Prompts

Everything typed into Genie app builder while building `gaoc-day15`, in order. The full chat, including the builder's replies and tool calls, is in [`conversation.json`](conversation.json).

## 2026-12-08 09:00 UTC

_Attached: [`advent-of-genie-design-system.txt`](<../shared/advent-of-genie-design-system.txt>)_

Build an AI-powered vocabulary trainer that turns textbook photos into personalized learning modules.

**Design and UX**  
- Strictly mobile-first. On desktop, retain a centered, mobile-style layout rather than expanding into a traditional dashboard.  
- Learning is the primary experience. Importing and managing vocabulary are secondary functions.  
- Open directly into the learning experience, with immediate access to the next learning session.  
- Keep the UI exceptionally clean, calm and focused.  
- Avoid redundant headings, explanatory paragraphs, obvious instructions, decorative badges and unnecessary cards.  
- Use generous whitespace, clear typography, intuitive icons and large touch targets.  
- Use minimal bottom navigation: Learn, Modules, Progress and Settings.  
- During learning sessions, focus on one word at a time with minimal distractions.

**Module creation**  
- Create modules by photographing textbook vocabulary pages or uploading images.  
- Select and crop the relevant area of each image.  
- Support multiple images per module.  
- Use AI to extract vocabulary, translations and grammatical information while preserving the exact textbook wording.  
- Allow users to review and correct extracted vocabulary before importing.  
- Retain original images for reference.  
- Support optional exam dates.

**Learning**  
- Use FSRS-based spaced repetition, active recall, adaptive difficulty and interleaved practice.  
- Track mastery individually for each word and translation direction.  
- Automatically prioritize vocabulary based on memory retention, previous mistakes and upcoming exams.  
- Make typed recall the primary learning method.  
- Support bidirectional translation, flashcards and contextual exercises.  
- Allow practice of individual modules, combined modules or all vocabulary due for review.  
- Provide exam preparation and test modes.  
- Make learning sessions fast and frictionless.

**Intelligent answer evaluation**  
Combine fuzzy matching with AI-based semantic evaluation to distinguish between:  
- Correct textbook answers.  
- Valid alternative translations (soft errors).  
- Spelling and accent errors.  
- Grammatical errors.  
- Partially correct answers.  
- Incorrect answers.

Provide immediate, concise feedback and show the expected textbook answer. Visually highlight spelling differences. Adjust repetition intervals according to the type of error. Track semantic knowledge and textbook-specific accuracy separately. Allow learners to override incorrect AI assessments.

**Progress**  
- Show mastery per module, language and individual word.  
- Track retention, spelling accuracy, recurring mistakes and learning history.  
- Show vocabulary due for review and estimated exam readiness.  
- Allow targeted practice of weak vocabulary.  
- Keep progress visual and actionable rather than creating a complex analytics dashboard.

**Languages**  
- Support arbitrary language pairs, including Latin and Ancient Greek.  
- Handle accents, diacritics, articles, grammatical gender and inflections.  
- Provide convenient special-character input and pronunciation where supported.  
- Make the entire UI switchable between English, Dutch and German, independently of the learning languages.

Persist all modules, vocabulary, learning history, mastery levels and preferences across sessions.

The app should feel like a premium, purpose-built learning app, not an administrative tool or an AI chatbot.

## 2026-12-08 09:36 UTC

_Selected element: `<button>` at `client/src/pages/session/Exercises.tsx:456:60` ("I was right")_

what is this supposed to mean?

## 2026-12-08 09:37 UTC

remove the button. Use a cheap model to rate the correctness of each answer

## 2026-12-08 10:14 UTC

why can't you test haiku here?

## 2026-12-08 10:15 UTC

I've added haiku to the app space

## 2026-12-08 10:46 UTC

1

## 2026-12-08 10:56 UTC

_Selected element: `<select>` at `client/src/components/LanguageSelect.tsx:109:10` ("DetectAncient GreekA...")_

default meaning to the language selected in the UI

## 2026-12-10 15:25 UTC

Remember the last learning language used

## 2026-12-13 15:20 UTC

take foto doesn't work

## 2026-12-13 15:25 UTC

_Attached: [`Screenshot 2026-12-13 at 16.24.54.png`](<attachments/Screenshot 2026-12-13 at 16.24.54.png>)_

fix it

## 2026-12-13 15:28 UTC

how are you reading the pages?

## 2026-12-13 15:29 UTC

why not using the Databrickd document parse api?

## 2026-12-13 15:31 UTC

i want to be able to learn in both directionse. e.g. french -> english and english -> french

## 2026-12-13 15:43 UTC

_Attached: [`Screenshot 2026-12-13 at 16.42.36.png`](<attachments/Screenshot 2026-12-13 at 16.42.36.png>)_

this is not partly right. also add a button to find a "eselsbruecke"

## 2026-12-13 16:26 UTC

_Selected element: `<select>` at `client/src/components/LanguageSelect.tsx:109:10` ("HerkennenArabischChi...")_

this should be "detect" as well
