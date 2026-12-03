# Design: Switches for more site features

Status: Approved (by the Product Owner, 2026-12-03)
Requirements: REQ-007, REQ-008, REQ-009, REQ-010, REQ-011, REQ-012
Design tool: none yet. The project has no `designTool` link, so the screens are described here. They reuse the
components of compass/design/2026-11-27-feature-flags.md (the switch row and the not-available card).

## Approach
- **New flags** in `src/flags.mjs → FLAG_LIST`, stored in `meta/info.flags` like the existing three (ADR-010):
  - `workplace`
  - `flashcards`
  - `quiz`
  - `feedback`
  - `chips`
- **Unchanged rules:** a missing or unreadable flag is on (REQ-006). Admins always see everything (`isOn`). There are
  no new reads, and `firestore.rules` does not change.
- **Pages:** menu links get the same treatment as My lists. `applyFlags()` hides each `[data-nav]` link whose page is
  off. The route still opens the page, but its area shows the not-available card instead of the content.
- **Links to an off page:** hidden, or pointed at Browse words where the button is the page's main call to action
  (SCR-2).
- **Saved progress** is never touched. Known words, streaks, review dates and earlier feedback are kept, and only
  what is shown changes.

## Screens
### SCR-1 · Admin → Features: REQ-007
- Purpose: an admin switches one of the new features on or off.
- Elements: the same tab, intro and switch rows as before (fresh read, single-key save, the loading, error, saving
  and success states). There are eight rows, in this order. The new five come after the existing three:
  1. **AI and My lists** (existing)
  2. **Learner prompts** (existing)
  3. **Report a mistake** (existing)
  4. **Workplace English**: "The Workplace English page and its band on Home, and Workplace English cards in
     Flashcards and Quiz."
  5. **Flashcards**: "The Flashcards page. Buttons that lead to it are hidden or open Browse words instead."
  6. **Quiz**: "The Quiz page and the Home quiz button."
  7. **Explanation feedback**: "The 'Was this explanation clear? 👍 👎' row on word cards."
  8. **Streak & known chips**: "The streak and known-words counters in the header."
- States: the same as SCR-1 of the first design.

### SCR-2 · Feature off, as a learner: REQ-008 to REQ-012
- **Workplace English off:**
  - Hidden: the `Workplace English` menu link (desktop and phone menu), and the dark "New module · Workplace English"
    band on Home.
  - `#workplace` shows only the not-available card, and the page heading is hidden.
  - In Flashcards and Quiz, the "Workplace English" option is removed from the source menu. If it was selected, the
    menu falls back to "IT vocabulary" and the deck or quiz starts again.
- **Flashcards off:**
  - Hidden: the `Flashcards` menu link, the "N words to review today" bar on Home, the Workplace English "Learn with
    flashcards" button, and the Quiz result's "Practise with flashcards" button.
  - The Home band button "Open flashcards" becomes **"Browse words"** (to `#browse`).
  - The level picker's "Start learning … words" button opens `#browse`.
  - `#flashcards` shows only the not-available card.
- **Quiz off:**
  - Hidden: the `Quiz` menu link and the Home "Take a quick quiz" button. "Start learning" stays on its own.
  - Also hidden (build note, 2026-12-03): the Workplace English "Practise in a quiz" button and the Flashcards
    result's "Test yourself in a quiz" button, because they lead to the page that is off.
  - `#quiz` shows only the not-available card.
- **Explanation feedback off:** the "Was this explanation clear? 👍 👎" row is not drawn on word cards.
- **Streak & known chips off:** the two counters in the header are hidden. The language button and the account
  button stay. My profile still shows the streak and known words.
- States: the same as today when every flag is on, or when the flags could not be read.

## Notes
- **Phone layout:** the phone menu uses the same `[data-nav]` links, so it follows the desktop menu. With both Quiz
  and Flashcards off, the Home buttons row keeps one button, "Start learning".
- **Accessibility:** no new controls. The switch rows are the same as before.
- **Combinations:** with Workplace English on but Flashcards off, the Workplace page simply has no flashcards button.
  With Workplace English off but Flashcards on, Flashcards offers IT vocabulary only.
