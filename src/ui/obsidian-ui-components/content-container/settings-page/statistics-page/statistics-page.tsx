import "src/ui/obsidian-ui-components/content-container/settings-page/statistics-page/statistics-page.css";
import {
    ArcElement,
    BarController,
    BarElement,
    CategoryScale,
    Chart,
    Legend,
    LinearScale,
    PieController,
    SubTitle,
    Title,
    Tooltip,
} from "chart.js";
import { Setting, SettingGroup } from "obsidian";
// eslint-disable-next-line @typescript-eslint/no-unused-vars
import h from "vhtml";

import { DataManager } from "src/data/data-manager";
import { Deck } from "src/data/data-structures/deck/deck";
import { Stats } from "src/data/data-structures/deck/stats";
import { SettingsManager } from "src/data/settings-manager";
import { t } from "src/lang/helpers";
import SRPlugin from "src/main";
import { RepItemState } from "src/scheduling/algorithms/base/repetition-item";
import { SRAlgorithm } from "src/scheduling/algorithms/base/sr-algorithm";
import { textInterval } from "src/scheduling/algorithms/osr/note-scheduling";
import { SettingsPage } from "src/ui/obsidian-ui-components/content-container/settings-page/settings-page";
import { SettingsPageType } from "src/ui/obsidian-ui-components/content-container/settings-page/settings-page-manager";
import ChartComponent from "src/ui/obsidian-ui-components/content-container/settings-page/statistics-page/chart-component";
import NoteStatsComponent from "src/ui/obsidian-ui-components/content-container/settings-page/statistics-page/note-stats-component";
import { getKeysPreserveType, getTypedObjectEntries, mapRecord } from "src/utils/types";

Chart.register(
    BarElement,
    BarController,
    Legend,
    Title,
    Tooltip,
    SubTitle,
    CategoryScale,
    LinearScale,
    PieController,
    ArcElement,
);

export class StatisticsPage extends SettingsPage {
    private forecastChart: ChartComponent | null = null;
    private intervalsChart: ChartComponent | null = null;
    private easesChart: ChartComponent | null = null;
    private cardTypesChart: ChartComponent | null = null;
    private deckRetentionChart: ChartComponent | null = null;
    private noteStatsGrid: NoteStatsComponent | null = null;

    constructor(
        pageContainerEl: HTMLElement,
        plugin: SRPlugin,
        settingsManager: SettingsManager,
        dataManager: DataManager,
        pageType: SettingsPageType,
        openPage: (pageType: SettingsPageType) => void,
        scrollListener: (scrollPosition: number) => void,
    ) {
        super(
            pageContainerEl,
            plugin,
            settingsManager,
            dataManager,
            pageType,
            () => {},
            () => {},
            openPage,
            scrollListener,
        );
        this.containerEl.addClass("sr-statistics-page");
        this.plugin = plugin;
    }

    render(): void {
        this.destroyCharts();
        void this.renderCharts();
    }

    destroy(): void {
        this.destroyCharts();
        this.containerEl.removeEventListener("scroll", (_) => {
            this.scrollListener(this.containerEl.scrollTop);
        });
    }

    destroyCharts(): void {
        if (this.forecastChart !== null) this.forecastChart.destroy();
        if (this.intervalsChart !== null) this.intervalsChart.destroy();
        if (this.easesChart !== null) this.easesChart.destroy();
        if (this.cardTypesChart !== null) this.cardTypesChart.destroy();
        if (this.deckRetentionChart !== null) this.deckRetentionChart.destroy();
        if (this.noteStatsGrid !== null) this.noteStatsGrid.destroy();

        this.forecastChart = null;
        this.intervalsChart = null;
        this.easesChart = null;
        this.cardTypesChart = null;
        this.deckRetentionChart = null;
        this.noteStatsGrid = null;

        this.containerEl.empty();
    }

    private renderHeatmapSection(): void {
        const group = new SettingGroup(this.containerEl).setHeading(
            "每日刷題熱力圖 (Review Heatmap)",
        );
        group.addSetting((setting: Setting) => {
            setting.settingEl.empty();
            setting.settingEl.addClass("sr-heatmap-setting-container");

            let logs: Record<string, number> = {};
            try {
                const raw = window.localStorage.getItem("sr-review-logs");
            if (raw) logs = JSON.parse(raw);
            try {
                const appAny = (window as any).app;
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
                    }
                }
                window.localStorage.setItem("sr-review-logs", JSON.stringify(logs));
            } catch (err) {
                console.error("Heatmap sync error:", err);
            }
            } catch (e) {
                console.error(e);
            }

            const formatDate = (d: Date) =>
                `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
                    d.getDate(),
                ).padStart(2, "0")}`;

            const today = new Date();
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

            const statsEl = setting.settingEl.createDiv("sr-heatmap-stats");
            statsEl.appendText("今日: ");
            statsEl.createEl("b", { text: String(logs[todayStr] || 0) });
            statsEl.appendText(" 張 ｜ 連續: ");
            statsEl.createEl("b", { text: String(currentStreak) });
                    statsEl.appendText(" 天 ｜ 最長: ");
        statsEl.createEl("b", { text: String(longestStreak) });
        statsEl.appendText(" 天 ｜ 日均: ");
        const totalCardsStudied = activeDates.reduce((sum, d) => sum + (logs[d] || 0), 0);
        const dailyAvg = activeDates.length > 0 ? Math.round(totalCardsStudied / activeDates.length) : 0;
        statsEl.createEl("b", { text: String(dailyAvg) });
        statsEl.appendText(" 張");

            const grid = setting.settingEl.createDiv("sr-heatmap-grid");
            const totalWeeks = 26;
            const endDayOfWeek = today.getDay();
            const startDate = new Date(today);
            startDate.setDate(today.getDate() - (totalWeeks - 1) * 7 - endDayOfWeek);

            const cursor = new Date(startDate);
            for (let w = 0; w < totalWeeks; w++) {
                const col = grid.createDiv("sr-heatmap-col");
                for (let d = 0; d < 7; d++) {
                    const dStr = formatDate(cursor);
                    const count = logs[dStr] || 0;
                    const cell = col.createDiv("sr-heatmap-cell");
                    if (cursor.getTime() > today.getTime()) {
                        cell.setCssProps({ opacity: "0.15" });
                    } else {
                        let level = 0;
                        if (count >= 50) level = 4;
                        else if (count >= 25) level = 3;
                        else if (count >= 10) level = 2;
                        else if (count >= 1) level = 1;
                        cell.addClass(`sr-level-${level}`);
                    }
                    cell.setAttribute("aria-label", `${dStr}: ${count} 張卡片`);
                    cell.title = `${dStr}: ${count} 張卡片`;
                    cursor.setDate(cursor.getDate() + 1);
                }
            }
        });
    }

    private async renderCharts(): Promise<void> {
        await ((window as any).app?.plugins?.plugins?.['obsidian-spaced-repetition']?.ensureCoreLoaded?.());
        await this.dataManager.sync();

        this.renderHeatmapSection();

        const cardStats: Stats | null = this.dataManager.osrCore.cardStats;
        if (cardStats === null) {
            return;
        }

        let maxN: number = cardStats.delayedDays.getMaxValue();
        for (let dueOffset = 0; dueOffset <= maxN; dueOffset++) {
            cardStats.delayedDays.clearCountIfMissing(dueOffset);
        }

        const dueDatesFlashcardsCopy: Record<number, number> = { 0: 0 };
        for (const [dueOffset, dueCount] of getTypedObjectEntries(cardStats.delayedDays.dict)) {
            if (dueOffset <= 0) {
                dueDatesFlashcardsCopy[0] += dueCount;
            } else {
                dueDatesFlashcardsCopy[dueOffset] = dueCount;
            }
        }

        const scheduledCount: number = cardStats.youngCount + cardStats.matureCount;
        maxN = Math.max(maxN, 1);

        new Setting(this.containerEl)
            .setName(t("PERIOD_TITLE"))
            .setDesc(t("PERIOD_DESC"))
            .addDropdown((el) => {
                el.addOption("month", t("MONTH"))
                    .addOption("quarter", t("QUARTER"))
                    .addOption("year", t("YEAR"))
                    .addOption("lifetime", t("LIFETIME"))
                    .setValue("month");

                el.selectEl.setAttr("id", "sr-chart-period");
            });

        new SettingGroup(this.containerEl)
            .setHeading(t("FORECAST"))
            .addSetting((setting: Setting) => {
                this.forecastChart = new ChartComponent(
                    setting.settingEl,
                    "forecastChart",
                    "forecastChartSummary",
                    "bar",
                    "",
                    t("FORECAST_DESC"),
                    Object.keys(dueDatesFlashcardsCopy),
                    Object.values(dueDatesFlashcardsCopy),
                    t("REVIEWS_PER_DAY", { avg: (scheduledCount / maxN).toFixed(1) }),
                    t("SCHEDULED"),
                    t("DAYS"),
                    t("NUMBER_OF_CARDS"),
                );
            });

        maxN = cardStats.intervals.getMaxValue();
        for (let interval = 0; interval <= maxN; interval++) {
            cardStats.intervals.clearCountIfMissing(interval);
        }

        const averageInterval: string = textInterval(
            Math.round((cardStats.intervals.getTotalOfValueMultiplyCount() / scheduledCount) * 10) /
                10 || 0,
            false,
        );
        const longestInterval: string = textInterval(cardStats.intervals.getMaxValue(), false);

        new SettingGroup(this.containerEl)
            .setHeading(t("INTERVALS"))
            .addSetting((setting: Setting) => {
                this.intervalsChart = new ChartComponent(
                    setting.settingEl,
                    "intervalsChart",
                    "intervalsChartSummary",
                    "bar",
                    "",
                    t("INTERVALS_DESC"),
                    Object.keys(cardStats.intervals.dict),
                    Object.values(cardStats.intervals.dict),
                    t("INTERVALS_SUMMARY", { avg: averageInterval, longest: longestInterval }),
                    t("COUNT"),
                    t("DAYS"),
                    t("NUMBER_OF_CARDS"),
                );
            });

        const eases: number[] = getKeysPreserveType(cardStats.eases.dict);
        for (let ease = Math.min(...eases); ease <= Math.max(...eases); ease++) {
            cardStats.eases.clearCountIfMissing(ease);
        }
        const averageEase: number =
            Math.round(cardStats.eases.getTotalOfValueMultiplyCount() / scheduledCount) || 0;

        new SettingGroup(this.containerEl).setHeading(t("EASES")).addSetting((setting: Setting) => {
            this.easesChart = new ChartComponent(
                setting.settingEl,
                "easesChart",
                "easesChartSummary",
                "bar",
                "",
                "",
                Object.keys(cardStats.eases.dict),
                Object.values(cardStats.eases.dict),
                t("EASES_SUMMARY", { avgEase: averageEase }),
                t("COUNT"),
                t("EASES"),
                t("NUMBER_OF_CARDS"),
            );
        });

        const totalCardsCount: number =
            this.dataManager.osrCore.reviewableDeckTree.getDistinctRepItemCount(
                RepItemState.AnyItem,
                true,
            );

        new SettingGroup(this.containerEl)
            .setHeading(t("CARD_TYPES"))
            .addSetting((setting: Setting) => {
                this.cardTypesChart = new ChartComponent(
                    setting.settingEl,
                    "cardTypesChart",
                    "cardTypesChartSummary",
                    "pie",
                    "",
                    t("CARD_TYPES_DESC"),
                    [
                        `${t("CARD_TYPE_NEW")} - ${Math.round((cardStats.newCount / totalCardsCount) * 100)}%`,
                        `${t("CARD_TYPE_YOUNG")} - ${Math.round(
                            (cardStats.youngCount / totalCardsCount) * 100,
                        )}%`,
                        `${t("CARD_TYPE_MATURE")} - ${Math.round(
                            (cardStats.matureCount / totalCardsCount) * 100,
                        )}%`,
                    ],
                    [cardStats.newCount, cardStats.youngCount, cardStats.matureCount],
                    t("CARD_TYPES_SUMMARY", { totalCardsCount }),
                );
            });

        const deckLabels: string[] = [];
        const deckRetentions: number[] = [];
        const collectDeckRetention = (deck: Deck, prefix = "") => {
            const label = prefix ? `${prefix}/${deck.deckName}` : deck.deckName;
            const total = deck.getDistinctRepItemCount(RepItemState.AnyItem, false);
            const newC = deck.getDistinctRepItemCount(RepItemState.NewItem, false);
            const dueC = deck.getDistinctRepItemCount(RepItemState.DueItem, false);
            const reviewed = total - newC;
            if (reviewed > 0 && deck.deckName !== "Root") {
                const retention = Math.round(((reviewed - dueC) / reviewed) * 100);
                deckLabels.push(label);
                deckRetentions.push(Math.max(0, Math.min(100, retention)));
            }
            for (const sub of deck.subdecks) {
                collectDeckRetention(sub, deck.deckName === "Root" ? "" : label);
            }
        };
        collectDeckRetention(this.dataManager.osrCore.reviewableDeckTree);

        if (deckLabels.length > 0) {
            const avgRet = Math.round(
                deckRetentions.reduce((a, b) => a + b, 0) / deckRetentions.length,
            );
            new SettingGroup(this.containerEl)
                .setHeading("各牌組記憶保留率 (Deck Retention)")
                .addSetting((setting: Setting) => {
                    this.deckRetentionChart = new ChartComponent(
                        setting.settingEl,
                        "deckRetentionChart",
                        "deckRetentionChartSummary",
                        "bar",
                        "",
                        "顯示各牌組已學習卡片的當前記憶保留比例（非逾期卡片佔比）",
                        deckLabels,
                        deckRetentions,
                        `平均牌組記憶保留率: ${avgRet}%`,
                        "記憶保留率 (%)",
                        "牌組",
                        "保留率 (%)",
                    );
                });
        }

        const noteEases = mapRecord(
            SRAlgorithm.getInstance().noteStats().dict,
            (key: string, value: number): [string, number] => {
                return [key.split(".")[0], Math.round(value)];
            },
        );

        new SettingGroup(this.containerEl).setHeading(t("NOTES")).addSetting((setting: Setting) => {
            this.noteStatsGrid = new NoteStatsComponent(setting.settingEl, noteEases);
        });
    }
}



