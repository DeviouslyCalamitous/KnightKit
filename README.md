# KnightKit

## Overview

KnightKit is a Chrome/Edge browser extension for Ateneo de Davao University students. It adds quality-of-life tools to the Student Information System (`sis.addu.edu.ph`) and Daigler25 (`daigler25.addu.edu.ph`) so that checking your schedule, grades, and deadlines takes fewer clicks.

## Features

### SIS

- Auto professor lookup, with Block and Mixed tags shown next to each class. The full course catalog comes pre-bundled with the extension (`data/addu_full_catalog.json`), so there is nothing to download or import
- Interactive weekly timetable
- 5 wallpaper layouts for phone, tablet and desktop, generated from your schedule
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
- Automatic submission receipt capture, included in academic archive exports
- Session keep-alive

### Cross-Site & Privacy

- Next Class toolbar popup
- 1-click shortcuts to Daigler and your `@addu.edu.ph` Gmail
- `Alt+B` screenshot privacy blur
- 8 color themes
- CSV/JSON archive export

## Privacy & Local Storage

Everything runs 100% locally: your data is kept in your browser's extension storage, and the course catalog ships inside the extension. There are no external servers, no analytics, and the extension never has access to your AdDUNET password. Your data stays in your browser unless you export it yourself.

## How to Install (Takes ~1 Minute)

KnightKit is still waiting for Chrome Web Store approval, so you need to add it to your browser manually for now. Works on **Google Chrome**, **Microsoft Edge**, and **Brave** (Windows or Mac).

### Step 1: Download & Unzip the Folder
1. On this page, click the green **`<> Code`** button near the top right, then click **Download ZIP**.
2. Open your **Downloads** folder and **extract (unzip)** the downloaded file:
   * **Windows:** Right-click **`KnightKit-main.zip`** → click **Extract All...** → click **Extract**.
   * **Mac:** Double-click **`KnightKit-main.zip`** to unpack it into a regular folder.
   > **Important:** Chrome cannot load a `.zip` file directly—make sure you unzip it first.

### Step 2: Turn On Developer Mode in Your Browser
1. Open a new browser tab, copy and paste **`chrome://extensions`** into the top address bar, and press **Enter** *(if you use Edge, paste **`edge://extensions`** instead)*.
2. Turn on the **Developer mode** toggle switch (top-right corner in Chrome, or left sidebar in Edge).

### Step 3: Load KnightKit
1. Click the **Load unpacked** button that appears near the top left.
2. Browse to your **Downloads** folder, click into the unzipped **`KnightKit-main`** folder, and click **Select Folder**.
   * *Note:* Windows sometimes creates a folder inside a folder (`KnightKit-main` → `KnightKit-main`). If you see another `KnightKit-main` folder inside, double-click into that inner folder first, then click **Select Folder**.
3. Open [SIS](https://sis.addu.edu.ph) or [Daigler25](https://daigler25.addu.edu.ph) (or **refresh** the page if you already have them open) and KnightKit will appear automatically. You can also click the **puzzle piece icon** in your browser's top-right toolbar to pin the KnightKit icon.

### Common Issues
* **"Manifest file is missing or unreadable":** You either selected the `.zip` file instead of the unzipped folder, or you selected the outer folder instead of the inner `KnightKit-main` folder.
* **The KnightKit panel doesn't show up:** Refresh your SIS or Daigler25 tab (`Ctrl + R` on Windows, `Cmd + R` on Mac) after loading the extension.

---

## Disclaimer

KnightKit is an independent student project. It is not officially affiliated with or endorsed by Ateneo de Davao University.
