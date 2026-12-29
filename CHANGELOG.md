# IronLog changelog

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
