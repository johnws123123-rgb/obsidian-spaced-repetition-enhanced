# Spaced Repetition Enhanced (for Obsidian)

<img src="https://img.shields.io/github/manifest-json/v/johnws123123-rgb/obsidian-spaced-repetition-enhanced" /> <img src="https://img.shields.io/github/downloads/johnws123123-rgb/obsidian-spaced-repetition-enhanced/total" />

An enhanced fork of [obsidian-spaced-repetition](https://github.com/st3v3nmw/obsidian-spaced-repetition) by Stephen Mwangi, tailored for power users, medical students, and active recall workflows.

---

## Why This Fork? (Solving Core Bottlenecks)

While the original plugin provides a solid spaced repetition foundation, heavy daily learners—especially medical students and researchers—often hit critical workflow bottlenecks:

- **Fragmented Note Structure**: The original plugin ignores Markdown tables, forcing users to break clean comparison tables into dozens of scattered `Question::Answer` lines.
- **Passive Flipping Without Accountability**: Simple card flipping lacks active typing verification and fails to automatically track recurring blind spots.
- **Vault Scan Lag & Single-View Lock**: Large vaults suffer from full-disk re-scans on every launch, and reviewing multiple notes side-by-side is impossible.
- **Limited Analytics & FSRS Control**: Missing visual streak tracking, per-deck retention metrics, and granular FSRS weight tuning.

---

<br/>
<img width="1869" height="961" alt="image" src="https://github.com/user-attachments/assets/22ccf1d8-8dc4-4fcd-bb76-5b04f9faa214" />
<img width="1849" height="678" alt="image" src="https://github.com/user-attachments/assets/0994be71-c64f-4080-b318-eb71356ee7a4" />

## Core Enhancements

### 1. Seamless Table-to-Card & Occlusion Engine

- **Table Exclusion (`%%skip%%` / `%%!%%`)**: Place `%%skip%%` or `%%!%%` directly above any Markdown table to exclude layout or reference tables from generating flashcards.
- **Native Markdown Table Flashcards**: Automatically converts standard Markdown tables into individual row-column Q&A cards without altering your note formatting. Both row and column headers remain visible upon flipping for clear context.
- **Contextual Table Clustering**: During random review sessions, the scheduler prioritizes completing all due cards within the current table before jumping to another topic, preserving clinical and conceptual continuity.
- **Image Occlusion Support**: Supports interactive multi-box image masking via coordinate comments directly inside your notes.

### 2. Active Typing Recall & Automated Mistake Loop

- **Typed Answer Verification**: Adds a dedicated typing input box to Q&A and table cards (`Enter` to submit) instead of relying solely on passive self-rating.
- **Fuzzy Auto-Grading Engine**: Evaluates your typed responses using Levenshtein typo tolerance and key-term matching, providing instant percentage accuracy feedback.
- **Automated Mistake Logging**: Missed cards automatically generate a structured warning callout directly beneath the card in your source note and sync with the **MedClinical Studio** companion plugin to maintain an up-to-date exam blind-spot dashboard.

### 3. Ultra-Fast Engine (~7ms Reloads) & Multi-Tab Workflow

- **Zero-Lag Startup & Dirty-Flag Cache**: Defers full-vault scans until deck open and caches file states, cutting 75,000+ card reloads to **~7ms**.

- **Instant Vault Pre-Filtering**: Uses Obsidian's in-memory `metadataCache` to skip reading files lacking flashcard or review tags on startup, cutting load times dramatically in massive vaults.
- **Zero-Scan Single-Note Review**: Bypasses full-vault re-scans when reviewing an individual note, complete with a real-time millisecond load notice (`Loaded in XXms`).
- **True Multi-Tab Reviewing**: Opens multiple independent review tabs simultaneously, dynamically displaying the active note's title (`SR: Note Name`) in each tab header.
- **Clinical Study Commands**: Includes built-in commands to insert structured clinical progressive-reveal templates and flag weak cards (`#needs-rewrite`) with a single keystroke.

### 4. Anki-Grade Analytics & Custom FSRS Tuning

- **Interactive Review Heatmap**: Displays a 26-week activity heatmap on both the Deck Selection screen and the Statistics page, featuring 13-week timeline navigation (`◀` / `▶`), daily card counts, **Daily Average (日均)**, cross-device `data.json` persistence, and Current/Longest Streak tracking.
- **Per-Deck Retention Analytics**: Adds a dedicated bar chart in Statistics breaking down actual memory retention percentages across individual decks and subdecks.
- **Granular FSRS Parameter Control**: Exposes custom **Learning Steps** (e.g., `1m, 10m`) and custom **21-parameter FSRS Weights** directly in the settings panel for personalized scheduling curves.

---

### 5. Hyperfocus-Safe Study Timer & Weighted Time Ledger (v1.16.10)

- **Low-Distraction Per-Card Stopwatch**: Displays a subtle, focus-aware timer in the card toolbar that automatically pauses when switching tabs or windows. Remains dim for the first 3 minutes, shifts to warm amber past 3:00, caps single-card duration at 10 minutes (`10:00+`) to prevent AFK inflation, and credits a **20-second minimum floor** per reviewed card so fast recall is fairly rewarded.
- **60-Minute Non-Blocking Break Milestone**: Tracks continuous active study across short interruptions (< 10 min gap) and presents a non-blocking summary screen at every 60-minute mark with deck-by-deck time breakdowns and a single-key (`Enter` / `Space`) resume.
- **Permanent Weighted History Ledger (`studyTimeHistory`)**: Persists daily actual and weighted study seconds in `data.json` using a **2:00 AM logical day boundary**. Automatically reads each note's YAML `weight` property (defaults to `1`, uncapped) to reflect clinical reasoning difficulty.
- **Time-Blended Review Heatmap**: Factors weighted study minutes alongside card counts when shading heatmap cells (`60+` weighted mins = full Level 4 green) and displays weighted minutes in both header stats and cell tooltips.
- **Cross-Plugin Sync with Time Bank**: Exposes `studyTimeHistory` for seamless integration with [Time Bank & Rank Tracker](https://github.com/johnws123123-rgb/obsidian-time-bank-tracker), automatically converting weighted review minutes into daily TU without manual checklist logging.

## Optional Add-On: Offline Voice Recall & Local Ollama AI (v1.16.5)

> **Note:** This experimental module is designed for personal local setups and requires external Python and Ollama dependencies. Standard typing verification works out of the box without these steps.

- **Offline Speech-to-Text (`🎤 Viva`)**: Practice verbal recall on Q&A and table flashcards using a local Faster-Whisper server (`transcribe.py`). Auto-detects NVIDIA GPUs (`medium` CUDA) or falls back to CPU (`small` `int8`), with automatic temp-file cleanup.
- **Local Ollama AI Examiner**: Evaluates semantic accuracy via your local Ollama instance, tolerating speech-to-text typos and adding extra clinical/conceptual pearls. Includes a manual toggle to fall back to instant keyword matching and syncs with your **BMO Chatbot** model setting.

### Quick Local Setup (One-Time Per Device)

1. **Plugin Files**: Ensure `main.js`, `manifest.json`, `styles.css`, and `transcribe.py` are all inside `.obsidian/plugins/obsidian-spaced-repetition/`.
2. **Python & Whisper**: Install Python 3.10–3.13 (check `Add python.exe to PATH`), then run:
    ```bash
    pip install -U faster-whisper imageio-ffmpeg numpy
    ```
3. Ollama AI (Optional): Install Ollama and pull any chat model with good instruction-following (3B+ parameters recommended, e.g., qwen2.5:7b for GPU desktops or qwen2.5:3b / gemma3:4b for 8GB laptops). The plugin automatically uses whichever model is active in BMO Chatbot (or defaults to qwen2.5:7b).

---

<br/>

## 📥 How to Install (via BRAT)

1. Install the **BRAT** community plugin in Obsidian and enable it.
2. Open BRAT settings and click **Add Beta plugin**.
3. Paste this repository URL: `https://github.com/johnws123123-rgb/obsidian-spaced-repetition-enhanced`
4. Click **Add Plugin**, then enable **Spaced Repetition Enhanced** in your Community Plugins list.

<br/>

## ☕ Support Development

If this enhanced version saves you time or helps your studies, consider buying me a coffee!

<a href='https://ko-fi.com/johnwilliams66731' target='_blank'>
  <img height='36' style='border:0px;height:36px;' src='https://cdn.ko-fi.com/cdn/kofi3.png?v=2' border='0' alt='Buy Me a Coffee at ko-fi.com' />
</a>

---

## 📖 Original Documentation & Base Features

![SR_Banner](./docs/media/en/SR_Banner.jpg)

<img src="https://img.shields.io/github/downloads/st3v3nmw/obsidian-spaced-repetition/total" /> <img src="https://img.shields.io/github/downloads/st3v3nmw/obsidian-spaced-repetition/latest/total" /> <img src="https://img.shields.io/github/manifest-json/v/st3v3nmw/obsidian-spaced-repetition" /> <img alt="Codecov" src="https://img.shields.io/codecov/c/gh/st3v3nmw/obsidian-spaced-repetition">

Fight the forgetting curve by reviewing flashcards & notes using the FSRS or the SM-2 [spaced repetition](https://en.wikipedia.org/wiki/Spaced_repetition) algorithms.

- For more information on how to use the plugin, check either the TL;DR on this page or the [documentation](https://stephenmwangi.com/obsidian-spaced-repetition/).
- Raise an [issue](https://github.com/st3v3nmw/obsidian-spaced-repetition/issues/) if you have a feature request or a bug report.
- Visit the [discussions](https://github.com/st3v3nmw/obsidian-spaced-repetition/discussions/) section for Q&A help, feedback, and general discussion.
- The plugin has been translated into _Arabic, Chinese, Czech, Dutch, French, German, Italian, Korean, Japanese, Polish, Portuguese, Spanish, Russian, Turkish, and Ukrainian_ by the Obsidian community 😄.
    - To help translate this plugin to your language, check the [translation guide here](https://stephenmwangi.com/obsidian-spaced-repetition/contributing/#translating_1).

<br/>

## Features⚡

#### Reviewing Flashcards🗃️

- [Getting started](https://stephenmwangi.com/obsidian-spaced-repetition/flashcards/flashcards-overview/) (Using Obsidian's hierarchical tags or folder structure)
- Creating Flashcards
    - [Single-line style](https://stephenmwangi.com/obsidian-spaced-repetition/flashcards/q-and-a-cards/#single-line-basic) (`Question::Answer`)
    - [Single-line reversed style](https://stephenmwangi.com/obsidian-spaced-repetition/flashcards/q-and-a-cards/#single-line-bidirectional) (`Question:::Answer`)
    - [Multi-line style](https://stephenmwangi.com/obsidian-spaced-repetition/flashcards/q-and-a-cards/#multi-line-basic) (Separated by `?`)
    - [Multi-line reversed style](https://stephenmwangi.com/obsidian-spaced-repetition/flashcards/q-and-a-cards/#multi-line-bidirectional) (Separated by `??`)
    - [Cloze cards](https://stephenmwangi.com/obsidian-spaced-repetition/flashcards/cloze-cards/) (`==highlight==` your cloze deletions!, `**bolded text**`, `{{text in curly braces}}`, or use custom cloze patterns)
    - Rich text support in flashcards (inherited from Obsidian)
        - Images, Audio, & Video
        - LaTeX
        - Code syntax highlighting
        - Footnotes
- [Organize Decks](https://stephenmwangi.com/obsidian-spaced-repetition/flashcards/decks/) (Using Obsidian's hierarchical tags or folder structure)
- [Card context - automatic titles based on headings](https://stephenmwangi.com/obsidian-spaced-repetition/flashcards/reviewing/#context) (i.e. `Note title > Heading 1 > Subheading`)

#### Reviewing Notes📄

- [Getting started](https://stephenmwangi.com/obsidian-spaced-repetition/notes/)
- [Due Notes for review](https://stephenmwangi.com/obsidian-spaced-repetition/notes/#note-review-queue)
- [How to review a note](https://stephenmwangi.com/obsidian-spaced-repetition/notes/#reviewing)

#### [Statistics📈](https://stephenmwangi.com/obsidian-spaced-repetition/flashcards/statistics/)

<br/>
<br/>

## Usage TL;DR🚀

### Creating Decks

1. Add the tag `#flashcards` in a note, where you want to write your cards
2. If you want to have your cards in a specific sub deck, then add your sub deck name to the tag like so: `#flashcards/YOUR_SUB_DECK_NAME`
3. Write your card in the note which where you've added your tag

<br/>

### Creating Cards

##### 1. Decide what card type you need:

- Single line -> Card format:
  `Question::Answer`
- Single line reversable -> Card format:
  `Question:::Answer`
- Multi line -> Card format:
    ```
    Question
    ?
    Answer
    ```
- Multi line reversable -> Card format:
    ```
    Question
    ??
    Answer
    ```

##### 2. Write your card (In one of those formats) in a note that you have tagged as a deck

<br/>

### Reviewing Cards

##### 1.1. Open the list of all decks with either of two commands(ctrl+p):

- _Review Flashcards from all notes_
  -> Here the algorithm decides based on your past reviews, which cards are due to review
- _Select a deck to cram_
  -> All decks and all cards are reviewable and the algorithm is fully ignored

##### 1.2. Or open the list of all decks within your currently opened note(ctrl+p):

- _Review flashcards in this note_
  -> Here the algorithm decides based on your past reviews, which cards from this note are due to review
- _Cram flashcards in this note_
  -> All decks and all cards from this note are reviewable and the algorithm is fully ignored

![Deck view](./docs/media/en/deck-view.png)

##### 2. Select a deck via the list and click on the deck name

##### 3. Rate your ability to remember the answer to the current question

- This tells the algorithm what you know well and what you don't

![Card view](./docs/media/en/card-view.png)

<br/>

### Creating & reviewing whole notes

Sometimes it makes more sense to recall a whole note, when it isn't just pure facts which you have to learn.
This is where marking a note for review comes in handy.

1. Just like with decks add the tag `#review` to your note to mark them as reviewable
2. To see which notes are due for review open the note review queue via the command(ctrl+p): _Open Notes Review Queue in sidebar_
3. There you can open up the notes for review, just as if you would open them up in your file explorer, only that they are sorted her by when they are due for review
4. Once you have recalled/reviewed your note you can rate your recall ability by executing the command(ctrl+p, or just via the 3 dots next to the note): _Review note as YOUR_RATING_ - The algorithm will take your rating into account to calculate a new due date, when you have to review it again
   <br/>

## Links & Resources🔗

- [Documentation](https://stephenmwangi.com/obsidian-spaced-repetition/).
- [Roadmap](https://github.com/st3v3nmw/obsidian-spaced-repetition/projects/3/)
- [Dev News](https://github.com/st3v3nmw/obsidian-spaced-repetition/discussions/categories/development-news)
- [Issues](https://github.com/st3v3nmw/obsidian-spaced-repetition/issues/)
- [Discussions](https://github.com/st3v3nmw/obsidian-spaced-repetition/discussions/)

<br/>

## Support Development💻

<table>
    <thead>
        <tr>
            <th>Stephen Mwangi (Owner)</th>
            <th>Kyle Klus (Maintainer)</th>
        </tr>
    </thead>
    <tbody>
  <tr>
    <td align="center">
        <a href='https://ko-fi.com/M4M44DEN6' target='_blank' style="text-decoration: none;">
            <img height='30' style='border:0px;height:30px;' src='https://cdn.ko-fi.com/cdn/kofi3.png?v=2' border='0' alt='Buy Me a Coffee at ko-fi.com' />
        </a>
    </td>
    <td align="center">
      <a href="https://github.com/KyleKlus" style="text-decoration: none;">
        <img src="https://img.shields.io/badge/Kyle%20Klus-darkgreen?style=flat&logo=github&label=Github&link=https%3A%2F%2Fgithub.com%2FKyleKlus
        " alt="Github">
      </a>
    </td>
  </tr>
    </tbody>
</table>

## 🔄 Multi-Device Sync & Data Integrity (v1.16.10 – v1.16.12)

- **Atomic Mutex Queue & In-Place Merge**: Serializes all `saveData()` and `onExternalSettingsChange()` operations via a Promise mutex queue, merging `reviewHeatmap`, `studyTimeHistory` (per-deck raw & weighted seconds), and `scheduleData` (per-card timestamps) in-place without breaking object references.
- **2:00 AM Logical Rollover & Dual Persistence**: Synchronizes `localStorage["sr-review-logs"]` bidirectionally with `data.json` (`reviewHeatmap`) using a 2:00 AM logical day boundary.
- **Cross-Plugin Event Bus**: Emits `sr-enhanced:external-data-merged` on the Obsidian workspace whenever external sync data arrives, allowing companion plugins (such as Time Bank Tracker) to immediately recalculate daily TU without manual file edits.