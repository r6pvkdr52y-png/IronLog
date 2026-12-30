# IronLog changelog

## 1.2.5 (30 December 2026): update announcements and themed pop-ups

### New features
- Announcements: add a message to `notice.json` in the repository and the app shows it as a pop-up, with an Export backup button. Each announcement shows once per device, never over an open workout, and can have an end date.

### Improvements
- Pop-ups and bottom sheets are tinted with the current theme colour.

### Technical changes
- New file `notice.json`, copied into the build by `vite.config.js`.

### Modified files
- Created: `notice.json`
- Updated: `App.jsx`, `motion.jsx`, `vite.config.js`, `package.json`, `CHANGELOG.md`

### Outstanding issues
- Announcements only reach people who open the app online with 1.2.5 or later.
- A typing mistake in `notice.json` means no pop-up appears.
- Not yet checked on a real iPhone.

## 1.2.4 (30 December 2026): adjust the running timer

### Improvements
- The timer menu shows the running countdown with -30s, -10s, +10s and +30s.
- Presets are labelled as replacing the current timer.

### Modified files
- `App.jsx`, `package.json`, `CHANGELOG.md`

## 1.2.3 (29 December 2026): buttons on launch

### Bug fixes
- Stop buttons showing as pale boxes while the app opens (to be confirmed on a phone).

### Modified files
- `motion.jsx`, `package.json`, `CHANGELOG.md`

## 1.2.2 (29 December 2026): shorter template cards

### Improvements
- Exercise lists on template cards are limited to two lines. Expand a card to see them all.

### Modified files
- `App.jsx`, `package.json`, `CHANGELOG.md`

## 1.2.1 (29 December 2026): notes for next time

### Improvements
- A note added during a workout now appears the next time you do that exercise, then clears once you've done it. Choose "Always" to keep it.
- A next-time note stays if you skip the exercise.
- Notes also show in focus mode.

### Bug fixes
- Fill the empty strip at the bottom of the screen in the iPhone Home Screen app (to be confirmed on a phone).

### Modified files
- `App.jsx`, `motion.jsx`, `package.json`, `CHANGELOG.md`

### Outstanding issues
- Not yet tested on a real iPhone.
- Next-time notes written and finished while on 1.2.0 are saved in that workout but won't reappear.

## 1.2.0 (29 December 2026): accuracy fixes and mobile polish

### New features
- Long-press a template to start, edit, duplicate or delete it; long-press an exercise in the Library to open or delete it.
- Template cards expand to show what you last lifted.
- Swipe a set left to remove it (the Remove set button is still there).

### Improvements
- The small rest timer sits under the top bar, so it no longer covers exercise buttons.
- Confirmation and warning pop-ups now match the app.
- Changing kg/lb no longer relabels logged weights: exercises with history keep their unit.

### Bug fixes
- Streak counts consecutive calendar weeks (Monday start) and handles clock changes.
- Correct unit labels in the Library, graphs and focus mode.
- Notes belong to the workout and are saved with it; old stuck notes clear after the next finished workout.
- Identical record sets count as one PR, and the PR set is now highlighted in the summary.
- Focus mode no longer skips a set with no weight or reps.
- "Update template?" only appears when the exercises or their order change.

### Technical changes
- Dialog, long-press, swipe and expand components added to `motion.jsx`. No new dependencies.
- Finished workouts can now include a `note` per exercise. Existing data is unchanged.

### Modified files
- `App.jsx`, `motion.jsx`, `package.json`, `CHANGELOG.md` (updated)

### Outstanding issues
- Not yet tested on a real iPhone, including long-press and swipe.
- Weights are not converted between kg and lb. If the unit was switched in an earlier version, check each exercise's unit.
- Saved notes can't be viewed until workout history is added.
- The rest timer is still hidden while a workout is minimised.

## 1.1.0 (29 December 2026): mobile experience, stage 1

### Improvements
- Floating navigation bar with a sliding highlight.
- Screens, sheets and the workout view animate with spring motion.
- Bottom sheets can be flicked closed and animate out.
- Buttons and cards respond to touch.
- Animated numbers on Records and the finish summary.
- Keyboard handling: fields no longer trigger iOS zoom, the navigation hides while typing and sheets make room for the keyboard.
- Safe-area and screen-height handling.
- Animations are turned off when Reduce Motion is on.

### Technical changes
- New reusable motion components in `motion.jsx`. No new dependencies. No data changes.

### Modified files
- `motion.jsx` (new)
- `App.jsx`, `package.json`, `CHANGELOG.md` (updated)

### Outstanding issues
- Not yet tested on a real iPhone, including gestures, keyboard behaviour and frame rate.
- No haptics on current iPhones: iOS doesn't offer web apps vibration.
- Still to do: contextual menus, custom confirm dialogs, expandable cards, swipe actions.

## 1.0.1 (29 December 2026): data safety

### Bug fixes
- A workout in progress now survives the app reloading or being closed.
- Starting a workout while another is in progress no longer replaces it.
- Importing a file that isn't a readable IronLog backup now changes nothing.
- Importing a backup now asks before replacing your data.
- Saved data that can't be read is no longer overwritten. A recovery screen lets you save a copy, import a backup or start fresh.
- The theme change message no longer tells you to reinstall without warning that this can erase data.

### Improvements
- New installs start empty, with no demo exercises or history. Existing data is not touched.
- Settings shows the version number.

### Technical changes
- New storage key `ironlog-active-v1` for the workout in progress. The main data format is unchanged.
- Version set to 1.0.1.

### Modified files
- `App.jsx` (updated)
- `package.json` (updated)
- `CHANGELOG.md` (new)

### Outstanding issues
- Not yet tested on a real iPhone.
- The rest timer is not restored after a reload.
- If the phone refuses to save (for example, storage is full), the app gives no warning.
- Offline support can be incomplete just after installing or updating.
- Accuracy fixes (streak, lb units, notes, duplicate PRs, focus mode skip, template prompt) are planned for 1.0.2.
