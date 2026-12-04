# Plan: REQ-007 to REQ-012 Switches for more site features

Requirements: REQ-007, REQ-008, REQ-009, REQ-010, REQ-011, REQ-012 · Test cases: TC-006 to TC-009 · Issue: #18
Intent: compass/intent/2026-12-03-more-feature-flags.md · Design: compass/design/2026-12-03-more-feature-flags.md
Builds on: compass/plans/REQ-001-006-feature-flags.md (flag store, `meta/info.flags`, Features tab)

## Files
- `src/flags.mjs`: add `workplace`, `flashcards`, `quiz`, `feedback` and `chips` to `FLAG_LIST`, with labels and
  descriptions. They go after the existing three, so the Features tab shows them in the design's order.
- `src/ui-cloud.js`: in `applyFlags()`, a gated-view helper handles every off page, including My lists, which today
  has its own code:
  - hide the menu links, the Home band and the Home buttons;
  - swap the Flashcards call-to-action buttons to Browse;
  - remove the Workplace English source option;
  - hide the header chips.
  - The level picker's "Start learning" button goes to `#browse` when Flashcards is off.
- `src/app.js`:
  - `show()` calls the gated-view helper for `workplace`, `flashcards` and `quiz`, and starts nothing on a gated page.
  - The feedback row in the word card is drawn only when `feedback` is on.
  - `updateChips()` leaves the counters hidden while `chips` is off.
  - The review bar, the Quiz result button and the Workplace "Learn with flashcards" button are gated by
    `flashcards`.
- `src/styles.css`: `.view.feat-off` hides a page's content and shows only its not-available card.
- `tests/flags.test.mjs`: TC-006.
- Generated: `index.html`, `app.js`, `styles.css` (`npm run build`). `cloud.js` doesn't change, because
  `src/cloud.js` doesn't.
- `compass/spec.json`: TC-006 status after the tests pass.

## Steps
1. Extend `FLAG_LIST` and write TC-006 in `tests/flags.test.mjs`. Run `npm test`.
2. Add the gated-view helper, `gateView(view, flag)`:
   - It toggles `.feat-off` on `#v-<view>` and adds the not-available card to that view once.
   - `show()` calls it for every gated view before rendering, and returns early when the view is off, so no deck or
     quiz is built.
   - Move My lists onto it, replacing the `renderLists` page-head special case.
3. Extend `applyFlags()`:
   - menu links: `[data-nav]` for `workplace`, `flashcards` and `quiz`;
   - Home: `.wp-band`, `a[href="#quiz"]` in `.ctas`, and the `.cta-band` button (its text and `href` become Browse
     words when Flashcards is off);
   - the source menus: `#fcSource` and `#qzSource` lose the `corp` option when `workplace` is off. If `corp` was
     selected, they fall back to `vocab` and the deck or quiz is reset;
   - the header: `#streakChip` and `#knownChip`.

   It runs at start-up (cached flags), when the flags arrive, and after the admin check, as today.
4. Gate the rendered parts in `src/app.js`: the feedback row, the review bar, the Quiz result's flashcards button,
   the Workplace "Learn with flashcards" button (`#cLearn`), and the level picker's `#lvGo`.
5. Run `npm run build`, `npm test`, `node compass/check-spec.mjs` and `node compass/check-guardrails.mjs`. Check it
   in Chromium with Playwright and a stubbed `window.Cloud`, for a learner and an admin, with each new switch off,
   and on a 390px phone.

## Risks
- **A learner is stranded on a page that is off.** The page shows the not-available card with Back to Home, and
  Home, Browse and My profile can't be switched off.
- **The main "next step" breaks with Flashcards off.** The Home band and the level picker go to Browse instead of a
  dead page (REQ-009, TC-008).
- **A stale Workplace English source in Flashcards or Quiz shows phrases while it is off.** The source falls back to
  IT vocabulary and the deck or quiz restarts (REQ-008 AC3).
- **Progress or feedback is lost.** Nothing that is saved is changed. Only what is shown changes (REQ-009 AC4,
  REQ-011 AC2, REQ-012 AC2).
- **A switch fails to load.** Every new flag uses `resolveFlags`, so a missing or failed flag is on (TC-006,
  REQ-006).
- **Cost.** No change: the flags are part of `meta/info`, which is already read (ADR-010).
- **File count.** About 9 files, under the 12-file limit.

## Proof
- `npm test`: TC-006, plus the existing TC-001 and TC-002.
- `node compass/check-spec.mjs` and `node compass/check-guardrails.mjs` pass.
- A Playwright run in Chromium (with `window.Cloud` stubbed) covers these cases:
  - a learner with each new switch off: no links, the not-available card, Browse instead of Flashcards, IT
    vocabulary only, no feedback row and no chips;
  - an admin who sees everything;
  - no flags at all, so everything is on;
  - the Features tab with eight rows;
  - a 390px phone.
- TC-007, TC-008 and TC-009 are run manually on the live site after the merge.
