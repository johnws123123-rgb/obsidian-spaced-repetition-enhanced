import { DEFAULT_DATA, ISerializedScheduleData, PluginData } from "src/data/plugin-data";
import { DEFAULT_SETTINGS, SRSettings, upgradeSettings } from "src/data/settings";
import SRPlugin from "src/main";
import { setDebugParser } from "src/parser";

export class PluginDataError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "PluginDataError";
    }
}

export class PluginDataManager {
    private plugin: SRPlugin;
    private _pluginData: PluginData | null = null;
    private saveQueue: Promise<void> = Promise.resolve();

    constructor(plugin: SRPlugin) {
        this.plugin = plugin;
    }

    get isLoaded(): boolean {
        return this.pluginData !== null;
    }

    get pluginData(): PluginData {
        if (this._pluginData === null)
            throw new PluginDataError(
                "Cant access the plugin data, as the plugin data is not yet loaded!!",
            );
        return this._pluginData;
    }

    set pluginData(pluginData: PluginData) {
        this._pluginData = pluginData;
    }

    async loadData(): Promise<void> {
        const loadedData: PluginData = (await this.plugin.loadData()) as PluginData;
        if (loadedData?.settings) upgradeSettings(loadedData.settings);
        this._pluginData = Object.assign({}, DEFAULT_DATA, loadedData);
        this._pluginData.settings = Object.assign({}, DEFAULT_SETTINGS, this._pluginData.settings);
        if (!this._pluginData.reviewHeatmap) this._pluginData.reviewHeatmap = {};
        if (!this._pluginData.studyTimeHistory) this._pluginData.studyTimeHistory = {};

        setDebugParser(this._pluginData.settings.showParserDebugMessages);
        try {
            const rawLogs = window.localStorage.getItem("sr-review-logs");
            const localLogs: Record<string, number> = rawLogs ? JSON.parse(rawLogs) : {};
            let needSave = false;
            for (const [d, cnt] of Object.entries(this._pluginData.reviewHeatmap || {})) {
                if (Number(cnt) > Number(localLogs[d] || 0)) localLogs[d] = Number(cnt);
            }
            for (const [d, cnt] of Object.entries(localLogs)) {
                if (Number(cnt) > Number(this._pluginData.reviewHeatmap?.[d] || 0)) {
                    this._pluginData.reviewHeatmap![d] = Number(cnt);
                    needSave = true;
                }
            }
            window.localStorage.setItem("sr-review-logs", JSON.stringify(localLogs));
            if (needSave) void this.savePluginData();
        } catch (e) {}
    }

    private mergeData(diskData: Partial<PluginData>, memData: PluginData): PluginData {
        const mergedHeatmap: Record<string, number> = { ...(diskData.reviewHeatmap || {}) };
        for (const [date, count] of Object.entries(memData.reviewHeatmap || {})) {
            mergedHeatmap[date] = Math.max(Number(mergedHeatmap[date] || 0), Number(count || 0));
        }

        const mergedTime: Record<string, any> = { ...(diskData.studyTimeHistory || {}) };
        for (const [date, memEntry] of Object.entries(memData.studyTimeHistory || {}) as [string, any][]) {
            const diskEntry = mergedTime[date];
            if (!diskEntry) {
                mergedTime[date] = memEntry;
                continue;
            }
            const mergedDeckSec: Record<string, number> = { ...(diskEntry.deckSeconds || {}) };
            for (const [deck, sec] of Object.entries(memEntry.deckSeconds || {})) {
                mergedDeckSec[deck] = Math.max(Number(mergedDeckSec[deck] || 0), Number(sec || 0));
            }
            const mergedWeightedSec: Record<string, number> = { ...(diskEntry.weightedDeckSeconds || {}) };
            for (const [deck, sec] of Object.entries(memEntry.weightedDeckSeconds || {})) {
                mergedWeightedSec[deck] = Math.max(Number(mergedWeightedSec[deck] || 0), Number(sec || 0));
            }

            mergedTime[date] = {
                ...diskEntry,
                ...memEntry,
                deckSeconds: mergedDeckSec,
                weightedDeckSeconds: mergedWeightedSec,
                totalWeightedSeconds: Math.max(
                    Number(diskEntry.totalWeightedSeconds || 0),
                    Number(memEntry.totalWeightedSeconds || 0),
                ),
                continuousSeconds: Math.max(
                    Number(diskEntry.continuousSeconds || 0),
                    Number(memEntry.continuousSeconds || 0),
                ),
                lastActiveTimestamp: Math.max(
                    Number(diskEntry.lastActiveTimestamp || 0),
                    Number(memEntry.lastActiveTimestamp || 0),
                ),
            };
        }

        const diskSched = diskData.scheduleData || DEFAULT_DATA.scheduleData;
        const memSched = memData.scheduleData || DEFAULT_DATA.scheduleData;
        const getCardTime = (card: any): number => {
            const val = card?.scheduleData?.lastReview ?? card?.scheduleData?.due ?? 0;
            if (typeof val === "number") return val;
            const parsed = Date.parse(String(val));
            return Number.isNaN(parsed) ? 0 : parsed;
        };

        const mergedCardSchedules: Record<string, any[]> = { ...(diskSched.cardSchedules || {}) };
        for (const [notePath, memCards] of Object.entries(memSched.cardSchedules || {})) {
            const diskCards = mergedCardSchedules[notePath];
            if (!Array.isArray(diskCards) || !Array.isArray(memCards)) {
                mergedCardSchedules[notePath] = memCards;
                continue;
            }
            const maxLen = Math.max(diskCards.length, memCards.length);
            const mergedArr: any[] = [];
            for (let i = 0; i < maxLen; i++) {
                const dCard = diskCards[i] || null;
                const mCard = memCards[i] || null;
                if (!dCard) { mergedArr[i] = mCard; continue; }
                if (!mCard) { mergedArr[i] = dCard; continue; }
                mergedArr[i] = getCardTime(mCard) >= getCardTime(dCard) ? mCard : dCard;
            }
            mergedCardSchedules[notePath] = mergedArr;
        }

        const mergedScheduleData: ISerializedScheduleData = {
            version: Math.max(diskSched.version || 1, memSched.version || 1),
            noteSchedules: {
                ...(diskSched.noteSchedules || {}),
                ...(memSched.noteSchedules || {}),
            },
            cardSchedules: mergedCardSchedules,
        };

        try {
            const rawLogs = window.localStorage.getItem("sr-review-logs");
            const localLogs: Record<string, number> = rawLogs ? JSON.parse(rawLogs) : {};
            let changed = false;
            for (const [d, cnt] of Object.entries(mergedHeatmap)) {
                const maxVal = Math.max(Number(localLogs[d] || 0), Number(cnt || 0));
                if (maxVal > Number(localLogs[d] || 0)) {
                    localLogs[d] = maxVal;
                    mergedHeatmap[d] = maxVal;
                    changed = true;
                }
            }
            if (changed) {
                window.localStorage.setItem("sr-review-logs", JSON.stringify(localLogs));
            }
        } catch (e) {
            console.warn("[SR-Enhanced] localStorage sync warning:", e);
        }

        if (!memData.reviewHeatmap) memData.reviewHeatmap = {};
        Object.assign(memData.reviewHeatmap, mergedHeatmap);

        if (!memData.studyTimeHistory) memData.studyTimeHistory = {};
        Object.assign(memData.studyTimeHistory, mergedTime);

        if (!memData.scheduleData) {
            memData.scheduleData = mergedScheduleData;
        } else {
            memData.scheduleData.version = mergedScheduleData.version;
            if (!memData.scheduleData.noteSchedules) memData.scheduleData.noteSchedules = {};
            Object.assign(memData.scheduleData.noteSchedules, mergedScheduleData.noteSchedules);
            if (!memData.scheduleData.cardSchedules) memData.scheduleData.cardSchedules = {};
            Object.assign(memData.scheduleData.cardSchedules, mergedScheduleData.cardSchedules);
        }

        const { scheduleData: _ds, reviewHeatmap: _dh, studyTimeHistory: _dt, settings: _dset, ...cleanDefault } = DEFAULT_DATA as any;
        const { scheduleData: _s, reviewHeatmap: _h, studyTimeHistory: _t, settings: _set, ...otherDisk } = diskData as any;
        const { scheduleData: _ms, reviewHeatmap: _mh, studyTimeHistory: _mt, settings: _mset, ...otherMem } = memData as any;
        Object.assign(memData, cleanDefault, otherDisk, otherMem);

        return memData;
    }

    async mergeExternalChanges(): Promise<void> {
        this.saveQueue = this.saveQueue.then(async () => {
            if (this._pluginData === null) return;
            const diskData = (await this.plugin.loadData()) as Partial<PluginData>;
            if (!diskData) return;
            this._pluginData = this.mergeData(diskData, this._pluginData);
        }).catch((err) => {
            console.error("[SR-Enhanced] mergeExternalChanges error:", err);
        });
        return this.saveQueue;
    }

    async savePluginData(): Promise<void> {
        if (this.pluginData === null)
            throw new PluginDataError("Cant save plugin data, as the data is not yet loaded!!");

        this.saveQueue = this.saveQueue.then(async () => {
            const diskData = (await this.plugin.loadData()) as Partial<PluginData>;
            if (diskData && this._pluginData) {
                this._pluginData = this.mergeData(diskData, this._pluginData);
            }
            await this.plugin.saveData(this._pluginData);
        }).catch((err) => {
            console.error("[SR-Enhanced] savePluginData error:", err);
        });
        return this.saveQueue;
    }

    public async writeSettings(settings: SRSettings): Promise<void> {
        if (this.pluginData === null)
            throw new PluginDataError(
                "Cant write settings, as the plugin data is not yet loaded!!",
            );
        this.pluginData.settings = settings;
        await this.savePluginData();
    }
}