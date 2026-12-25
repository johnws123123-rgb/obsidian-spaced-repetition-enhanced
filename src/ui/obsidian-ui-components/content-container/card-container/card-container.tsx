import "src/ui/obsidian-ui-components/content-container/card-container/card-container.css";
import moment from "moment";
import { App, Notice, Platform, TFile } from "obsidian";

import { CardType } from "src/data/data-structures/card/questions/question";
import { SRSettings } from "src/data/settings";
import { t } from "src/lang/helpers";
import type SRPlugin from "src/main";
import { RepItemScheduleInfo } from "src/scheduling/algorithms/base/rep-item-schedule-info";
import { ReviewResponse } from "src/scheduling/algorithms/base/repetition-item";
import { FlashcardReviewMode } from "src/scheduling/flashcard-review-sequencer";
import ContextSectionComponent from "src/ui/obsidian-ui-components/content-container/card-container/context-section/context-section";
import ResponseSectionComponent from "src/ui/obsidian-ui-components/content-container/card-container/response-section/response-section";
import CardToolbarComponent from "src/ui/obsidian-ui-components/content-container/card-container/toolbar/toolbar";
import {
    CardState,
    SessionData,
} from "src/ui/obsidian-ui-components/content-container/content-manager";
import { ConfirmationModal } from "src/ui/obsidian-ui-components/modals/confirmation-modal";
import { escapeHtml } from "src/utils/escape-html";
import EmulatedPlatform from "src/utils/platform-detector";
import { RenderMarkdownWrapper } from "src/utils/renderers";

export class CardContainer {
    private app: App;
    private plugin: SRPlugin;
    private cardState: CardState;

    private view: HTMLDivElement;

    private toolbar: CardToolbarComponent;
    private contextSection: ContextSectionComponent | null = null;

    private scrollWrapper: HTMLDivElement;
    private content: HTMLDivElement;
    private pendingClock: HTMLDivElement | null = null;
    private pendingResumeTimeout: number | null = null;

    private response: ResponseSectionComponent;

    private clozeInputs: NodeListOf<HTMLInputElement> | null = null;
    private clozeAnswers: NodeListOf<Element> | null = null;
    private nonClozeUserAnswer: string = "";

    private processReviewHandler: (response: ReviewResponse) => Promise<void>;
    private skipCardHandler: () => void;
    private suspendCardHandler: () => Promise<void>;
    private showAnswerHandler: () => void;
    private jumpToCardHandler: () => Promise<void>;

    constructor(
        app: App,
        plugin: SRPlugin,
        settings: SRSettings,
        parentEl: HTMLElement,
        deleteCurrentCard: () => void,
        backToDeckHandler: () => Promise<void>,
        editCardHandler: () => void,
        processReviewHandler: (response: ReviewResponse) => Promise<void>,
        skipCardHandler: () => void,
        suspendCardHandler: () => Promise<void>,
        showAnswerHandler: () => void,
        jumpToCurrentCardHandler: () => Promise<void>,
        displayCurrentCardInfoNoticeHandler: () => void,
        closeModal?: () => void,
    ) {
        this.app = app;
        this.plugin = plugin;
        this.cardState = CardState.Closed;
        this.processReviewHandler = processReviewHandler;
        this.skipCardHandler = skipCardHandler;
        this.suspendCardHandler = suspendCardHandler;
        this.showAnswerHandler = showAnswerHandler;
        this.jumpToCardHandler = jumpToCurrentCardHandler;

        this.view = parentEl.createDiv();
        this.view.addClasses(["sr-container", "sr-card-container", "sr-is-hidden"]);

        this.setCustomHotKeyState(settings.useCustomHotkeys);

        this.toolbar = new CardToolbarComponent(
            this.view,
            settings.showDeleteButtonInCardView,
            deleteCurrentCard,
            backToDeckHandler,
            editCardHandler,
            jumpToCurrentCardHandler,
            displayCurrentCardInfoNoticeHandler,
            this.skipCardHandler,
            this.suspendCardHandler,
            () => {
                new ConfirmationModal(
                    app,
                    t("DELETE_SCHEDULING_DATA_OF_CURRENT_CARD"),
                    t("CONFIRM_SCHEDULING_DATA_DELETION_OF_CURRENT_CARD"),
                    t("SCHEDULING_DATA_DELETION_IN_PROGRESS_OF_CURRENT_CARD"),
                    async () => {
                        await this.processReviewHandler(ReviewResponse.Reset);
                    },
                ).open();
            },
            closeModal,
        );

        this.scrollWrapper = this.view.createDiv();
        this.scrollWrapper.addClass("sr-scroll-wrapper");

        this.content = this.scrollWrapper.createDiv();
        this.content.addClass("sr-content");

        this.response = new ResponseSectionComponent(
            this.view,
            settings,
            this.showAnswerHandler,
            this.processReviewHandler,
        );
    }
    async openSession(sessionData: SessionData, settings: SRSettings) {
        if (!this.view.hasClass("sr-is-hidden")) {
            return;
        }

        await this.drawCardFront(sessionData, settings);

        this.view.removeClass("sr-is-hidden");
        activeDocument.addEventListener("keydown", this._keydownHandler);
    }

    closeSession() {
        if (this.view.hasClass("sr-is-hidden")) {
            return;
        }
        if (this.pendingResumeTimeout !== null) {
            window.clearTimeout(this.pendingResumeTimeout);
            this.pendingResumeTimeout = null;
        }
        this.cardState = CardState.Closed;
        activeDocument.removeEventListener("keydown", this._keydownHandler);
        this.view.addClass("sr-is-hidden");
    }

    blockKeyInput(block: boolean) {
        if (block) {
            activeDocument.addEventListener("keydown", this._keydownHandler);
        } else {
            activeDocument.removeEventListener("keydown", this._keydownHandler);
        }
    }

    public async drawCardFront(sessionData: SessionData, settings: SRSettings) {
        this.toolbar.setResetButtonDisabled(true);
        this.cardState = sessionData.cardData.currentCardState;

        this._updateInfoBar(sessionData, settings.flashcardCardOrder);

        await this.drawCardFrontContent(sessionData, settings);

        this.response.resetResponseButtons();

        this._setupClozeInputListeners();

        const isTableCard =
            sessionData.currentQuestion?.questionText?.original?.includes("|") ?? false;
        const isIOCard =
            sessionData.currentQuestion?.questionText?.original?.includes("<!--SR-IO:") ?? false;

        if (sessionData.currentQuestion.questionType === CardType.Cloze && !isTableCard) {
            const firstInput: HTMLInputElement | null =
                activeDocument.querySelector(".cloze-input");
            if (firstInput) {
                firstInput.focus();
            }
        } else if (!isIOCard && this.cardState === CardState.Front) {
            this.nonClozeUserAnswer = "";
            const inputContainer = this.content.createDiv({ cls: "sr-non-cloze-input-container" });
            inputContainer.setCssProps({
                "margin-top": "16px",
                width: "100%",
                display: "flex",
                "justify-content": "center",
            });
            const inputEl = inputContainer.createEl("input", {
                type: "text",
                cls: "sr-non-cloze-input",
                attr: { placeholder: "輸入答案後按 Enter 對答案..." },
            });
            inputEl.setCssProps({
                width: "85%",
                padding: "8px 12px",
                "border-radius": "6px",
                border: "1px solid var(--background-modifier-border)",
                background: "var(--background-secondary)",
                color: "var(--text-normal)",
                "font-size": "1em",
            });
            inputEl.addEventListener("input", () => {
                this.nonClozeUserAnswer = inputEl.value;
            });
            inputEl.addEventListener("keydown", (e: KeyboardEvent) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    inputEl.blur();
                    this.showAnswerHandler();
                }
            });
            setTimeout(() => inputEl.focus(), 50);
        }
    }

    private drawCardContext(sessionData: SessionData, settings: SRSettings, showAnswers = false) {
        if (settings.showContextInCards) {
            this.contextSection = new ContextSectionComponent(this.content);
            this.contextSection.updateCardContext(
                settings.showContextInCards,
                sessionData.currentQuestion,
                sessionData.currentNote,
                settings.clozePatterns,
                showAnswers,
            );
        }
    }

    private async drawCardFrontContent(sessionData: SessionData, settings: SRSettings) {
        this.content.empty();

        this.drawCardContext(sessionData, settings);

        const wrapper: RenderMarkdownWrapper = new RenderMarkdownWrapper(
            this.app,
            this.plugin,
            sessionData.currentNote.filePath,
        );

        await wrapper.renderMarkdownWrapper(
            sessionData.cardData.currentCard.front.trimStart(),
            this.content,
            sessionData.currentQuestion.questionText.textDirection,
        );
        this.content.scrollTop = 0;
    }

    public drawPendingState(nextPendingDueUnix: number): void {
        this.toolbar.setResetButtonDisabled(true);
        this.cardState = CardState.Front;
        this.content.empty();
        this.response.hideAllButtons();
        this.pendingClock = this.content.createDiv({
            cls: "sr-centered",
        });

        const updatePendingClock = () => {
            const startTime = moment();
            const endTime = moment(nextPendingDueUnix);
            const duration = moment.duration(endTime.diff(startTime));

            const hours = Math.floor(duration.asHours());
            const minutes = duration.minutes();
            const seconds = duration.seconds();

            const formatted = `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

            this.pendingClock?.setText(
                `Waiting for the next FSRS review step. Next card due in ${formatted} (HH:mm:ss).`,
            );
            this.pendingResumeTimeout = window.setTimeout(() => {
                updatePendingClock();
            }, 1000);
        };

        updatePendingClock();
    }
    private setCustomHotKeyState(state: boolean) {
        if (state) {
            if (!this.view.hasClass("sr-custom-hotkeys")) {
                this.view.addClass("sr-custom-hotkeys");
            }
        } else {
            if (this.view.hasClass("sr-custom-hotkeys")) {
                this.view.removeClass("sr-custom-hotkeys");
            }
        }
    }

    private _updateInfoBar(sessionData: SessionData, flashcardCardOrder: string) {
        if (sessionData.deckData.chosenDeck === null || sessionData.deckData.currentDeck === null)
            return;

        this.toolbar.updateInfo(
            sessionData.deckData.chosenDeck,
            sessionData.deckData.currentDeck,
            sessionData.deckData.chosenDeckStats,
            sessionData.deckData.currentDeckStats,
            sessionData.totalCardsInSession,
            sessionData.totalDecksInSession,
            sessionData.deckData.currentDeckTotalCardsInQueue,
            flashcardCardOrder,
        );
    }

    private _setupClozeInputListeners(): void {
        this.clozeInputs = activeDocument.querySelectorAll(".cloze-input");

        this.clozeInputs.forEach((input) => {
            input.addEventListener("keydown", (e: KeyboardEvent) => {
                if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    (input as HTMLElement).blur();
                    this.showAnswerHandler();
                }
            });
        });
    }

    private _evaluateClozeAnswers(): void {
        this.clozeAnswers = activeDocument.querySelectorAll(".cloze-answer");

        if (this.clozeInputs !== null && this.clozeAnswers.length === this.clozeInputs.length) {
            for (let i = 0; i < this.clozeAnswers.length; i++) {
                const clozeInput = this.clozeInputs[i];
                const clozeAnswer = this.clozeAnswers[i] as HTMLElement;

                const inputText = clozeInput.value.trim();
                const answerText = clozeAnswer.innerText.trim();

                clozeAnswer.empty();

                const answerElement = clozeAnswer.createSpan({
                    text: escapeHtml(inputText),
                    cls: "cloze-answer",
                });

                answerElement.setCssProps({
                    color: inputText === answerText ? "green" : "red",
                    "text-Decoration": inputText === answerText ? "none" : "line-through",
                });

                if (inputText !== answerText) {
                    const span = clozeAnswer.createSpan({
                        text: escapeHtml(answerText),
                        cls: "cloze-answer-wrong",
                    });
                    span.setCssProps({
                        color: "green",
                        "text-decoration": "none",
                    });
                }
            }
        }
    }

    private _scoreUserAnswer(userAns: string, correctAns: string): number {
        const normalize = (s: string) =>
            s
                .toLowerCase()
                .replace(/[^\p{L}\p{N}\s]/gu, " ")
                .replace(/\s+/g, " ")
                .trim();

        const u = normalize(userAns);
        const c = normalize(correctAns);
        if (!u) return 0;
        if (u === c) return 100;

        const lev = (a: string, b: string) => {
            const dp = Array.from({ length: a.length + 1 }, () =>
                Array(b.length + 1).fill(0),
            );
            for (let i = 0; i <= a.length; i++) dp[i][0] = i;
            for (let j = 0; j <= b.length; j++) dp[0][j] = j;
            for (let i = 1; i <= a.length; i++) {
                for (let j = 1; j <= b.length; j++) {
                    dp[i][j] =
                        a[i - 1] === b[j - 1]
                            ? dp[i - 1][j - 1]
                            : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
                }
            }
            return dp[a.length][b.length];
        };

        const maxLen = Math.max(u.length, c.length);
        const sim = maxLen > 0 ? Math.round((1 - lev(u, c) / maxLen) * 100) : 0;

        const cWords = c.split(" ").filter((w) => w.length >= 2);
        if (cWords.length === 0) return sim;

        let matched = 0;
        for (const cw of cWords) {
            if (u.includes(cw)) matched++;
        }
        const kwScore = Math.round((matched / cWords.length) * 100);
        return Math.max(sim, kwScore);
    }

    private async _autoLogMistakeToMedStudio(
        sessionData: SessionData,
        userAnswer: string,
        correctAnswer: string,
    ): Promise<void> {
        try {
            const filePath = sessionData.currentNote.filePath;
            const tfile = this.app.vault.getAbstractFileByPath(filePath);
            if (!(tfile instanceof TFile)) return;

            const content = await this.app.vault.read(tfile);
            const lines = content.split("\n");
            let insertLine = sessionData.currentQuestion.parsedQuestionInfo.lastLineNum;

            while (
                insertLine + 1 < lines.length &&
                (lines[insertLine + 1].trim().startsWith("<!--SR:") ||
                    lines[insertLine + 1].trim().startsWith("> [!sr-"))
            ) {
                insertLine++;
            }

            const qText = sessionData.cardData.currentCard.front
                .replace(/<[^>]*>?/gm, "")
                .replace(/\n/g, " ")
                .trim()
                .slice(0, 60);
            const cleanCorrect = correctAnswer
                .replace(/<[^>]*>?/gm, "")
                .replace(/\n/g, " ")
                .trim()
                .slice(0, 60);
            const dateStr = moment().format("YYYY-MM-DD HH:mm");

            let hasMistakeCallout = false;
            for (let i = insertLine + 1; i < Math.min(lines.length, insertLine + 5); i++) {
                if (lines[i].includes("#mistake/刷題錯題")) {
                    hasMistakeCallout = true;
                    break;
                }
            }
            if (hasMistakeCallout) return;

            const callout = [
                `> [!warning] 踩坑記錄 #mistake/刷題錯題`,
                `> - **題目**：${qText}`,
                `> - **錯誤作答**：${userAnswer || "（未作答）"}`,
                `> - **正確答案**：${cleanCorrect}`,
                `> - **記錄時間**：${dateStr}`,
            ].join("\n");

            lines.splice(insertLine + 1, 0, callout);
            await this.app.vault.modify(tfile, lines.join("\n"));
            new Notice(`🩺 已自動寫入錯題並同步 MedClinical Studio`);

            const medStudio = (this.app as any).plugins?.plugins?.["medclinical-studio"];
            if (medStudio && typeof medStudio.refreshMistakeDashboard === "function") {
                await medStudio.refreshMistakeDashboard(false);
            }
        } catch (err) {
            console.error("SR Auto-Mistake Sync Error:", err);
        }
    }
    private async _renderLinkedContextSection(sessionData: SessionData): Promise<void> {
        const rawText = `${sessionData.cardData.currentCard.front}\n${sessionData.cardData.currentCard.back}`;
        const linkRegex = /\[\[([^\]|#]+)(?:#[^\]|]+)?(?:\|[^\]]+)?\]\]/g;
        const targets = new Set<string>();
        let m: RegExpExecArray | null;
        while ((m = linkRegex.exec(rawText)) !== null) {
            if (m[1]) targets.add(m[1].trim());
        }
        if (targets.size === 0) return;

        const details = this.content.createEl("details", { cls: "sr-linked-context-details" });
        details.setCssProps({
            "margin-top": "16px",
            padding: "8px 12px",
            border: "1px solid var(--background-modifier-border)",
            "border-radius": "6px",
            background: "var(--background-secondary-alt)",
        });
        const summary = details.createEl("summary", {
            text: `🔗 關聯筆記脈絡 (${targets.size})`,
        });
        summary.setCssProps({
            cursor: "pointer",
            "font-weight": "600",
            color: "var(--text-accent)",
            "font-size": "0.9em",
        });

        for (const target of targets) {
            const linkedFile = this.app.metadataCache.getFirstLinkpathDest(
                target,
                sessionData.currentNote.filePath,
            );
            if (linkedFile instanceof TFile) {
                const rawContent = await this.app.vault.read(linkedFile);
                const cleanPreview = rawContent
                    .replace(/^---[\s\S]*?---\n?/, "")
                    .replace(/<!--SR:[\s\S]*?-->/g, "")
                    .trim()
                    .slice(0, 200);
                const itemDiv = details.createDiv({ cls: "sr-linked-item" });
                itemDiv.setCssProps({
                    "margin-top": "8px",
                    "padding-top": "6px",
                    "border-top": "1px dashed var(--background-modifier-border)",
                });
                const titleEl = itemDiv.createDiv({ text: `📄 ${linkedFile.basename}` });
                titleEl.setCssProps({
                    "font-weight": "600",
                    "font-size": "0.85em",
                    "margin-bottom": "4px",
                });
                const bodyEl = itemDiv.createDiv({
                    text: cleanPreview + (rawContent.length > 200 ? "..." : ""),
                });
                bodyEl.setCssProps({
                    "font-size": "0.82em",
                    color: "var(--text-muted)",
                    "white-space": "pre-wrap",
                });
            }
        }
    }

    public async drawBack(
        sessionData: SessionData,
        reviewMode: FlashcardReviewMode,
        settings: SRSettings,
        determineButtonSchedule: (response: ReviewResponse) => RepItemScheduleInfo | null,
    ) {
        this.setCustomHotKeyState(settings.useCustomHotkeys);
        this.cardState = sessionData.cardData.currentCardState;

        this.toolbar.setResetButtonDisabled(false);

        const isTableCard =
            sessionData.currentQuestion?.questionText?.original?.includes("|") ?? false;

        if (sessionData.currentQuestion.questionType !== CardType.Cloze || isTableCard) {
            await this.drawCardFrontContent(sessionData, settings);
            const hr: HTMLElement = activeDocument.createElement("hr");
            this.content.appendChild(hr);
        } else {
            this.content.empty();
            this.drawCardContext(sessionData, settings, true);
        }

        const wrapper: RenderMarkdownWrapper = new RenderMarkdownWrapper(
            this.app,
            this.plugin,
            sessionData.currentNote.filePath,
        );
        await wrapper.renderMarkdownWrapper(
            sessionData.cardData.currentCard.back,
            this.content,
            sessionData.currentQuestion.questionText.textDirection,
        );

        this._evaluateClozeAnswers();

        if (
            (sessionData.currentQuestion.questionType !== CardType.Cloze || isTableCard) &&
            this.nonClozeUserAnswer.trim() !== ""
        ) {
            const plainCorrect = sessionData.cardData.currentCard.back
                .replace(/<[^>]*>?/gm, "")
                .trim();
            const score = this._scoreUserAnswer(this.nonClozeUserAnswer, plainCorrect);
            const isCorrect = score >= 80;
            const isPartial = score >= 50 && score < 80;

            const resultBox = this.content.createDiv({ cls: "sr-typed-answer-feedback" });
            resultBox.setCssProps({
                "margin-top": "12px",
                padding: "10px 14px",
                "border-radius": "6px",
                border: `1px solid ${isCorrect ? "var(--color-green)" : isPartial ? "var(--color-orange)" : "var(--color-red)"}`,
                background: isCorrect
                    ? "rgba(46, 160, 67, 0.12)"
                    : isPartial
                      ? "rgba(210, 153, 34, 0.12)"
                      : "rgba(248, 81, 73, 0.12)",
            });

            const header = resultBox.createDiv({
                text: isCorrect
                    ? `✅ 回答正確！(匹配度: ${score}%)`
                    : isPartial
                      ? `⚠️ 部分正確 (匹配度: ${score}%)`
                      : `❌ 回答錯誤 (匹配度: ${score}%)`,
            });
            header.setCssProps({
                "font-weight": "bold",
                color: isCorrect
                    ? "var(--color-green)"
                    : isPartial
                      ? "var(--color-orange)"
                      : "var(--color-red)",
                "margin-bottom": "4px",
            });

            const userLine = resultBox.createDiv({
                text: `你的輸入：${this.nonClozeUserAnswer}`,
            });
            userLine.setCssProps({
                "font-size": "0.9em",
                color: "var(--text-muted)",
            });

            if (!isCorrect) {
                void this._autoLogMistakeToMedStudio(
                    sessionData,
                    this.nonClozeUserAnswer,
                    plainCorrect,
                );
            }
        }

        await this._renderLinkedContextSection(sessionData);

        this.response.showRatingButtons(
            reviewMode,
            settings.flashcardAgainText,
            settings.flashcardHardText,
            settings.flashcardGoodText,
            settings.flashcardEasyText,
            settings.showIntervalInReviewButtons,
            determineButtonSchedule,
        );
        if (this.plugin.uiManager === null) throw new Error("UI manager not initialized!!!");
        this.plugin.uiManager.setSRViewInFocus(true);
        this.response.againButton.buttonEl.focus();
    }

    private _keydownHandler = (e: KeyboardEvent) => {
        if (!this.plugin.isInitialized) throw new Error("SR plugin or data not initialized!!!");
        if (this.plugin.uiManager === null) throw new Error("UI manager not initialized!!!");
        if (
            this.plugin.dataManager.data.settings.useCustomHotkeys ||
            (activeDocument.activeElement !== null &&
                (activeDocument.activeElement.nodeName === "TEXTAREA" ||
                    activeDocument.activeElement.nodeName === "INPUT")) ||
            this.cardState === CardState.Closed ||
            !this.plugin.uiManager.getSRInFocusState() ||
            Platform.isMobile ||
            EmulatedPlatform().isMobile
        ) {
            return;
        }

        const consumeKeyEvent = () => {
            e.preventDefault();
            e.stopPropagation();
        };

        if (e.key === "@") {
            void this.suspendCardHandler();
            consumeKeyEvent();
            return;
        }

        switch (e.code) {
            case "KeyS":
                this.skipCardHandler();
                consumeKeyEvent();
                break;
            case "KeyJ":
                void this.jumpToCardHandler();
                consumeKeyEvent();
                break;
            case "Enter":
            case "NumpadEnter":
            case "Space":
                if (this.cardState === CardState.Front) {
                    this.showAnswerHandler();
                    consumeKeyEvent();
                } else if (this.cardState === CardState.Back) {
                    void this.processReviewHandler(ReviewResponse.Good);
                    consumeKeyEvent();
                }
                break;
            case "Numpad1":
            case "Digit1":
                if (this.cardState !== CardState.Back) {
                    break;
                }
                void this.processReviewHandler(ReviewResponse.Hard);
                consumeKeyEvent();
                break;
            case "Numpad2":
            case "Digit2":
                if (this.cardState !== CardState.Back) {
                    break;
                }
                void this.processReviewHandler(ReviewResponse.Good);
                consumeKeyEvent();
                break;
            case "Numpad3":
            case "Digit3":
                if (this.cardState !== CardState.Back) {
                    break;
                }
                void this.processReviewHandler(ReviewResponse.Easy);
                consumeKeyEvent();
                break;
            case "Numpad0":
            case "Digit0":
                if (this.cardState !== CardState.Back) {
                    break;
                }
                void this.processReviewHandler(ReviewResponse.Reset);
                consumeKeyEvent();
                break;
            default:
                break;
        }
    };
}
