# KnightKit

## Overview

KnightKit is a Chrome/Edge browser extension for Ateneo de Davao University students. It adds quality-of-life tools to the Student Information System (`sis.addu.edu.ph`) and Daigler25 (`daigler25.addu.edu.ph`) so that checking your schedule, grades, and deadlines takes fewer clicks.

## Features

### SIS

- Auto professor lookup, with Block and Mixed tags shown next to each class
- Interactive weekly timetable with Building Sprint and Lunch Gap warnings
- 5 phone lockscreen wallpaper presets generated from your schedule
- `.ics` calendar export
- Vacant classroom finder
- Zero-server friend schedule matcher
- QPI and Latin Honors simulator with semester isolation

### Daigler25

- Unified Due Soon deadline board
- Dark mode and focus reader
- Course auto-renamer and hider
- Inline PDF viewer
- Alphabetical beadle roster
- Submission receipt vault
- Session keep-alive

### Cross-Site & Privacy

- Next Class toolbar popup
- 1-click shortcuts to Daigler and your `@addu.edu.ph` Gmail
- `Alt+B` screenshot privacy blur
- 8 color themes
- CSV/JSON archive export

## Privacy & Local Storage

Everything runs 100% locally in `chrome.storage.local`. There are no external servers, no analytics, and the extension never has access to your AdDUNET password. Your data stays in your browser unless you export it yourself.

## Manual Installation (Load Unpacked)

KnightKit is still waiting on Chrome Web Store review, so for now you load it manually.

1. Download the repo as a ZIP and extract it, or clone it:
   ```
   git clone https://github.com/<your-username>/KnightKit.git
   ```
2. Open `chrome://extensions` in Chrome (or `edge://extensions` in Edge).
3. Turn on **Developer mode** (top right in Chrome, left sidebar in Edge).
4. Click **Load unpacked**.
5. Select the `KnightKit` folder (the one that contains `manifest.json`).
6. Open SIS or Daigler25 and the extension should be active.

## Disclaimer

KnightKit is an independent student project. It is not officially affiliated with or endorsed by Ateneo de Davao University.
