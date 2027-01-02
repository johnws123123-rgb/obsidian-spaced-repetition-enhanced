export interface DailyStudyTimeRecord {
    logicalDate: string;
    deckSeconds: Record<string, number>;
    weightedDeckSeconds: Record<string, number>;
    totalWeightedSeconds: number;
    continuousSeconds: number;
    nextMilestoneSeconds: number;
    lastActiveTimestamp: number;
}

export type StudyTimeHistoryMap = Record<string, DailyStudyTimeRecord>;

const LOGICAL_DAY_OFFSET_HOURS = 2;
const WARN_THRESHOLD_SEC = 180;
const MAX_CARD_SEC = 600;
const IDLE_RESET_MS = 10 * 60 * 1000;
const MILESTONE_STEP_SEC = 3600;

const HEALTH_PROMPTS = [
    "已經連續高強度輸出 60 分鐘了，喝口溫水潤潤喉吧！",
    "大腦前額葉需要喘口氣，起身看遠方 20 秒、放鬆肩頸。",
    "連續口述與打字很耗能，活動一下手腕、深呼吸三次。",
    "記憶固化在休息時發生，去裝杯水再回來繼續吧！"
];

export class StudyTimerManager {
    private history: StudyTimeHistoryMap;
    private saveCallback: (history: StudyTimeHistoryMap, todayRecord: DailyStudyTimeRecord) => Promise<void>;
    private cardStartMs: number | null = null;
    private accumulatedCardMs = 0;
    private tickInterval: number | null = null;
    private timerEl: HTMLElement | null = null;

    constructor(
        savedHistory: StudyTimeHistoryMap | undefined,
        legacyDailyRecord: DailyStudyTimeRecord | undefined,
        saveCallback: (history: StudyTimeHistoryMap, todayRecord: DailyStudyTimeRecord) => Promise<void>
    ) {
        this.saveCallback = saveCallback;
        this.history = savedHistory ? { ...savedHistory } : {};

        // 無縫遷移舊版單日紀錄至永久歷史帳本
        if (legacyDailyRecord && legacyDailyRecord.logicalDate && !this.history[legacyDailyRecord.logicalDate]) {
            const rawSum = Object.values(legacyDailyRecord.deckSeconds || {}).reduce((a, b) => a + b, 0);
            this.history[legacyDailyRecord.logicalDate] = {
                ...legacyDailyRecord,
                weightedDeckSeconds: legacyDailyRecord.weightedDeckSeconds || { ...legacyDailyRecord.deckSeconds },
                totalWeightedSeconds: legacyDailyRecord.totalWeightedSeconds ?? rawSum,
            };
        }
        this.ensureTodayRecord();
    }

        public syncHistoryFromDisk(mergedHistory: StudyTimeHistoryMap | undefined): void {
        if (!mergedHistory) return;
        this.history = { ...mergedHistory };
        this.ensureTodayRecord();
    }

    public static getLogicalDateKey(nowMs: number = Date.now()): string {
        const shifted = new Date(nowMs - LOGICAL_DAY_OFFSET_HOURS * 3600 * 1000);
        const y = shifted.getFullYear();
        const m = String(shifted.getMonth() + 1).padStart(2, "0");
        const d = String(shifted.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }

    private ensureTodayRecord(): DailyStudyTimeRecord {
        const now = Date.now();
        const todayKey = StudyTimerManager.getLogicalDateKey(now);
        let rec = this.history[todayKey];

        if (!rec) {
            rec = {
                logicalDate: todayKey,
                deckSeconds: {},
                weightedDeckSeconds: {},
                totalWeightedSeconds: 0,
                continuousSeconds: 0,
                nextMilestoneSeconds: MILESTONE_STEP_SEC,
                lastActiveTimestamp: now,
            };
            this.history[todayKey] = rec;
            return rec;
        }

        if (!rec.weightedDeckSeconds) {
            rec.weightedDeckSeconds = { ...rec.deckSeconds };
        }
        if (typeof rec.totalWeightedSeconds !== "number") {
            rec.totalWeightedSeconds = Object.values(rec.weightedDeckSeconds).reduce((a, b) => a + b, 0);
        }

        if (now - rec.lastActiveTimestamp >= IDLE_RESET_MS) {
            rec.continuousSeconds = 0;
            rec.nextMilestoneSeconds = MILESTONE_STEP_SEC;
        }

        return rec;
    }

    public getTodayRecord(): DailyStudyTimeRecord {
        return this.ensureTodayRecord();
    }

    public getHistory(): StudyTimeHistoryMap {
        return this.history;
    }

    private handleFocus = (): void => {
        if (this.cardStartMs === null) {
            this.cardStartMs = Date.now();
        }
        this.updateDisplay();
    };

    private handleBlur = (): void => {
        if (this.cardStartMs !== null) {
            this.accumulatedCardMs += Date.now() - this.cardStartMs;
            this.cardStartMs = null;
        }
        this.updateDisplay();
    };

    public startCard(displayEl?: HTMLElement): void {
        this.stopTick();
        this.ensureTodayRecord();
        this.accumulatedCardMs = 0;
        this.cardStartMs = document.hasFocus() ? Date.now() : null;

        if (displayEl) {
            this.timerEl = displayEl;
        }
        this.updateDisplay();

        window.addEventListener("focus", this.handleFocus);
        window.addEventListener("blur", this.handleBlur);

        this.tickInterval = window.setInterval(() => {
            if (document.hasFocus() && this.cardStartMs === null) {
                this.cardStartMs = Date.now();
            } else if (!document.hasFocus() && this.cardStartMs !== null) {
                this.accumulatedCardMs += Date.now() - this.cardStartMs;
                this.cardStartMs = null;
            }
            this.updateDisplay();
        }, 1000);
    }

    public getCurrentCardSeconds(): number {
        let totalMs = this.accumulatedCardMs;
        if (this.cardStartMs !== null) {
            totalMs += Date.now() - this.cardStartMs;
        }
        const rawSec = Math.floor(totalMs / 1000);
        return Math.min(rawSec, MAX_CARD_SEC);
    }

    public async commitCard(deckName: string, noteWeight = 1): Promise<boolean> {
        this.stopTick();
        const now = Date.now();
        const rec = this.ensureTodayRecord();

        const elapsedSec = this.getCurrentCardSeconds();
        const validWeight = Number.isFinite(noteWeight) && noteWeight > 0 ? noteWeight : 1;
        const weightedSec = Math.round(elapsedSec * validWeight * 100) / 100;
        const cleanDeck = deckName || "Default";

        rec.deckSeconds[cleanDeck] = (rec.deckSeconds[cleanDeck] || 0) + elapsedSec;
        rec.weightedDeckSeconds[cleanDeck] = Math.round(((rec.weightedDeckSeconds[cleanDeck] || 0) + weightedSec) * 100) / 100;
        rec.totalWeightedSeconds = Math.round((rec.totalWeightedSeconds + weightedSec) * 100) / 100;
        rec.continuousSeconds += elapsedSec;
        rec.lastActiveTimestamp = now;

        let hitMilestone = false;
        if (rec.continuousSeconds >= rec.nextMilestoneSeconds) {
            hitMilestone = true;
            while (rec.nextMilestoneSeconds <= rec.continuousSeconds) {
                rec.nextMilestoneSeconds += MILESTONE_STEP_SEC;
            }
        }

        await this.saveCallback(this.history, rec);
        return hitMilestone;
    }

    public renderMilestoneScreen(containerEl: HTMLElement, onContinue: () => void): void {
        containerEl.empty();
        const rec = this.ensureTodayRecord();
        const wrapper = containerEl.createDiv({ cls: "sr-milestone-container" });
        const mins = Math.floor(rec.continuousSeconds / 60);
        wrapper.createEl("h2", { text: `你已連續學習 ${mins} 分鐘` });

        const prompt = HEALTH_PROMPTS[Math.floor(Math.random() * HEALTH_PROMPTS.length)];
        wrapper.createEl("p", { text: prompt, cls: "sr-milestone-prompt" });

        const statsBox = wrapper.createDiv({ cls: "sr-milestone-stats" });
        statsBox.createEl("h4", { text: "今日各 Deck 累計專注時間：" });
        const list = statsBox.createEl("ul");
        let totalTodaySec = 0;

        for (const [deck, sec] of Object.entries(rec.deckSeconds)) {
            totalTodaySec += sec;
            const dMins = Math.floor(sec / 60);
            const wSec = rec.weightedDeckSeconds[deck] ?? sec;
            const wMins = Math.round((wSec / 60) * 10) / 10;
            const weightTag = Math.abs(wSec - sec) >= 1 ? `（加權 ${wMins} 分鐘）` : "";
            list.createEl("li", { text: `${deck}：${dMins} 分鐘${weightTag}` });
        }

        const totalWMins = Math.round((rec.totalWeightedSeconds / 60) * 10) / 10;
        statsBox.createEl("p", {
            text: `今日實際：${Math.floor(totalTodaySec / 60)} 分鐘 ｜ 加權累計：${totalWMins} 分鐘`,
            cls: "sr-milestone-total"
        });

        const btn = wrapper.createEl("button", {
            text: "繼續下一題 (Enter)",
            cls: "mod-cta sr-milestone-btn"
        });

        const handleNext = () => {
            window.removeEventListener("keydown", keyHandler);
            onContinue();
        };

        const keyHandler = (e: KeyboardEvent) => {
            if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handleNext();
            }
        };

        btn.addEventListener("click", handleNext);
        setTimeout(() => {
            btn.focus();
            window.addEventListener("keydown", keyHandler);
        }, 150);
    }

    public stopTick(): void {
        window.removeEventListener("focus", this.handleFocus);
        window.removeEventListener("blur", this.handleBlur);
        if (this.tickInterval !== null) {
            window.clearInterval(this.tickInterval);
            this.tickInterval = null;
        }
    }

    private updateDisplay(): void {
        if (!this.timerEl) return;
        const sec = this.getCurrentCardSeconds();
        const mm = String(Math.floor(sec / 60)).padStart(2, "0");
        const ss = String(sec % 60).padStart(2, "0");
        this.timerEl.setText(sec >= MAX_CARD_SEC ? "10:00+" : `${mm}:${ss}`);

        if (sec >= WARN_THRESHOLD_SEC) {
            this.timerEl.addClass("sr-card-timer-warn");
        } else {
            this.timerEl.removeClass("sr-card-timer-warn");
        }
    }
}