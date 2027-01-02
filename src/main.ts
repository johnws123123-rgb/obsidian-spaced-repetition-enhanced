import { DailyStudyTimeRecord, StudyTimeHistoryMap, StudyTimerManager } from "src/StudyTimerManager";
import * as fs from "fs";
import * as path from "path";
import { FileSystemAdapter, Notice, Plugin } from "obsidian";

import { CommandManager } from "src/command-manager";
import { DataManager } from "src/data/data-manager";
import { DebugLoggerInstance } from "src/data/debug-logger";
import { PluginDataError, PluginDataManager } from "src/data/plugin-data-manager";
import { SRSettings } from "src/data/settings";
import { SettingsManager } from "src/data/settings-manager";
import { LocaleManagerInstance } from "src/lang/locale-manager";
import { NextNoteReviewHandler } from "src/note/next-note-review-handler";
import { NoteReviewQueue } from "src/note/note-review-queue";
import { ReminderManager } from "src/scheduling/reminder-manager";
import { REVIEW_QUEUE_VIEW_TYPE } from "src/ui/obsidian-ui-components/item-views/review-queue-list-view";
import { UIManager } from "src/ui/ui-manager";
import { TextDirection } from "src/utils/strings";
import transcribeScriptContent from "../transcribe.py";

export default class SRPlugin extends Plugin {
    private _uiManager: UIManager | null = null;
    private _dataManager: DataManager | null = null;

    private _nextNoteReviewHandler: NextNoteReviewHandler | null = null;
    private _commandManager: CommandManager | null = null;
    private _reminderManager: ReminderManager | null = null;
    public isInitialized: boolean = false;
    public studyTimerManager!: StudyTimerManager;
    private _isCoreLoaded: boolean = false;
    private _coreLoadPromise: Promise<void> | null = null;
    private _noteReviewQueue: NoteReviewQueue | null = null;

    private ensureTranscribeScript(): void {
        try {
            const adapter = this.app.vault.adapter;
            if (!(adapter instanceof FileSystemAdapter) || !this.manifest.dir) {
                return;
            }
            const pluginDir = path.join(adapter.getBasePath(), this.manifest.dir);
            const scriptPath = path.join(pluginDir, "transcribe.py");

            if (!fs.existsSync(scriptPath)) {
                fs.writeFileSync(scriptPath, transcribeScriptContent, "utf8");
            }
        } catch (error) {
            console.warn("SRPlugin: Failed to auto-create transcribe.py", error);
        }
    }

    public async ensureCoreLoaded(): Promise<void> {
        if (this._isCoreLoaded) return;
        if (this._coreLoadPromise) {
            await this._coreLoadPromise;
            return;
        }
        this._coreLoadPromise = (async () => {
            const notice = new Notice("⏳ 正在掃描筆記庫與計算排程...", 0);
            try {
                const queue = this._noteReviewQueue ?? new NoteReviewQueue();
                await this.dataManager.initOSRCore(queue, async () => {
                    await this.onOsrVaultDataChanged();
                });
                this._isCoreLoaded = true;
            } finally {
                notice.hide();
                this._coreLoadPromise = null;
            }
        })();
        await this._coreLoadPromise;
    }

        async onExternalSettingsChange(): Promise<void> {
        try {
            const pdm = (this as any).dataManager?.pluginDataManager || (this as any)._dataManager?.pluginDataManager;
            if (!pdm || !pdm.isLoaded) return;
            await pdm.mergeExternalChanges();
            if (this.studyTimerManager) {
                this.studyTimerManager.syncHistoryFromDisk(pdm.pluginData.studyTimeHistory);
            }
            this.app.workspace.trigger("sr-enhanced:external-data-merged");
        } catch (error) {
            console.warn("SRPlugin: Failed to merge external settings change", error);
        }
    }

    async onload(): Promise<void> {
        try {
            this.ensureTranscribeScript();

                        const pluginDataManager = new PluginDataManager(this);
            await pluginDataManager.loadData();
            this.studyTimerManager = new StudyTimerManager(
                pluginDataManager.pluginData.studyTimeHistory,
                pluginDataManager.pluginData.dailyStudyTime,
                async (history: StudyTimeHistoryMap, todayRecord: DailyStudyTimeRecord) => {
                    pluginDataManager.pluginData.studyTimeHistory = history;
                    pluginDataManager.pluginData.dailyStudyTime = todayRecord;
                    await pluginDataManager.savePluginData();
                }
            );

            const settingsManager = new SettingsManager(
                pluginDataManager.pluginData.settings,
                async (settings: SRSettings) => {
                    await pluginDataManager.writeSettings(settings);
                },
            );

            this.dataManager = new DataManager(this, pluginDataManager, settingsManager);
            const uiManager = new UIManager(this, settingsManager);
            this.uiManager = uiManager;
            this.commandManager = new CommandManager(this, settingsManager, uiManager);

            this.app.workspace.onLayoutReady(async () => {
                this.dataManager.loadData();

                if (settingsManager.settings.preferredLocale !== "-") {
                    LocaleManagerInstance.getInstance().currentLocale =
                        settingsManager.settings.preferredLocale;
                }

                this._noteReviewQueue = new NoteReviewQueue();
                this._nextNoteReviewHandler = new NextNoteReviewHandler(
                    this.app,
                    settingsManager.settings,
                    this._noteReviewQueue,
                );

                // 開機時跳過耗時的全庫掃描，改為點擊 SR 圖示或開啟牌組時才載入
                await this.uiManager.onLayoutReady();
                this.commandManager.onLayoutReady();
                this._reminderManager = new ReminderManager(this, this.uiManager, this.dataManager);

                this.isInitialized = true;
                this._reminderManager.restartReviewReminders();
            });
        } catch (error) {
            if (error instanceof PluginDataError || error instanceof Error) {
                console.warn("SRPlugin: Error in onLoad", error.message);
                DebugLoggerInstance.getInstance().log(
                    "SRPlugin: Error in onLoad: " + error.message,
                    "error",
                );
            } else {
                console.warn("SRPlugin: Error in onLoad");
                DebugLoggerInstance.getInstance().log("SRPlugin: Error in onLoad", "error");
            }
        }
    }

    get reminderManager(): ReminderManager {
        if (this._reminderManager === null) throw new Error("Reminder manager not initialized!!!");
        return this._reminderManager;
    }

    get uiManager(): UIManager {
        if (this._uiManager === null) throw new Error("UI manager not initialized!!!");
        return this._uiManager;
    }

    set uiManager(uiManager: UIManager) {
        this._uiManager = uiManager;
    }

    get nextNoteReviewHandler(): NextNoteReviewHandler {
        if (this._nextNoteReviewHandler === null)
            throw new Error("Next note review handler not initialized!!!");
        return this._nextNoteReviewHandler;
    }

    get commandManager(): CommandManager {
        if (this._commandManager === null) throw new Error("Command manager not initialized!!!");
        return this._commandManager;
    }

    set commandManager(commandManager: CommandManager) {
        this._commandManager = commandManager;
    }

    isUiManagerLoaded(): boolean {
        return this._uiManager !== null;
    }

    get dataManager(): DataManager {
        if (this._dataManager === null) throw new Error("Data manager not initialized!!!");
        return this._dataManager;
    }

    set dataManager(dataManager: DataManager) {
        this._dataManager = dataManager;
    }

    isDataManagerLoaded(): boolean {
        return this._dataManager !== null;
    }

    onunload(): void {
        if (this.studyTimerManager) this.studyTimerManager.stopTick();
        this.reminderManager.stopReviewReminders();
        this.app.workspace.getLeavesOfType(REVIEW_QUEUE_VIEW_TYPE).forEach((leaf) => leaf.detach());
        this.uiManager.destroy();
        this.commandManager.onunload();
    }

    public addCustomHotkeys() {
        this.commandManager.addCustomHotkeys();
    }

    public removeCustomHotkeys() {
        this.commandManager.removeCustomHotkeys();
    }

    public getObsidianRtlSetting(): TextDirection {
        return activeDocument.body.hasClass("mod-rtl") ? TextDirection.Rtl : TextDirection.Ltr;
    }

    private async onOsrVaultDataChanged() {
        await this.uiManager.updateStatusBar();
        if (this.dataManager.data.settings.enableNoteReviewPaneOnStartup) {
            this.uiManager.sidebarManager.redraw();
        }
    }
}
