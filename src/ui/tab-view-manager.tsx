import { PaneType, WorkspaceLeaf } from "obsidian";

import { SR_TAB_VIEW } from "src/data/constants";
import { SettingsManager } from "src/data/settings-manager";
import SRPlugin from "src/main";
import { SRTabView } from "src/ui/obsidian-ui-components/item-views/sr-tab-view";
import { ReviewQueueLoader } from "src/ui/review-queue-loader";
import { TabViewType } from "src/utils/types";

export default class TabViewManager {
    private plugin: SRPlugin;
    private settingsManager: SettingsManager;
    private reviewQueueLoader: ReviewQueueLoader | null = null;

    private tabViewTypes: TabViewType[] = [
        {
            type: SR_TAB_VIEW,
            viewCreator: (leaf) => {
                return new SRTabView(
                    leaf,
                    this.plugin,
                    this.settingsManager.settings,
                    this.reviewQueueLoader,
                );
            },
        },
    ];

    constructor(plugin: SRPlugin, settingsManager: SettingsManager) {
        this.settingsManager = settingsManager;
        this.plugin = plugin;
    }

    public async openSRTabView(reviewQueueLoader: ReviewQueueLoader) {
        this.reviewQueueLoader = reviewQueueLoader;

        await this.openTabView(SR_TAB_VIEW, true);
    }

    public closeAllTabViews() {
        this.forEachTabViewType((viewType) => {
            this.plugin.app.workspace
                .getLeavesOfType(viewType.type)
                .forEach((leaf: WorkspaceLeaf) => leaf.detach());
        });
    }

    public forEachTabViewType(callback: (type: TabViewType) => void) {
        this.tabViewTypes.forEach((type) => callback(type));
    }

    public registerAllTabViews() {
        this.forEachTabViewType((viewType) =>
            this.plugin.registerView(viewType.type, viewType.viewCreator),
        );
    }

    public async openTabView(type: string, newLeaf?: PaneType | boolean) {
        const { workspace } = this.plugin.app;

        let leaf: WorkspaceLeaf | null;
        const leaves = workspace.getLeavesOfType(type);

        if (!newLeaf && leaves.length > 0) {
            leaf = leaves[0];
        } else {
            leaf = workspace.getLeaf(newLeaf === true ? "tab" : newLeaf);
            if (leaf !== null && leaf !== undefined) {
                await leaf.setViewState({ type: type, active: true });
            }
        }

        if (leaf !== null && leaf !== undefined) {
            await workspace.revealLeaf(leaf);
        }
    }
}
