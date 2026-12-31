import "src/ui/obsidian-ui-components/content-container/deck-container/deck-list.css";
import { setIcon } from "obsidian";

import { Deck } from "src/data/data-structures/deck/deck";
import { SRSettings } from "src/data/settings";
import { t } from "src/lang/helpers";
import { DeckStats, IFlashcardReviewSequencer } from "src/scheduling/flashcard-review-sequencer";

export default class DeckListComponent {
    private scrollWrapper: HTMLDivElement;
    private content: HTMLDivElement;
    private treeContainer: HTMLDivElement;
    private heatmapContainer: HTMLDivElement;
    private heatmapWeekOffset: number = 0;

    private treeHeaderRow: HTMLDivElement;
    private treeHeaderRowSelf: HTMLDivElement;
    private treeHeaderRowInner: HTMLDivElement;
    private treeHeaderRowText: HTMLDivElement;
    private treeHeaderRowTextSpan: HTMLSpanElement;
    private treeHeaderRowNumbersWrapper: HTMLDivElement;

    private dueCardsText: HTMLDivElement;
    private newCardsText: HTMLDivElement;
    private reviewedCardsText: HTMLDivElement;
    private totalCardsText: HTMLDivElement;

    private startReviewOfDeck: (deck: Deck) => void;

    public constructor(parentEl: HTMLElement, startReviewOfDeck: (deck: Deck) => void) {
        this.startReviewOfDeck = startReviewOfDeck;
        this.scrollWrapper = parentEl.createDiv();
        this.scrollWrapper.addClass("sr-scroll-wrapper");

        this.content = this.scrollWrapper.createDiv();
        this.content.addClass("sr-content");

        this.heatmapContainer = this.content.createDiv("sr-deck-heatmap-wrapper");

        this.treeHeaderRow = this.content.createDiv();
        this.treeHeaderRow.addClass("sr-tree-row");
        this.treeHeaderRow.addClass("sr-header-row");
        this.treeHeaderRow.addClass("tree-item");
        this.treeHeaderRow.addClass("sr-tree-item-container");

        this.treeHeaderRowSelf = this.treeHeaderRow.createDiv();
        this.treeHeaderRowSelf.addClass("tree-item-self");
        this.treeHeaderRowSelf.addClass("sr-tree-item-row");

        this.treeHeaderRowInner = this.treeHeaderRowSelf.createDiv("tree-item-inner");
        this.treeHeaderRowText = this.treeHeaderRowInner.createDiv("tag-pane-tag-text");
        this.treeHeaderRowTextSpan = this.treeHeaderRowText.createSpan("tag-pane-tag-self");
        this.treeHeaderRowTextSpan.addClass("sr-tree-row-text");
        this.treeHeaderRowTextSpan.setText("Title");

        this.treeHeaderRowNumbersWrapper = this.treeHeaderRowSelf.createDiv();
        this.treeHeaderRowNumbersWrapper.addClasses([
            "tree-item-flair-outer",
            "sr-tree-stats-container",
        ]);
        this.treeHeaderRowNumbersWrapper.addClass("sr-tree-row-numbers-wrapper");
        this.treeHeaderRowNumbersWrapper.addClass("sr-tree-stats-container");

        this.dueCardsText = this.treeHeaderRowNumbersWrapper.createDiv();
        this.dueCardsText.addClass("sr-tree-numbers-text");
        this.dueCardsText.addClasses([
            "tag-pane-tag-count",
            "tree-item-flair",
            "sr-tree-stats-count",
            "sr-fg-green",
        ]);
        this.dueCardsText.setText(t("DUE"));

        this.newCardsText = this.treeHeaderRowNumbersWrapper.createDiv();
        this.newCardsText.addClass("sr-tree-numbers-text");
        this.newCardsText.addClasses([
            "tag-pane-tag-count",
            "tree-item-flair",
            "sr-tree-stats-count",
            "sr-fg-blue",
        ]);
        this.newCardsText.setText(t("NEW"));

        this.reviewedCardsText = this.treeHeaderRowNumbersWrapper.createDiv();
        this.reviewedCardsText.addClass("sr-tree-numbers-text");
        this.reviewedCardsText.addClasses([
            "tag-pane-tag-count",
            "tree-item-flair",
            "sr-tree-stats-count",
            "sr-fg-yellow",
        ]);
        this.reviewedCardsText.setText(t("SEEN"));

        this.totalCardsText = this.treeHeaderRowNumbersWrapper.createDiv();
        this.totalCardsText.addClass("sr-tree-numbers-text");
        this.totalCardsText.addClasses([
            "tag-pane-tag-count",
            "tree-item-flair",
            "sr-tree-stats-count",
            "sr-fg-red",
        ]);
        this.totalCardsText.setText(t("TOTAL"));

        this.treeContainer = this.content.createDiv("sr-tree-container");
    }

    private _renderHeatmap(): void {
        if (!this.heatmapContainer) return;
        this.heatmapContainer.empty();

        let logs: Record<string, number> = {};
        let timeLogs: Record<string, number> = {};
        try {
            const raw = window.localStorage.getItem("sr-review-logs");
            if (raw) logs = JSON.parse(raw);
            try {
                const appAny = (window as any).app;
                const memHistory = appAny?.plugins?.plugins?.["obsidian-spaced-repetition"]?.dataManager?.pluginData?.studyTimeHistory;
                if (memHistory) {
                    for (const [k, v] of Object.entries(memHistory) as [string, any][]) {
                        const wSec = typeof v?.totalWeightedSeconds === "number" ? v.totalWeightedSeconds : 0;
                        timeLogs[k] = Math.max(timeLogs[k] || 0, Math.round(wSec / 60));
                    }
                }
                const fs = (window as any).require("fs");
                const path = (window as any).require("path");
                const base = appAny.vault.adapter.getBasePath();
                const cfg = appAny.vault.configDir;
                const candidates = [
                    path.join(base, cfg, "plugins", "obsidian-spaced-repetition-enhanced", "data.json"),
                    path.join(base, cfg, "plugins", "obsidian-spaced-repetition", "data.json")
                ];
                for (const p of candidates) {
                    if (fs.existsSync(p)) {
                        const d = JSON.parse(fs.readFileSync(p, "utf8"));
                        if (d?.reviewHeatmap) {
                            for (const [k, v] of Object.entries(d.reviewHeatmap)) {
                                logs[k] = Math.max(logs[k] || 0, Number(v) || 0);
                            }
                        }
                        if (d?.studyTimeHistory) {
                            for (const [k, v] of Object.entries(d.studyTimeHistory) as [string, any][]) {
                                const wSec = typeof v?.totalWeightedSeconds === "number" ? v.totalWeightedSeconds : 0;
                                timeLogs[k] = Math.max(timeLogs[k] || 0, Math.round(wSec / 60));
                            }
                        }
                    }
                }
                window.localStorage.setItem("sr-review-logs", JSON.stringify(logs));
            } catch (err) {
                console.error("Heatmap sync error:", err);
            }
            const appAny = (window as any).app;
            if (appAny?.vault?.adapter?.getBasePath) {
                const fs = (window as any).require("fs");
                const path = (window as any).require("path");
                const dataPath = path.join(
                    appAny.vault.adapter.getBasePath(),
                    appAny.vault.configDir,
                    "plugins",
                    "obsidian-spaced-repetition-enhanced",
                    "data.json"
                );
                if (fs.existsSync(dataPath)) {
                    const pluginData = JSON.parse(fs.readFileSync(dataPath, "utf8"));
                    if (pluginData?.reviewHeatmap) {
                        for (const [k, v] of Object.entries(pluginData.reviewHeatmap)) {
                            logs[k] = Math.max(logs[k] || 0, Number(v) || 0);
                        }
                        window.localStorage.setItem("sr-review-logs", JSON.stringify(logs));
                    }
                }
            }
        } catch (e) {
            console.error(e);
        }

        const formatDate = (d: Date) =>
            `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
                d.getDate(),
            ).padStart(2, "0")}`;

        const today = new Date(Date.now() - 2 * 3600 * 1000);
        today.setHours(0, 0, 0, 0);
        const todayStr = formatDate(today);

        const activeDates = Object.keys(logs)
            .filter((k) => logs[k] > 0)
            .sort();
        let longestStreak = 0;
        let tempStreak = 0;
        let prevTime: number | null = null;
        for (const dStr of activeDates) {
            const parts = dStr.split("-").map(Number);
            const t = new Date(parts[0], parts[1] - 1, parts[2]).getTime();
            if (prevTime !== null && Math.round((t - prevTime) / 86400000) === 1) {
                tempStreak++;
            } else {
                tempStreak = 1;
            }
            if (tempStreak > longestStreak) longestStreak = tempStreak;
            prevTime = t;
        }

        let currentStreak = 0;
        const checkDate = new Date(today);
        if (!logs[formatDate(checkDate)]) {
            checkDate.setDate(checkDate.getDate() - 1);
        }
        while (logs[formatDate(checkDate)] > 0) {
            currentStreak++;
            checkDate.setDate(checkDate.getDate() - 1);
        }

        const totalWeeks = 26;
        const endDate = new Date(today);
        endDate.setDate(today.getDate() - this.heatmapWeekOffset * 7);

        const endDayOfWeek = endDate.getDay();
        const startDate = new Date(endDate);
        startDate.setDate(endDate.getDate() - (totalWeeks - 1) * 7 - endDayOfWeek);

        const header = this.heatmapContainer.createDiv("sr-heatmap-header");
        const navWrap = header.createDiv("sr-heatmap-nav");
        const prevBtn = navWrap.createEl("button", { text: "◀", cls: "sr-heatmap-nav-btn" });
        prevBtn.title = "往前 13 週";
        prevBtn.addEventListener("click", () => {
            this.heatmapWeekOffset += 13;
            this._renderHeatmap();
        });

        const rangeLabel = navWrap.createSpan({
            text: `${formatDate(startDate)} ~ ${formatDate(endDate)}`,
            cls: "sr-heatmap-range",
        });
        rangeLabel.setCssProps({
            "font-size": "0.8em",
            color: "var(--text-muted)",
            margin: "0 8px",
        });

        const nextBtn = navWrap.createEl("button", { text: "▶", cls: "sr-heatmap-nav-btn" });
        nextBtn.title = "往後 13 週";
        nextBtn.disabled = this.heatmapWeekOffset === 0;
        nextBtn.addEventListener("click", () => {
            this.heatmapWeekOffset = Math.max(0, this.heatmapWeekOffset - 13);
            this._renderHeatmap();
        });

        const statsEl = header.createDiv("sr-heatmap-stats");
        const todayMins = timeLogs[todayStr] || 0;
        statsEl.appendText("今日: ");
        statsEl.createEl("b", { text: todayMins > 0 ? `${logs[todayStr] || 0} 張 (${todayMins}m)` : `${logs[todayStr] || 0} 張` });
        statsEl.appendText(" ｜ 連續: ");
        statsEl.createEl("b", { text: String(currentStreak) });
                statsEl.appendText(" 天 ｜ 最長: ");
        statsEl.createEl("b", { text: String(longestStreak) });
        statsEl.appendText(" 天 ｜ 日均: ");
        const totalCardsStudied = activeDates.reduce((sum, d) => sum + (logs[d] || 0), 0);
        const dailyAvg = activeDates.length > 0 ? Math.round(totalCardsStudied / activeDates.length) : 0;
        statsEl.createEl("b", { text: String(dailyAvg) });
        statsEl.appendText(" 張");

        const grid = this.heatmapContainer.createDiv("sr-heatmap-grid");
        const cursor = new Date(startDate);
        for (let w = 0; w < totalWeeks; w++) {
            const col = grid.createDiv("sr-heatmap-col");
            for (let d = 0; d < 7; d++) {
                const dStr = formatDate(cursor);
                const count = logs[dStr] || 0;
                const mins = timeLogs[dStr] || 0;
                const cell = col.createDiv("sr-heatmap-cell");
                if (cursor.getTime() > today.getTime()) {
                    cell.setCssProps({ opacity: "0.15" });
                } else {
                    let cardLevel = 0;
                    if (count >= 50) cardLevel = 4;
                    else if (count >= 25) cardLevel = 3;
                    else if (count >= 10) cardLevel = 2;
                    else if (count >= 1) cardLevel = 1;

                    let timeLevel = 0;
                    if (mins >= 60) timeLevel = 4;
                    else if (mins >= 35) timeLevel = 3;
                    else if (mins >= 15) timeLevel = 2;
                    else if (mins > 0) timeLevel = 1;

                    const level = Math.max(cardLevel, timeLevel);
                    cell.addClass(`sr-level-${level}`);
                }
                const tipText = mins > 0 ? `${dStr}: ${count} 張卡片 (${mins}m)` : `${dStr}: ${count} 張卡片`;
                cell.setAttribute("aria-label", tipText);
                cell.title = tipText;
                cursor.setDate(cursor.getDate() + 1);
            }
        }
    }
    redraw(reviewSequencer: IFlashcardReviewSequencer, settings: SRSettings) {
        this._renderHeatmap();
        this.treeContainer.empty();

        const originDeckStats = reviewSequencer.getDeckStats(
            reviewSequencer.originalDeckTree.getTopicPath(),
        );

        if (originDeckStats.totalCount === 0) {
            const noDecksToReviewEl = this.treeContainer.createDiv();
            noDecksToReviewEl.addClass("sr-no-decks-to-review");
            noDecksToReviewEl.setText(t("NO_DECKS_TO_REVIEW"));
            return;
        }

        this._crateTreeRow(
            "All Decks",
            originDeckStats,
            0,
            this.treeContainer,
            false,
            reviewSequencer.originalDeckTree,
            this.startReviewOfDeck,
        );

        for (const subdeck of reviewSequencer.originalDeckTree.subdecks) {
            this._createTree(
                subdeck,
                this.treeContainer,
                reviewSequencer,
                settings,
                this.startReviewOfDeck,
            );
        }
    }

    private _createTree(
        deck: Deck,
        parentEl: HTMLDivElement,
        reviewSequencer: IFlashcardReviewSequencer,
        settings: SRSettings,
        startReviewOfDeck: (deck: Deck) => void,
    ) {
        const deckStats = reviewSequencer.getDeckStats(deck.getTopicPath());

        const treeRowChildren = this._crateTreeRow(
            deck.deckName,
            deckStats,
            deck.subdecks.length,
            parentEl,
            settings.initiallyExpandAllSubdecksInTree,
            deck,
            startReviewOfDeck,
        );

        for (const subdeck of deck.subdecks) {
            this._createTree(
                subdeck,
                treeRowChildren,
                reviewSequencer,
                settings,
                startReviewOfDeck,
            );
        }
    }

    private _crateTreeRow(
        deckName: string,
        deckStats: DeckStats,
        numOfSubdecks: number,
        parentEl: HTMLDivElement,
        initiallyExpanded: boolean = false,
        deck: Deck | null = null,
        startReviewOfDeck: (deck: Deck) => void = () => {},
    ): HTMLDivElement {
        const disableInteraction = deck === null;
        const treeRow = parentEl.createDiv();
        treeRow.addClass("sr-tree-row");
        treeRow.addClass("tree-item");
        treeRow.addClass("sr-tree-item-container");

        const treeRowSelf = treeRow.createDiv();
        treeRowSelf.addClass("tree-item-self");
        if (!disableInteraction) {
            treeRowSelf.addClass("tag-pane-tag");
        }
        treeRowSelf.addClass("sr-tree-item-row");

        let collapsed = !initiallyExpanded;
        const collapseIconEl = treeRowSelf.createDiv("tree-item-icon collapse-icon");
        setIcon(collapseIconEl, "chevron-down");
        if (collapsed) collapseIconEl.addClass("is-collapsed");
        if (numOfSubdecks === 0) collapseIconEl.setCssProps({ display: "none" });

        const treeRowInner: HTMLElement = treeRowSelf.createDiv("tree-item-inner");
        const treeRowInnerText: HTMLElement = treeRowInner.createDiv("tag-pane-tag-text");
        const treeRowInnerTextSpan: HTMLElement = treeRowInnerText.createSpan("tag-pane-tag-self");
        treeRowInnerTextSpan.setText(deckName);

        const treeRowOuter: HTMLDivElement = treeRowSelf.createDiv();
        treeRowOuter.addClasses(["tree-item-flair-outer", "sr-tree-stats-container"]);

        const treeRowChildren: HTMLDivElement = treeRow.createDiv("tree-item-children");
        treeRowChildren.setCssProps({ display: collapsed ? "none" : "block" });

        if (disableInteraction || (deckStats.dueCount === 0 && deckStats.newCount === 0)) {
            if (!disableInteraction) {
                treeRowSelf.addClass("is-disabled");
            }
        } else {
            treeRowSelf.addClass("is-clickable");
            collapseIconEl.addEventListener("click", (e) => {
                if (collapsed) {
                    collapseIconEl.removeClass("is-collapsed");
                    treeRowChildren.setCssProps({ display: "block" });
                } else {
                    collapseIconEl.addClass("is-collapsed");
                    treeRowChildren.setCssProps({ display: "none" });
                }

                e.stopPropagation();
                collapsed = !collapsed;
            });
        }

        if (!disableInteraction) {
            treeRowSelf.addEventListener("click", () => {
                startReviewOfDeck(deck);
            });
        }

        this._createStatsInRow(treeRowOuter, deckStats);
        return treeRowChildren;
    }

    private _createStatsInRow(parentEl: HTMLDivElement, deckStats: DeckStats) {
        parentEl.empty();

        this._createStatsContainer(t("DUE_CARDS"), deckStats.dueCount, "sr-bg-green", parentEl);
        this._createStatsContainer(t("NEW_CARDS"), deckStats.newCount, "sr-bg-blue", parentEl);
        const reviewedCards: number =
            deckStats.totalCount - deckStats.newCount - deckStats.dueCount;
        this._createStatsContainer(t("SEEN_CARDS"), reviewedCards, "sr-bg-yellow", parentEl);
        this._createStatsContainer(t("TOTAL_CARDS"), deckStats.totalCount, "sr-bg-red", parentEl);
    }

    private _createStatsContainer(
        statsLable: string,
        statsNumber: number,
        statsClass: string,
        statsWrapper: HTMLDivElement,
    ): void {
        const statsContainer = statsWrapper.createDiv();

        statsContainer.ariaLabel = statsLable;

        statsContainer.addClasses([
            "tag-pane-tag-count",
            "tree-item-flair",
            "sr-tree-stats-count",
            statsClass,
        ]);

        statsContainer.setText(statsNumber.toString());
    }
}



