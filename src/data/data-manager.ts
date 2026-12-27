import { Notice, TFile } from "obsidian";

import { OsrCore } from "src/data/core";
import { DataStore, StorageType } from "src/data/data-store/base/data-store";
import { DataStoreAlgorithm } from "src/data/data-store/base/data-store-algorithm";
import { NoteDataFileModifier } from "src/data/data-store/notes-data-store/note-data-file-modifier";
import { NoteDataStoreAlgorithmOsr } from "src/data/data-store/notes-data-store/note-data-store-algorithm-osr";
import { NotesDataStore } from "src/data/data-store/notes-data-store/notes-data-store";
import { QuestionPostponementList } from "src/data/data-structures/card/questions/question-postponement-list";
import { TopicPath } from "src/data/data-structures/deck/topic-path";
import { ISRNoteTFile, SRNoteTFile } from "src/data/data-structures/file/note-file";
import { PluginData } from "src/data/plugin-data";
import { PluginDataManager } from "src/data/plugin-data-manager";
import { SettingsUtil, SRSettings } from "src/data/settings";
import { SettingsManager } from "src/data/settings-manager";
import { t } from "src/lang/helpers";
import SRPlugin from "src/main";
import { Note } from "src/note/note";
import { NoteFileLoader } from "src/note/note-file-loader";
import { NoteReviewQueue } from "src/note/note-review-queue";
import { SRAlgorithmType } from "src/scheduling/algorithms/base/isr-algorithm";
import { ReviewResponse } from "src/scheduling/algorithms/base/repetition-item";
import { SRAlgorithm } from "src/scheduling/algorithms/base/sr-algorithm";
import { SrsAlgorithmFsrs } from "src/scheduling/algorithms/fsrs/sr-algorithm-fsrs";
import { ObsidianVaultNoteLinkInfoFinder } from "src/scheduling/algorithms/osr/obsidian-vault-notelink-info-finder";
import { SRAlgorithmOsr } from "src/scheduling/algorithms/osr/srs-algorithm-osr";

export class DataManager {
    private plugin: SRPlugin;
    public pluginDataManager: PluginDataManager;
    public settingsManager: SettingsManager;
    private _osrCore: OsrCore | null = null;
    private _syncLock = false;

    constructor(
        plugin: SRPlugin,
        pluginDataManager: PluginDataManager,
        settingsManager: SettingsManager,
    ) {
        this.plugin = plugin;
        this.pluginDataManager = pluginDataManager;
        this.settingsManager = settingsManager;
    }

    isDataLoaded(): boolean {
        return this.pluginDataManager.isLoaded;
    }

    isOsrCoreLoaded(): boolean {
        return this._osrCore !== null;
    }

    get data(): PluginData {
        return this.pluginDataManager.pluginData;
    }

    set data(data: PluginData) {
        this.pluginDataManager.pluginData = data;
    }

    get osrCore(): OsrCore {
        if (this._osrCore === null) throw new Error("SR plugin or OSR core not initialized!!!");
        return this._osrCore;
    }

    set osrCore(osrCore: OsrCore) {
        this._osrCore = osrCore;
    }

    get syncLock(): boolean {
        return this._syncLock;
    }

    loadData(): void {
        this.setupDataStoreAndAlgorithmInstances(this.settingsManager.settings);
    }

    async initOSRCore(
        noteReviewQueue: NoteReviewQueue,
        onOsrVaultDataChanged: () => Promise<void>,
    ): Promise<void> {
        const questionPostponementList: QuestionPostponementList = new QuestionPostponementList(
            this.pluginDataManager,
            this.settingsManager.settings,
            this.pluginDataManager.pluginData.buryList,
        );
        await questionPostponementList.clearIfNewDay(this.pluginDataManager.pluginData);

        this.osrCore = new OsrCore(
            questionPostponementList,
            new ObsidianVaultNoteLinkInfoFinder(this.plugin.app.metadataCache),
            this.settingsManager.settings,
            onOsrVaultDataChanged,
            noteReviewQueue,
            this.plugin.getObsidianRtlSetting(),
        );
    }

    async loadVault(): Promise<void> {
        if (this._syncLock) {
            return;
        }
        this._syncLock = true;

        try {
            this.osrCore.loadInitialStateOfCore();

            const settings = this.settingsManager.settings;
            const targetTags = [...settings.flashcardTags, ...settings.tagsToReview].map((tag) =>
                tag.toLowerCase(),
            );

            const notes: TFile[] = this.plugin.app.vault.getMarkdownFiles();
            for (const noteFile of notes) {
                if (SettingsUtil.isPathInFoldersToIgnore(settings, noteFile.path)) continue;

                if (!settings.convertFoldersToDecks) {
                    const cache = this.plugin.app.metadataCache.getFileCache(noteFile);
                    const fileTags: string[] = [];
                    if (cache?.tags) {
                        for (const tObj of cache.tags) fileTags.push(tObj.tag.toLowerCase());
                    }
                    const fmTags = cache?.frontmatter?.tags;
                    if (Array.isArray(fmTags)) {
                        for (const ft of fmTags) {
                            if (typeof ft === "string") {
                                fileTags.push((ft.startsWith("#") ? ft : `#${ft}`).toLowerCase());
                            }
                        }
                    } else if (typeof fmTags === "string") {
                        for (const ft of fmTags.split(/[,\s]+/)) {
                            if (ft) {
                                fileTags.push((ft.startsWith("#") ? ft : `#${ft}`).toLowerCase());
                            }
                        }
                    }

                    const hasRelevantTag = fileTags.some((ft) =>
                        targetTags.some((target) => ft === target || ft.startsWith(target + "/")),
                    );
                    if (!hasRelevantTag) continue;
                }

                                const rawText = await this.plugin.app.vault.cachedRead(noteFile);
                const mightHaveCards =
                    rawText.includes("::") ||
                    rawText.includes("?") ||
                    rawText.includes("|") ||
                    rawText.includes("<!--SR:") ||
                    targetTags.some((tag) => rawText.toLowerCase().includes(tag));
                if (!mightHaveCards) continue;

                const file: SRNoteTFile = this.createSRNoteTFile(noteFile);
                await this.osrCore.processFile(file);
            }

            await this.osrCore.finalizeLoad();
        } finally {
            this._syncLock = false;
        }
    }

    createSRNoteTFile(note: TFile): SRNoteTFile {
        return new SRNoteTFile(
            this.plugin.app.vault,
            this.plugin.app.metadataCache,
            this.plugin.app.fileManager,
            note,
        );
    }

    setupDataStoreAndAlgorithmInstances(settings: SRSettings) {
        switch (settings.dataStore) {
            case StorageType.NOTES:
                DataStore.instance = new NotesDataStore(
                    settings,
                    new NoteDataFileModifier(this.plugin),
                );
                DataStoreAlgorithm.instance = new NoteDataStoreAlgorithmOsr(settings);
                break;
        }

        SRAlgorithm.instance =
            settings.algorithm === SRAlgorithmType.FSRS
                ? new SrsAlgorithmFsrs(settings)
                : new SRAlgorithmOsr(settings);
    }

        private _isVaultDirty: boolean = true;
    private _vaultWatcherRegistered: boolean = false;

    private registerVaultWatcher(): void {
        if (this._vaultWatcherRegistered) return;
        this._vaultWatcherRegistered = true;
        const markDirty = (file: any) => {
            if (!file || file.extension === "md") {
                this._isVaultDirty = true;
            }
        };
        this.plugin.registerEvent(this.plugin.app.vault.on("modify", markDirty));
        this.plugin.registerEvent(this.plugin.app.vault.on("create", markDirty));
        this.plugin.registerEvent(this.plugin.app.vault.on("delete", markDirty));
        this.plugin.registerEvent(this.plugin.app.vault.on("rename", markDirty));
    }

    async sync(): Promise<void> {
        if (this.osrCore === null) throw new Error("OSR app core not initialized!!!");
        if (this.syncLock) {
            return;
        }
        this.registerVaultWatcher();

        if (!this._isVaultDirty) {
            return;
        }

        const now = window.moment(Date.now());
        this.osrCore.defaultTextDirection = this.plugin.getObsidianRtlSetting();

        await this.loadVault();
        this._isVaultDirty = false;

        if (this.settingsManager.settings.showSchedulingDebugMessages) {
            console.log(`SR: ${t("DECKS")}`, this.osrCore.reviewableDeckTree);
            console.log(
                "SR: " +
                    t("SYNC_TIME_TAKEN", {
                        t: Date.now() - now.valueOf(),
                    }),
            );
        }
    }

    async loadNote(noteFile: TFile): Promise<Note | null> {
        const loader: NoteFileLoader = new NoteFileLoader(this.settingsManager.settings);
        const srFile: ISRNoteTFile = this.createSRNoteTFile(noteFile);
        const folderTopicPath: TopicPath = TopicPath.getFolderPathFromFilename(
            srFile,
            this.settingsManager.settings,
        );

        const note: Note | null = await loader.load(
            this.createSRNoteTFile(noteFile),
            this.plugin.getObsidianRtlSetting(),
            folderTopicPath,
        );
        if (note && note.hasChanged) {
            await note.writeNoteFile(this.settingsManager.settings);
        }
        return note;
    }

    async unsuspendCardsInNote(noteFile: TFile): Promise<number> {
        const note: Note | null = await this.loadNote(noteFile);
        if (note === null) throw new Error(`Could not load note: ${noteFile.path}`);

        const unsuspendedCount: number = note.unsuspendAllCards();
        if (unsuspendedCount > 0) {
            await note.writeNoteFile(this.settingsManager.settings);
            await this.sync();
        }
        return unsuspendedCount;
    }

    async saveNoteReviewResponse(note: TFile, response: ReviewResponse): Promise<void> {
        if (this.osrCore === null) throw new Error("OSR app core not initialized!!!");
        if (this.plugin.nextNoteReviewHandler === null)
            throw new Error("Next note review handler not initialized!!!");

        const noteSrTFile: ISRNoteTFile = this.createSRNoteTFile(note);

        if (SettingsUtil.isPathInFoldersToIgnore(this.settingsManager.settings, note.path)) {
            new Notice(t("NOTE_IN_IGNORED_FOLDER"));
            return;
        }

        const tags = noteSrTFile.getAllTagsFromCache();
        if (!SettingsUtil.isAnyTagANoteReviewTag(this.settingsManager.settings, tags)) {
            new Notice(t("PLEASE_TAG_NOTE"));
            return;
        }

        await this.osrCore.saveNoteReviewResponse(
            noteSrTFile,
            response,
            this.settingsManager.settings,
        );

        new Notice(t("RESPONSE_RECEIVED"));

        if (this.settingsManager.settings.autoNextNote) {
            await this.plugin.nextNoteReviewHandler.autoReviewNextNote();
        }
    }

    async savePluginData(): Promise<void> {
        try {
            await this.pluginDataManager.savePluginData();
        } catch (error) {
            console.warn("DataManager: Error saving plugin data", error);
        }
    }
}

