import "src/ui/obsidian-ui-components/item-views/tab-view.css";
import { ItemView, Platform, WorkspaceLeaf } from "obsidian";

import { SR_TAB_VIEW } from "src/data/constants";
import { SRSettings } from "src/data/settings";
import SRPlugin from "src/main";
import ContentManager from "src/ui/obsidian-ui-components/content-container/content-manager";
import { ReviewQueueLoader } from "src/ui/review-queue-loader";
import EmulatedPlatform from "src/utils/platform-detector";

export class SRTabView extends ItemView {
    private reviewQueueLoader: ReviewQueueLoader | null = null;
    private contentManager: ContentManager | null = null;

    private plugin: SRPlugin | null = null;
    private viewContainerEl: HTMLElement | null = null;
    private viewContentEl: HTMLElement | null = null;
    private settings: SRSettings | null = null;

    constructor(
        leaf: WorkspaceLeaf,
        plugin: SRPlugin,
        settings: SRSettings,
        reviewQueueLoader: ReviewQueueLoader | null,
    ) {
        super(leaf);

        if (!plugin.isDataManagerLoaded()) {
            this.leaf.detach();
            return;
        }

        this.plugin = plugin;
        this.navigation = false;
        this.settings = settings;
        this.reviewQueueLoader = reviewQueueLoader;

        const viewContent = this.containerEl.getElementsByClassName("view-content");

        if (viewContent.length === 0) return;

        this.viewContainerEl = viewContent[0] as HTMLElement;
        this.viewContainerEl.addClass("sr-tab-view");
        this.viewContainerEl.addClass("sr-view");

        this.viewContentEl = this.viewContainerEl.createDiv("sr-tab-view-content");
        const isMobile: boolean = Platform.isMobile || EmulatedPlatform().isMobile;
        const heightPercent: number = isMobile
            ? this.settings.flashcardHeightPercentageMobile
            : this.settings.flashcardHeightPercentage;

        const widthPercent: number = isMobile
            ? this.settings.flashcardWidthPercentageMobile
            : this.settings.flashcardWidthPercentage;

        this.setSize(widthPercent, heightPercent);

        if (heightPercent < 100 || widthPercent < 100) {
            this.viewContentEl.addClass("sr-center-view");
        }
    }

    getViewType() {
        return SR_TAB_VIEW;
    }

    getIcon() {
        return "SpacedRepIcon";
    }

    getDisplayText() {
        const singleNote = (
            this.reviewQueueLoader as unknown as { singleNote?: { basename?: string } }
        )?.singleNote;
        if (singleNote?.basename) {
            return `SR: ${singleNote.basename}`;
        }
        return "Spaced Repetition";
    }

    async onOpen() {
        if (
            this.viewContainerEl === null ||
            this.viewContentEl === null ||
            this.reviewQueueLoader === null
        )
            return;

        if (activeDocument.body.classList.contains("is-mobile")) {
            const mobileNavbar = activeDocument.getElementsByClassName("mobile-navbar")[0];
            if (mobileNavbar) {
                (mobileNavbar as HTMLElement).setCssProps({ position: "relative" });
            }
        }

        if (
            activeDocument.body.classList.contains("is-phone") &&
            activeDocument.body.classList.contains("is-floating-nav")
        ) {
            activeDocument.body.style.setProperty(
                "--view-bottom-fade-mask",
                "linear-gradient(to top, rgba(0, 0, 0, 0.5) 0%, #000000 calc(16px - 0px))",
            );
        }

        if (this.settings === null || this.plugin === null) {
            this.leaf.detach();
            return;
        }

        (this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();

        this.contentManager = new ContentManager(
            this.app,
            this.plugin,
            this.reviewQueueLoader,
            this.settings,
            this.viewContentEl,
        );
        if (this.plugin.uiManager === null) throw new Error("UI manager not initialized!!!");
        this.plugin.uiManager.setContentManager(this.contentManager);

        await this.contentManager.open();
    }

    // eslint-disable-next-line @typescript-eslint/require-await
    async onClose() {
        if (activeDocument.body.classList.contains("is-mobile")) {
            const mobileNavbar = activeDocument.getElementsByClassName("mobile-navbar")[0];
            if (mobileNavbar) {
                (mobileNavbar as HTMLElement).setCssProps({ position: "unset" });
            }
        }

        if (
            activeDocument.body.classList.contains("is-phone") &&
            activeDocument.body.classList.contains("is-floating-nav")
        ) {
            activeDocument.body.style.setProperty(
                "--view-bottom-fade-mask",
                "linear-gradient(to top, rgba(0, 0, 0, 0.5) 0%, #000000 calc(34px - 0px + 12px))",
            );
        }

        if (this.contentManager) this.contentManager.close();
    }

    private setSize(widthPercent: number, heightPercent: number) {
        if (!this.viewContentEl) return;
        this.viewContentEl.setCssProps({
            width: widthPercent + "%",
            "max-width": widthPercent + "%",
            height: heightPercent + "%",
            "max-height": heightPercent + "%",
        });
    }
}
