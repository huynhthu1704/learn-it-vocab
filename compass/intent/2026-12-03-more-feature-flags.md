# Intent: Switches for more site features

Status: Approved (by the Product Owner, 2026-12-03)
Requested: 2026-12-03 by the Product Owner, in a Claude Code session · Issue: #18
Builds on: compass/intent/2026-11-27-feature-flags.md (Admin → Features, REQ-001 to REQ-006, ADR-008 to ADR-010)

## What we want
Admins can also switch these features on and off from **Admin → Features**, in the same way as the three existing
switches:

- **Workplace English:** the page, its menu link, the Workplace English band on Home, and the "Workplace English"
  source in Flashcards and Quiz.
- **Flashcards:** the page and its menu link.
- **Quiz:** the page and its menu link.
- **Explanation feedback:** the "Was this explanation clear? 👍 👎" row on word cards.
- **Streak & known chips:** the streak and known-words counters in the header.

## Done when
- Admin → Features lists these five new switches below the existing three, each with an on/off switch and a short
  description.
- When a page is off, learners see no menu link to it. Buttons and links elsewhere that lead to it are hidden, or point
  to Browse words instead. Opening its address directly shows "This feature is not available right now."
  - Flashcards is the main "next step" on the site, so with Flashcards off:
    - the Home buttons, the "words to review today" bar and the Workplace "Learn with flashcards" button are hidden;
    - the level picker's "Start learning" button opens Browse words instead;
    - the Quiz result offers no flashcards link.
- When Workplace English is off, Flashcards and Quiz offer only IT vocabulary.
- When Explanation feedback or the chips are off, learners don't see them.
- As today:
  - admins always see everything;
  - if the switches cannot be loaded, every feature is on (REQ-006);
  - learners pay no extra read (ADR-010).

## Why
Admins want the same quick, no-deploy control over the rest of the learning features. They can hide a page that is
broken or being reworked, or keep the site simpler for a group of learners.

## Constraints
- Reuse the existing switches (`src/flags.mjs`, `meta/info.flags`). There are no new Firestore documents or reads,
  and `firestore.rules` does not change.
- Home, Browse words, My profile and Admin always stay on. They are the core of the site and the way back in.
- A learner's saved progress (known words, streak, review dates) is kept when a feature is off. Only what is shown
  changes.

## Out of scope
- Switches for Google sign-in, pronunciation audio and the level test. The Product Owner did not choose these on
  2026-12-03.
- Different switch settings for different roles or learners.
- The three optional suggestions left from the #15 review. They go in a separate follow-up.

## Requirements
- REQ-007 (#18): Admin → Features lists the five new switches
- REQ-008 (#18): Workplace English can be switched off
- REQ-009 (#18): Flashcards can be switched off
- REQ-010 (#18): Quiz can be switched off
- REQ-011 (#18): Explanation feedback can be switched off
- REQ-012 (#18): Streak & known chips can be switched off
