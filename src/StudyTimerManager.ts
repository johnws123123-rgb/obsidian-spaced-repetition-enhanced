export interface DailyStudyTimeRecord {
    logicalDate: string;
    deckSeconds: Record<string, number>;
    continuousSeconds: number;
    nextMilestoneSeconds: number;
    lastActiveTimestamp: number;
}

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
    private record: DailyStudyTimeRecord;
    private saveCallback: (record: DailyStudyTimeRecord) => Promise<void>;
    private cardStartMs: number | null = null;
    private accumulatedCardMs = 0;
    private tickInterval: number | null = null;
    private timerEl: HTMLElement | null = null;

    constructor(
        savedRecord: DailyStudyTimeRecord | undefined,
        saveCallback: (record: DailyStudyTimeRecord) => Promise<void>
    ) {
        this.saveCallback = saveCallback;
        this.record = this.normalizeRecord(savedRecord);
    }

    public static getLogicalDateKey(nowMs: number = Date.now()): string {
        const shifted = new Date(nowMs - LOGICAL_DAY_OFFSET_HOURS * 3600 * 1000);
        const y = shifted.getFullYear();
        const m = String(shifted.getMonth() + 1).padStart(2, "0");
        const d = String(shifted.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }

    private normalizeRecord(saved?: DailyStudyTimeRecord): DailyStudyTimeRecord {
        const now = Date.now();
        const todayKey = StudyTimerManager.getLogicalDateKey(now);
        if (!saved || saved.logicalDate !== todayKey) {
            return {
                logicalDate: todayKey,
                deckSeconds: {},
                continuousSeconds: 0,
                nextMilestoneSeconds: MILESTONE_STEP_SEC,
                lastActiveTimestamp: now,
            };
        }
        if (now - saved.lastActiveTimestamp >= IDLE_RESET_MS) {
            saved.continuousSeconds = 0;
            saved.nextMilestoneSeconds = MILESTONE_STEP_SEC;
        }
        return saved;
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
        this.record = this.normalizeRecord(this.record);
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

    public async commitCard(deckName: string): Promise<boolean> {
        this.stopTick();
        const now = Date.now();
        this.record = this.normalizeRecord(this.record);
        const elapsedSec = this.getCurrentCardSeconds();
        const cleanDeck = deckName || "Default";

        this.record.deckSeconds[cleanDeck] = (this.record.deckSeconds[cleanDeck] || 0) + elapsedSec;
        this.record.continuousSeconds += elapsedSec;
        this.record.lastActiveTimestamp = now;

        let hitMilestone = false;
        if (this.record.continuousSeconds >= this.record.nextMilestoneSeconds) {
            hitMilestone = true;
            while (this.record.nextMilestoneSeconds <= this.record.continuousSeconds) {
                this.record.nextMilestoneSeconds += MILESTONE_STEP_SEC;
            }
        }

        await this.saveCallback(this.record);
        return hitMilestone;
    }

    public renderMilestoneScreen(containerEl: HTMLElement, onContinue: () => void): void {
        containerEl.empty();
        const wrapper = containerEl.createDiv({ cls: "sr-milestone-container" });
        const mins = Math.floor(this.record.continuousSeconds / 60);
        wrapper.createEl("h2", { text: `你已連續學習 ${mins} 分鐘` });

        const prompt = HEALTH_PROMPTS[Math.floor(Math.random() * HEALTH_PROMPTS.length)];
        wrapper.createEl("p", { text: prompt, cls: "sr-milestone-prompt" });

        const statsBox = wrapper.createDiv({ cls: "sr-milestone-stats" });
        statsBox.createEl("h4", { text: "今日各 Deck 累計專注時間：" });
        const list = statsBox.createEl("ul");
        let totalTodaySec = 0;

        for (const [deck, sec] of Object.entries(this.record.deckSeconds)) {
            totalTodaySec += sec;
            const dMins = Math.floor(sec / 60);
            list.createEl("li", { text: `${deck}：${dMins} 分鐘` });
        }

        statsBox.createEl("p", {
            text: `今日總計：${Math.floor(totalTodaySec / 60)} 分鐘`,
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