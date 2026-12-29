<p align="center">
  <img src="assets/readme/banner.svg" alt="Mizu. Change is a daily practice." width="100%" />
</p>

<p align="center">
  <b>A calm, private organizer for habits, tasks and planning.</b><br />
  One small native app. Your records stay on your device.
</p>

<p align="center">
  <img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-1d2c5e?style=flat-square" />
  <img alt="Rust" src="https://img.shields.io/badge/Rust-edition_2024-1d2c5e?style=flat-square" />
  <img alt="Plain JavaScript" src="https://img.shields.io/badge/JavaScript-no_framework-1d2c5e?style=flat-square" />
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-local-1d2c5e?style=flat-square" />
  <img alt="Nine languages" src="https://img.shields.io/badge/languages-9-1d2c5e?style=flat-square" />
</p>

<p align="center">
  <a href="#what-it-does">What it does</a> ·
  <a href="#make-it-yours">Make it yours</a> ·
  <a href="#your-data">Your data</a> ·
  <a href="#install">Install</a> ·
  <a href="#development">Development</a>
</p>

![The Today screen, with habits, the week and the tasks of the day under a moonlit sea](assets/readme/today.webp)

_Mizu_ (水) is Japanese for water. It adapts, it keeps moving and it never scolds. A day off asks for
nothing, a skipped task never piles up, and changing a goal never rewrites the days behind you.

## What it does

### Habits that fill up

Log pages, hours, times or a simple yes, and write a note about each day. Each habit has its own goal
and weekdays, and you can change, archive or resume it without losing its history.

![Five habits fill with water until each one reaches its goal](assets/readme/habits.svg)

### A page for every day

Write in Markdown, paste pictures and links, and type `@` to point at a task. Pictures linked to a
task stay beside the line that mentions it. The habits and tasks of the day can also be read and
edited as Markdown.

|                                    Notes, tasks and habits                                    |                                 The day as Markdown                                  |
| :-------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------: |
| <img src="assets/readme/day.webp" alt="The page of a day with formatted notes" width="400" /> | <img src="assets/readme/markdown.webp" alt="The same day as Markdown" width="400" /> |

### Planning and looking back

Tasks can have a time, repeat on weekdays or on a day of the month, and move between days by
dragging. Progress shows 7, 14 or 30 days, habit by habit.

|                                      Month                                       |                                         Progress                                         |
| :------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------: |
| <img src="assets/readme/month.webp" alt="The month of the agenda" width="400" /> | <img src="assets/readme/progress.webp" alt="Habits done in the last days" width="400" /> |

## Make it yours

Three layouts show the same records in different ways: **Panorama**, above, **Rhythm** and
**Journal**.

|                                              Rhythm                                               |                                         Journal                                         |
| :-----------------------------------------------------------------------------------------------: | :-------------------------------------------------------------------------------------: |
| <img src="assets/readme/rhythm.webp" alt="Rhythm shows habits as vessels of water" width="400" /> | <img src="assets/readme/journal.webp" alt="Journal shows a ruled agenda" width="400" /> |

- **42 themes**, light and dark, with palettes known from code editors, or colors taken from your
  own picture.
- **Your picture** can dissolve into the header, be repainted in a single ink or only lend its
  colors. Drag it into place, or use two fingers to zoom, and each layout keeps its own framing.
  Six optional effects go from dither and ASCII to a drawing made with the names of your habits.
  It is processed on your device.
- **Seven typefaces** and **60 symbols** in four styles.
- **Nine languages**: Portuguese, English, Spanish, French, German, Italian, Russian, Japanese and
  Simplified Chinese.
- Motion, transparency and contrast follow the preferences of your system.

![The same screen in six themes](assets/readme/themes.webp)

The layout also adapts to small windows and touch screens.

<p align="center">
  <img src="assets/readme/phone.webp" alt="Today, Rhythm and the page of a day on a narrow screen" width="760" />
</p>

## Your data

![The interface sends commands to Rust, which stores the records in SQLite. An optional Markdown folder shares the days with other tools and receives their requests](assets/readme/data.svg)

- **Local first.** Records live in one SQLite file. There is no account, no telemetry and no
  server.
- **Copies.** Mizu writes one copy a day to `Mizu` in your documents folder, when something
  changed, and keeps the last 14.
  Before restoring one, it shows what would change.
- **Two devices, if you want.** Mizu can join the records and the look of your phone and computer
  through a folder that [Syncthing](https://syncthing.net) keeps equal on both. It is off at
  first, and Mizu does not have to be open on both at once. Changes made apart are joined: logs of
  the same habit add up, and a day written on both keeps the two texts.
- **Works with other tools.** The optional Markdown folder has one read-only note per day for
  Obsidian, scripts or agents. They can ask for changes in the inbox file, `Entrada.md`:

```markdown
- [ ] 2026-06-20 14:00 Call the dentist
- [ ] +20 Read
- [ ] ok ^a1b2c3d4
```

The first line creates a task, the second adds 20 to a habit and the third completes an item by
its code. Mizu applies the requests while it is open, and they can be undone.

## Install

There are no published downloads yet, so build the app from source.

| Platform      | State                                  |
| ------------- | -------------------------------------- |
| Linux         | In use, on Debian                      |
| Android       | In use, on one phone. Needs Android 11 |
| Windows       | Next, not tested yet                   |
| macOS and iOS | Planned, not tested                    |

### Linux

You need [Node.js](https://nodejs.org) 20 or later, a recent stable
[Rust](https://rustup.rs) and, on Debian or Ubuntu, these libraries:

```bash
sudo apt install build-essential libwebkit2gtk-4.1-dev librsvg2-dev
```

Then build and install it:

```bash
cd app
npm ci
npx tauri build --bundles deb
sudo apt install ./src-tauri/target/release/bundle/deb/Mizu_0.1.0_amd64.deb
```

Mizu then appears among your applications.

### Android

Besides Node.js and Rust, you need JDK 21 and the Android SDK with platform 37, build-tools 36.0.0
and NDK 28.2.13676358. The `Makefile` looks for them in their usual places, and `JAVA_HOME`,
`ANDROID_HOME` and `NDK_HOME` change that.

Android only installs signed apps, so create a key once. Keep the file and its password: without
them you cannot update the app you installed.

```bash
rustup target add aarch64-linux-android
keytool -genkeypair -keystore ~/Android/mizu.jks -alias mizu -keyalg RSA -keysize 4096 -validity 10000
```

Run `npm ci` in `app/` once, then build it and install it on a phone with USB debugging on:

```bash
make android
adb install -r app/src-tauri/target/mizu.apk
```

## Development

Run `npm ci` in `app/` once. The other commands run from the root of the repository.

| Command        | What it does                                                          |
| -------------- | --------------------------------------------------------------------- |
| `make dev`     | Opens the app and reloads it when a file changes                      |
| `make check`   | Checks formatting and lint, runs the Rust and interface tests, builds |
| `make bundle`  | Creates the packages for Linux                                        |
| `make android` | Creates the signed app for Android                                    |

The interface tests need Google Chrome or another Chromium browser, set with `CHROME_PATH`.

```text
app/
├── ui/                 the interface, with no framework or bundler
│   ├── scripts/        screens, records, atmosphere, effects and languages
│   ├── styles/         one stylesheet for each part, with shared tokens
│   └── assets/         logo, fonts and symbols, all local
├── src-tauri/
│   ├── src/            Rust: the database, its migrations, the Markdown folder and sync
│   └── gen/android/    the Android project
└── tests/              the interface, tested in a real browser
```

## License

Mizu is available under the [MIT License](LICENSE). The fonts and symbols keep their own licenses.

## Credits

The symbols come from [Phosphor Icons](https://phosphoricons.com), under the MIT license. The
bundled fonts use the SIL Open Font License, and each folder in `app/ui/assets/fonts` carries its
own copy.
