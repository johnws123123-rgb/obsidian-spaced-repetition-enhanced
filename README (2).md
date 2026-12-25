# Spaced Repetition Enhanced (for Obsidian)

<img src="https://img.shields.io/github/manifest-json/v/johnws123123-rgb/obsidian-spaced-repetition-enhanced" /> <img src="https://img.shields.io/github/downloads/johnws123123-rgb/obsidian-spaced-repetition-enhanced/total" />

An enhanced fork of [obsidian-spaced-repetition](https://github.com/st3v3nmw/obsidian-spaced-repetition) by Stephen Mwangi, tailored for power users, medical students, and active recall workflows.

<br/>
<img width="1849" height="967" alt="image" src="https://github.com/user-attachments/assets/d61940a9-d5a3-46ad-9419-2a18774cbd57" />
<img width="1849" height="678" alt="image" src="https://github.com/user-attachments/assets/0994be71-c64f-4080-b318-eb71356ee7a4" />

## ✨ What's New & Enhanced

- **Anki-Style Review Heatmap & Streaks**: Interactive heatmap displayed on both the **Deck Selection ("Open deck for review")** screen and the **Statistics** page, complete with `◀` / `▶` time navigation, daily review counts, and Current/Longest Streak tracking.
- **Multi-Tab Note Review**: Open multiple independent Spaced Repetition tabs simultaneously, with the active note's name displayed directly in the tab title (`SR: Note Name`).
- **Markdown Table to Flashcards**: Automatically turns Markdown tables into individual Q&A flashcards, keeping the question prompt visible alongside the answer on flip.
- **Contextual Table Randomization**: Prioritizes finishing all cards within the same Markdown table during random review sessions before moving to another table.
- **Typed Answer Box & Auto-Grading**: Adds a typing input field to Q&A and table cards (`Enter` to submit) with automatic fuzzy matching, typo tolerance, and key-term scoring.
- **Auto-Mistake Logging (`MedClinical Studio` Sync)**: Automatically appends a `> [!warning] 踩坑記錄 #mistake/刷題錯題` callout below missed cards and refreshes `考前盲點復盤總表.md` *(⚠️ requires my companion plugin **MedClinical Studio** to be installed and enabled for dashboard syncing)*.
- **Fast Vault Pre-Filtering & Instant Single-Note Review**: Skips reading notes without flashcard or review tags via `metadataCache` on startup and bypasses full-vault re-scans when opening single-note review tabs, complete with a built-in load-time notice (`⏱️ Loaded in XXms`).
- **Deck Retention Analytics & Custom FSRS**: View per-deck retention rates in Statistics and customize FSRS learning steps and weights.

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
*Original plugin created by [Stephen Mwangi](https://github.com/st3v3nmw/obsidian-spaced-repetition) under the MIT License.*
