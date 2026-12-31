/* eslint-disable no-restricted-syntax, no-restricted-imports, camelcase, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unused-vars */
import moment from "moment";
import { App, Notice, Platform, requestUrl, TFile } from "obsidian";

import { SRSettings } from "src/data/settings";
import SRPlugin from "src/main";
const enum CardState {
    Front = 0,
    Back = 1,
    Closed = 2,
}
import { ReviewResponse } from "src/scheduling/algorithms/base/repetition-item";
type ReviewMode = number;
import { t } from "src/lang/helpers";
import ContextSectionComponent from "src/ui/obsidian-ui-components/content-container/card-container/context-section/context-section";
import ResponseSectionComponent from "src/ui/obsidian-ui-components/content-container/card-container/response-section/response-section";
import CardToolbarComponent from "src/ui/obsidian-ui-components/content-container/card-container/toolbar/toolbar";
import { ConfirmationModal } from "src/ui/obsidian-ui-components/modals/confirmation-modal";
import { escapeHtml } from "src/utils/escape-html";
import { RenderMarkdownWrapper } from "src/utils/renderers";

export class CardContainer {
    private app: App;
    private plugin: SRPlugin;
    private cardState: CardState;
    private view: HTMLElement;
    private toolbar: CardToolbarComponent;
    private scrollWrapper: HTMLElement;
    private content: HTMLDivElement;
    private response: ResponseSectionComponent;
    private contextSection: ContextSectionComponent | null = null;
    private pendingClock: HTMLElement | null = null;
    private pendingResumeTimeout: number | null = null;
    private clozeInputs: NodeListOf<HTMLInputElement> | null = null;
    private clozeAnswers: NodeListOf<HTMLElement> | null = null;
    private _lastTypedAnswer = "";
    private _currentDeckName = "Default";
    private _currentCardWeight = 1;
    private _isMilestoneShowing = false;

    private processReviewHandler: (response: ReviewResponse) => Promise<void>;
    private skipCardHandler: () => void;
    private showAnswerHandler: () => void;
    private jumpToCardHandler: () => Promise<void>;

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
            Platform.isMobile
        ) {
            return;
        }

        const consumeKeyEvent = () => {
            e.preventDefault();
            e.stopPropagation();
        };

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
                if (this.cardState !== CardState.Back) break;
                void this.processReviewHandler(ReviewResponse.Hard);
                consumeKeyEvent();
                break;
            case "Numpad2":
            case "Digit2":
                if (this.cardState !== CardState.Back) break;
                void this.processReviewHandler(ReviewResponse.Good);
                consumeKeyEvent();
                break;
            case "Numpad3":
            case "Digit3":
                if (this.cardState !== CardState.Back) break;
                void this.processReviewHandler(ReviewResponse.Easy);
                consumeKeyEvent();
                break;
            case "Numpad0":
            case "Digit0":
                if (this.cardState !== CardState.Back) break;
                void this.processReviewHandler(ReviewResponse.Reset);
                consumeKeyEvent();
                break;
            default:
                break;
        }
    };

    constructor(
        app: App,
        plugin: SRPlugin,
        settings: SRSettings,
        parentEl: HTMLElement,
        deleteCurrentCard: () => void,
        backToDeckHandler: () => Promise<void>,
        editCardHandler: () => Promise<void>,
        processReviewHandler: (response: ReviewResponse) => Promise<void>,
        skipCardHandler: () => void,
        showAnswerHandler: () => void,
        jumpToCurrentCardHandler: () => Promise<void>,
        displayCurrentCardInfoNoticeHandler: () => void,
        editCardSourceHandler?: () => Promise<void>,
        closeModal?: () => void,
    ) {
        this.app = app;
        this.plugin = plugin;
        this.cardState = CardState.Closed;
                this.processReviewHandler = async (response: ReviewResponse) => {
            if (this._isMilestoneShowing) return;
            const hit60Min = this.plugin.studyTimerManager
                ? await this.plugin.studyTimerManager.commitCard(this._currentDeckName, this._currentCardWeight)
                : false;
            if (hit60Min && this.plugin.studyTimerManager) {
                this._isMilestoneShowing = true;
                this.response.hideAllButtons();
                this.plugin.studyTimerManager.renderMilestoneScreen(this.content, async () => {
                    this._isMilestoneShowing = false;
                    await processReviewHandler(response);
                });
                return;
            }
            await processReviewHandler(response);
        };
        this.skipCardHandler = skipCardHandler;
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
            async () => {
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

    async openSession(sessionData: any, settings: SRSettings): Promise<void> {
        if (!this.view.hasClass("sr-is-hidden")) {
            return;
        }
        await this.drawCardFront(sessionData, settings);
        this.view.removeClass("sr-is-hidden");
        activeDocument.addEventListener("keydown", this._keydownHandler);
    }

    closeSession(): void {
        this.plugin.studyTimerManager?.stopTick();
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

    blockKeyInput(block: boolean): void {
        if (block) {
            activeDocument.addEventListener("keydown", this._keydownHandler);
        } else {
            activeDocument.removeEventListener("keydown", this._keydownHandler);
        }
    }

    async drawCardFront(sessionData: any, settings: SRSettings): Promise<void> {
        this.toolbar.setResetButtonDisabled(true);
        this.cardState = sessionData.cardData.currentCardState;
        this._updateInfoBar(sessionData, settings.flashcardCardOrder);
        this.plugin.studyTimerManager?.startCard(this.toolbar.timerEl);
        await this.drawCardFrontContent(sessionData, settings);
        this.response.resetResponseButtons();
        this._setupClozeInputListeners();
        if (sessionData.currentQuestion.questionType === 4 /* Cloze */) {
            const firstInput = activeDocument.querySelector(
                ".cloze-input",
            ) as HTMLInputElement | null;
            if (firstInput) {
                firstInput.focus();
            }
        }
    }

    drawCardContext(sessionData: any, settings: SRSettings): void {
        if (settings.showContextInCards) {
            this.contextSection = new ContextSectionComponent(this.content);
            this.contextSection.updateCardContext(
                settings.showContextInCards,
                sessionData.currentQuestion,
                sessionData.currentNote,
                settings.clozePatterns,
                settings.convertFoldersToDecks,
            );
        }
    }

    private _evaluateTypedAnswer(
        userRaw: string,
        expectedRaw: string,
    ): { status: "empty" | "correct" | "partial" | "wrong"; score: number; label: string } {
        const cleanText = (str: string) => {
            return (str || "")
                .replace(/<[^>]+>/g, " ")
                .replace(/\[\[(?:[^|\]]*\|)?([^\]]+)\]\]/g, "$1")
                .replace(/[*_~`=#>]/g, "")
                .replace(/[.,;:!?()[\]{}"'。，；：！？（）【】「」]/g, " ")
                .replace(/\s+/g, " ")
                .trim()
                .toLowerCase();
        };

        const levenshtein = (a: string, b: string): number => {
            if (a.length === 0) return b.length;
            if (b.length === 0) return a.length;
            const matrix = Array.from({ length: b.length + 1 }, (_, i) => [i]);
            for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
            for (let i = 1; i <= b.length; i++) {
                for (let j = 1; j <= a.length; j++) {
                    const cost = b[i - 1] === a[j - 1] ? 0 : 1;
                    matrix[i][j] = Math.min(
                        matrix[i - 1][j] + 1,
                        matrix[i][j - 1] + 1,
                        matrix[i - 1][j - 1] + cost,
                    );
                }
            }
            return matrix[b.length][a.length];
        };

        const userClean = cleanText(userRaw);
        const expectedClean = cleanText(expectedRaw);

        if (!userClean) {
            return { status: "empty", score: 0, label: "未輸入答案" };
        }
        if (userClean === expectedClean) {
            return { status: "correct", score: 100, label: "完全正確 (100%)" };
        }

        const alternatives = expectedRaw
            .split(/[/／|｜]/)
            .map((s) => cleanText(s))
            .filter(Boolean);

        let bestSim = 0;
        for (const alt of [expectedClean, ...alternatives]) {
            const maxLen = Math.max(userClean.length, alt.length);
            if (maxLen === 0) continue;
            const dist = levenshtein(userClean, alt);
            const sim = (maxLen - dist) / maxLen;
            if (sim > bestSim) bestSim = sim;
        }

        const tokenize = (tStr: string) => {
            const enWords = tStr.match(/[a-z0-9]{2,}/g) || [];
            const zhChars = tStr.match(/[\u4e00-\u9fa5]/g) || [];
            return Array.from(new Set([...enWords, ...zhChars]));
        };

        const expTokens = tokenize(expectedClean);
        const usrTokens = new Set(tokenize(userClean));
        let matchedCount = 0;
        for (const tok of expTokens) {
            if (usrTokens.has(tok)) matchedCount++;
        }
        const keywordScore = expTokens.length > 0 ? matchedCount / expTokens.length : 0;

        const finalScore = Math.round(Math.max(bestSim, keywordScore) * 100);

        if (finalScore >= 80) {
            return { status: "correct", score: finalScore, label: `正確 (${finalScore}%)` };
        } else if (finalScore >= 50) {
            return { status: "partial", score: finalScore, label: `部分正確 (${finalScore}%)` };
        } else {
            return { status: "wrong", score: finalScore, label: `需加強 (${finalScore}%)` };
        }
    }

    async drawCardFrontContent(sessionData: any, settings: SRSettings): Promise<void> {
        this.content.empty();
        this.drawCardContext(sessionData, settings);
        const wrapper = new RenderMarkdownWrapper(
            this.app,
            this.plugin,
            sessionData.currentNote.filePath,
        );
        await wrapper.renderMarkdownWrapper(
            sessionData.cardData.currentCard.front.trimStart(),
            this.content,
            sessionData.currentQuestion.questionText.textDirection,
        );

        const isTableCard = sessionData.currentQuestion.questionText.actualQuestion
            .trim()
            .startsWith("|");
        if (sessionData.currentQuestion.questionType !== 4 /* Cloze */ || isTableCard) {
            const inputWrapper = this.content.createDiv({ cls: "sr-osce-bar" });

            const inputEl = inputWrapper.createEl("textarea", {
                cls: "sr-osce-input",
                attr: {
                    placeholder: "輸入或點擊 🎤 OSCE 口述答案... (Enter 核對 · Shift+Enter 換行)",
                    rows: "1",
                },
            });

            const controlsEl = inputWrapper.createDiv({ cls: "sr-osce-controls" });

            let voiceLang = "en";
            const langToggleBtn = controlsEl.createEl("button", {
                cls: "sr-osce-lang-btn clickable-icon",
                text: "EN",
                attr: { title: "切換辨識模式：EN (純英文) / 混 (粵英混合)" },
            });
            langToggleBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                voiceLang = voiceLang === "en" ? "auto" : "en";
                langToggleBtn.setText(voiceLang === "en" ? "EN" : "混");
            });

            let useLocalAI = window.localStorage.getItem("sr-use-local-ai") !== "false";
            const aiToggleBtn = controlsEl.createEl("button", {
                cls: `sr-osce-lang-btn clickable-icon ${useLocalAI ? "is-active" : ""}`,
                text: useLocalAI ? "🤖 AI:開" : "🤖 AI:關",
                attr: { title: "手動切換：使用本地 Ollama AI 考官評分與延伸提示 / 傳統關鍵字比對" },
            });
            aiToggleBtn.addEventListener("click", (e) => {
                e.preventDefault();
                e.stopPropagation();
                useLocalAI = !useLocalAI;
                window.localStorage.setItem("sr-use-local-ai", String(useLocalAI));
                aiToggleBtn.setText(useLocalAI ? "🤖 AI:開" : "🤖 AI:關");
                aiToggleBtn.toggleClass("is-active", useLocalAI);
            });

            const micBtn = controlsEl.createEl("button", {
                cls: "sr-osce-mic-btn clickable-icon",
                text: "🎤 OSCE",
                attr: { title: "點擊開始/停止本地 Whisper 錄音" },
            });

            const autoResize = () => {
                inputEl.style.height = "auto";
                inputEl.style.height = Math.min(inputEl.scrollHeight, 130) + "px";
            };

            let mediaRecorder: MediaRecorder | null = null;
            let audioChunks: Blob[] = [];
            let isRecording = false;

            const stopAndTranscribe = () => {
                if (!mediaRecorder || !isRecording) return;
                isRecording = false;
                micBtn.removeClass("is-recording");
                micBtn.setText("⏳ 辨識中");
                micBtn.disabled = true;
                inputEl.placeholder = "⏳ 本地 Whisper 正在轉錄語音...";
                mediaRecorder.stop();
            };

            micBtn.addEventListener("click", async (e) => {
                e.preventDefault();
                e.stopPropagation();

                if (isRecording) {
                    stopAndTranscribe();
                    return;
                }

                try {
                    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
                    audioChunks = [];
                    mediaRecorder = new MediaRecorder(stream);

                    mediaRecorder.ondataavailable = (event) => {
                        if (event.data.size > 0) audioChunks.push(event.data);
                    };

                    mediaRecorder.onstop = async () => {
                        stream.getTracks().forEach((track) => track.stop());
                        try {
                            const audioBlob = new Blob(audioChunks, { type: "audio/webm" });
                            const arrayBuffer = await audioBlob.arrayBuffer();
                            const buffer = Buffer.from(arrayBuffer);

                            const reqFn = (window as any).require;
                            const fs = reqFn("fs");
                            const os = reqFn("os");
                            const path = reqFn("path");
                            const http = reqFn("http");
                            const { spawn } = reqFn("child_process");

                            const tempAudioPath = path.join(
                                os.tmpdir(),
                                `sr_osce_${Date.now()}.webm`,
                            );
                            fs.writeFileSync(tempAudioPath, buffer);

                            const basePath = (this.app.vault.adapter as any).getBasePath();
                            const scriptPath = path.join(
                                basePath,
                                this.plugin.manifest.dir,
                                "transcribe.py",
                            );
                            const PORT = 58921;

                            const checkServer = () =>
                                new Promise<boolean>((resolve) => {
                                    const req = http.get(
                                        `http://127.0.0.1:${PORT}/ping`,
                                        (res: any) => {
                                            resolve(res.statusCode === 200);
                                        },
                                    );
                                    req.on("error", () => resolve(false));
                                    req.setTimeout(300, () => {
                                        req.destroy();
                                        resolve(false);
                                    });
                                });

                            const sendTranscribeRequest = () =>
                                new Promise<string>((resolve, reject) => {
                                    const payload = JSON.stringify({
                                        audio_path: tempAudioPath,
                                        lang: voiceLang,
                                    });
                                    const req = http.request(
                                        {
                                            hostname: "127.0.0.1",
                                            port: PORT,
                                            path: "/transcribe",
                                            method: "POST",
                                            headers: {
                                                "Content-Type": "application/json",
                                                "Content-Length": Buffer.byteLength(payload),
                                            },
                                        },
                                        (res: any) => {
                                            let rawData = "";
                                            res.setEncoding("utf8");
                                            res.on("data", (chunk: string) => {
                                                rawData += chunk;
                                            });
                                            res.on("end", () => {
                                                try {
                                                    const parsed = JSON.parse(rawData);
                                                    if (parsed.error)
                                                        reject(new Error(parsed.error));
                                                    else resolve(parsed.text || "");
                                                } catch (err) {
                                                    reject(err);
                                                }
                                            });
                                        },
                                    );
                                    req.on("error", reject);
                                    req.write(payload);
                                    req.end();
                                });

                            let isAlive = await checkServer();
                            if (!isAlive) {
                                inputEl.placeholder = "⏳ 首次啟動 Whisper 常駐引擎（約 3 秒）...";
                                const osHome = os.homedir();
                                const pythonCandidates =
                                    process.platform === "win32"
                                        ? [
                                              "python",
                                              "py",
                                              ...["314", "313", "312", "311", "310", "39"].flatMap(
                                                  (v) => [
                                                      path.join(
                                                          osHome,
                                                          "AppData",
                                                          "Local",
                                                          "Programs",
                                                          "Python",
                                                          `Python${v}`,
                                                          "python.exe",
                                                      ),
                                                      `C:\\Python${v}\\python.exe`,
                                                  ],
                                              ),
                                              path.join(osHome, "anaconda3", "python.exe"),
                                              path.join(osHome, "miniconda3", "python.exe"),
                                          ]
                                        : [
                                              "/opt/homebrew/bin/python3",
                                              "/usr/local/bin/python3",
                                              "/usr/bin/python3",
                                              "python3",
                                              "python",
                                          ];
                                const pythonExe =
                                    pythonCandidates.find(
                                        (p) => !p.includes(path.sep) || fs.existsSync(p),
                                    ) || "python";
                                const child = spawn(pythonExe, [scriptPath], {
                                    detached: true,
                                    stdio: "ignore",
                                    windowsHide: true,
                                });
                                child.unref();
                                for (let i = 0; i < 30; i++) {
                                    await new Promise((r) => setTimeout(r, 300));
                                    if (await checkServer()) {
                                        isAlive = true;
                                        break;
                                    }
                                }
                            }

                            if (!isAlive) {
                                throw new Error(
                                    "無法啟動本地 Whisper 伺服器，請確認 Python 環境。",
                                );
                            }

                            const resultText = (await sendTranscribeRequest()).trim();
                            try {
                                fs.unlinkSync(tempAudioPath);
                            } catch (_) {
                                /* ignore */
                            }

                            micBtn.disabled = false;
                            micBtn.setText("🎤 OSCE");
                            inputEl.placeholder = "輸入或點擊 🎤 OSCE 口述答案... (Enter 核對)";

                            if (resultText.length > 0) {
                                inputEl.value = resultText;
                                this._lastTypedAnswer = resultText;
                    autoResize();
                    inputEl.focus();
                                this.showAnswerHandler();
                            } else {
                                new Notice("未偵測到有效語音，請再試一次");
                            }
                        } catch (err: any) {
                            micBtn.disabled = false;
                            micBtn.setText("🎤 OSCE");
                            inputEl.placeholder = "輸入或點擊 🎤 OSCE 口述答案... (Enter 核對)";
                            console.error("Local Whisper Error:", err);
                            new Notice("⚠️ 轉錄失敗：" + err.message);
                        }
                    };

                    mediaRecorder.start();
                    isRecording = true;
                    inputEl.value = "";
                    this._lastTypedAnswer = "";
                    autoResize();
                    micBtn.addClass("is-recording");
                    micBtn.setText("⏹️ 核對");
                    inputEl.placeholder = "🎙️ 正在錄音中... (講完按 ⏹️ 核對 或 Enter)";
        inputEl.focus();
                } catch (err) {
                    new Notice("⚠️ 無法存取麥克風，請檢查系統權限");
                }
            });

            inputEl.addEventListener("paste", () => {
                window.setTimeout(() => {
                    autoResize();
                    if (inputEl.value.trim().length > 0) {
                        this._lastTypedAnswer = inputEl.value;
                        inputEl.blur();
                        this.showAnswerHandler();
                    }
                }, 80);
            });

            inputEl.addEventListener("keydown", (e2) => {
                if (e2.key === "Enter" && !e2.shiftKey) {
                    e2.preventDefault();
                    e2.stopPropagation();
                    if (isRecording) {
                        stopAndTranscribe();
                        return;
                    }
                    this._lastTypedAnswer = inputEl.value;
                    inputEl.blur();
                    this.showAnswerHandler();
                }
            });

            inputEl.addEventListener("input", () => {
                this._lastTypedAnswer = inputEl.value;
                autoResize();
            });

            this._lastTypedAnswer = "";
            window.setTimeout(() => {
                inputEl.focus();
                autoResize();
            }, 30);
        }

        this.content.scrollTop = 0;
    }

    drawPendingState(nextPendingDueUnix: number): void {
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

    setCustomHotKeyState(state: boolean): void {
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

    private _updateInfoBar(sessionData: any, flashcardCardOrder: string): void {
        if (sessionData?.deckData?.currentDeck?.deckName) { this._currentDeckName = sessionData.deckData.currentDeck.deckName; }
        const notePath = sessionData?.currentNote?.filePath;
        const rawWeight = notePath ? this.app.metadataCache.getCache(notePath)?.frontmatter?.weight : undefined;
        const parsedWeight = Number(rawWeight);
        this._currentCardWeight = Number.isFinite(parsedWeight) && parsedWeight > 0 ? parsedWeight : 1;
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
            input.addEventListener("keydown", (e2) => {
                if (e2.key === "Enter") {
                    e2.preventDefault();
                    e2.stopPropagation();
                    input.blur();
                    this.showAnswerHandler();
                }
            });
        });
    }

    private _evaluateClozeAnswers(): void {
        this.clozeAnswers = activeDocument.querySelectorAll(".cloze-answer");
        if (this.clozeInputs !== null && this.clozeAnswers.length === this.clozeInputs.length) {
            for (let i2 = 0; i2 < this.clozeAnswers.length; i2++) {
                const clozeInput = this.clozeInputs[i2];
                const clozeAnswer = this.clozeAnswers[i2];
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

    private async _autoLogMistakeToMedStudio(
        sessionData: any,
        userRaw: string,
        expectedRaw: string,
    ): Promise<void> {
        try {
            const noteFile: TFile | undefined = sessionData.currentNote?.file?.tfile;
            const question = sessionData.currentQuestion;
            if (!noteFile || !question) return;

            const date = moment().format("YYYY-MM-DD");
            const cleanOneLine = (str: string) =>
                (str || "")
                    .replace(/<[^>]+>/g, " ")
                    .replace(/\s+/g, " ")
                    .trim();

            const qSummary = cleanOneLine(sessionData.cardData.currentCard.front).slice(0, 80);
            const uSummary = cleanOneLine(userRaw);
            const eSummary = cleanOneLine(expectedRaw);

            const trapLine = `> - **題目陷阱：** [${qSummary}] 誤答：${uSummary}`;
            const keyLine = `> - **破題關鍵：** 正解：${eSummary}`;

            await this.app.vault.process(noteFile, (content) => {
                if (content.includes(trapLine) && content.includes(keyLine)) {
                    return content;
                }

                const lines = content.split("\n");
                const startLine = Math.max(0, question.lineNo ?? 0);
                let insertIdx = startLine;

                while (insertIdx + 1 < lines.length && lines[insertIdx + 1].trim() !== "") {
                    insertIdx++;
                }

                const block = [
                    "",
                    `> [!warning] 踩坑記錄 #mistake/刷題錯題 (${date})`,
                    trapLine,
                    keyLine,
                    "",
                ].join("\n");

                lines.splice(insertIdx + 1, 0, block);

                return lines.join("\n");
            });

            const medStudio = (this.app as any).plugins?.plugins?.["med-clinical-studio"];
            if (medStudio && typeof medStudio.generateMistakeDashboard === "function") {
                await medStudio.generateMistakeDashboard(true);
            }

            new Notice("🚨 已自動寫入錯題並更新《考前盲點復盤總表》");
        } catch (err) {
            console.error("Auto log mistake to MedClinical Studio failed:", err);
        }
    }

    async drawBack(
        sessionData: any,
        reviewMode: ReviewMode,
        settings: SRSettings,
        determineButtonSchedule: (response: ReviewResponse) => any,
    ): Promise<void> {
        this.setCustomHotKeyState(settings.useCustomHotkeys);
        this.cardState = sessionData.cardData.currentCardState;
        this.toolbar.setResetButtonDisabled(false);

        const savedTypedAnswer = this._lastTypedAnswer || "";
        const isTableCard = sessionData.currentQuestion.questionText.actualQuestion
            .trim()
            .startsWith("|");

        if (sessionData.currentQuestion.questionType !== 4 /* Cloze */ || isTableCard) {
            await this.drawCardFrontContent(sessionData, settings);

            const existingInputBox = this.content.querySelector(".sr-osce-bar");
            if (existingInputBox) existingInputBox.remove();

            const hr = activeDocument.createElement("hr");
            this.content.appendChild(hr);

            if (savedTypedAnswer.trim().length > 0) {
                const useLocalAI = window.localStorage.getItem("sr-use-local-ai") !== "false";
                const feedbackEl = this.content.createDiv({
                    cls: "sr-typed-feedback sr-feedback-partial",
                });
                const badgeEl = feedbackEl.createSpan({
                    cls: "sr-feedback-badge",
                    text: useLocalAI ? "🤖 AI 考官批改中..." : "正在比對...",
                });
                feedbackEl.createDiv({
                    cls: "sr-feedback-user-text",
                    text: `你的回答：${savedTypedAnswer.trim()}`,
                });
                const commentEl = feedbackEl.createDiv({
                    cls: "sr-feedback-ai-comment",
                    attr: { style: "margin-top: 6px; font-size: 0.9em; line-height: 1.5;" },
                });

                let evalResult: {
                    status: "empty" | "correct" | "partial" | "wrong";
                    score: number;
                    label: string;
                    feedback: string;
                    pearl: string;
                };

                if (useLocalAI) {
                    try {
                        const bmoSettings = (this.app as any).plugins?.plugins?.["bmo-chatbot"]
                            ?.settings;
                        const ollamaBaseUrl = (
                            bmoSettings?.OllamaConnection?.RESTAPIURL || "http://localhost:11434"
                        ).replace(/\/+$/, "");
                        const activeModel = bmoSettings?.OllamaConnection?.ollamaModels?.includes(
                            bmoSettings?.general?.model,
                        )
                            ? bmoSettings.general.model
                            : "qwen2.5:7b";

                        badgeEl.setText(`🤖 AI 考官 (${activeModel}) 批改中...`);

                        const sysPrompt = `You are a fair Hong Kong clinical medicine OSCE examiner.
Evaluate the student's spoken answer (from speech-to-text, tolerate minor phonetic typos like NTSDNA=anti-dsDNA, CPC=CBP/CBC, goal stand up=gold standard, the compensated=decompensated, North Korea=nocturia, cavitation=crepitations, BMP=BNP) against the Standard Answer.
Scoring rules:
- 75-100: Covered main core points of Standard Answer.
- 30-74: Missed exact invasive/specific test in Standard Answer, BUT showed sound clinical reasoning or valid bedside/non-invasive workup.
- 0-29: Completely off-topic or empty.
IMPORTANT: Write concise, natural clinical English directly to the student ("You..."). Never say "The student" or "The feedback should".
Respond ONLY in valid JSON format with exact keys:
{"score": <integer 0-100>, "feedback": "<1 short sentence in English directly addressing the student on what was good and what key point was missed>", "pearl": "<1-2 short sentences in English sharing an EXTRA high-yield clinical pearl, pitfall, or HK bedside practice NOT already written in the Standard Answer>"}`;

                        const userPrompt = `Question: ${sessionData.cardData.currentCard.front}
Standard Answer: ${sessionData.cardData.currentCard.back}
Student Answer: ${savedTypedAnswer.trim()}`;

                        const res = await requestUrl({
                            url: `${ollamaBaseUrl}/api/chat`,
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                                model: activeModel,
                                messages: [
                                    { role: "system", content: sysPrompt },
                                    { role: "user", content: userPrompt },
                                ],
                                format: "json",
                                stream: false,
                                options: {
                                    temperature: 0.3,
                                    num_predict: 250,
                                },
                            }),
                        });

                        const rawContent = res.json?.message?.content || "{}";
                        const parsed = JSON.parse(rawContent);
                        const score = Math.min(100, Math.max(0, Number(parsed.score) || 0));
                        const status = score >= 75 ? "correct" : score >= 45 ? "partial" : "wrong";
                        const label =
                            status === "correct"
                                ? `AI 通過 (${score}%)`
                                : status === "partial"
                                  ? `部分正確 (${score}%)`
                                  : `需加強 (${score}%)`;
                        evalResult = {
                            status,
                            score,
                            label,
                            feedback: parsed.feedback || "",
                            pearl: parsed.pearl || "",
                        };
                    } catch (e: any) {
                        console.error("Local Ollama AI Error:", e);
                        const fallback = this._evaluateTypedAnswer(
                            savedTypedAnswer,
                            sessionData.cardData.currentCard.back,
                        );
                        evalResult = {
                            ...fallback,
                            feedback: `（無法連線至 Ollama：${e.message || "請確認服務是否開啟"}，已自動切換為關鍵字比對）`,
                            pearl: "",
                        };
                    }
                } else {
                    const fallback = this._evaluateTypedAnswer(
                        savedTypedAnswer,
                        sessionData.cardData.currentCard.back,
                    );
                    evalResult = { ...fallback, feedback: "", pearl: "" };
                }

                feedbackEl.className = `sr-typed-feedback sr-feedback-${evalResult.status}`;
                badgeEl.setText(evalResult.label);

                if (evalResult.feedback) {
                    commentEl.createDiv({ text: `📝 考官點評：${evalResult.feedback}` });
                }
                if (evalResult.pearl) {
                    commentEl.createDiv({
                        text: `🩺 臨床延伸：${evalResult.pearl}`,
                        attr: { style: "margin-top: 4px; color: var(--text-accent);" },
                    });
                }

                if (evalResult.status === "wrong") {
                    void this._autoLogMistakeToMedStudio(
                        sessionData,
                        savedTypedAnswer,
                        sessionData.cardData.currentCard.back,
                    );
                }
            }
        } else {
            this.content.empty();
            this.drawCardContext(sessionData, settings);
        }

        const wrapper = new RenderMarkdownWrapper(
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
        this.response.showRatingButtons(
            reviewMode,
            settings.flashcardAgainText,
            settings.flashcardHardText,
            settings.flashcardGoodText,
            settings.flashcardEasyText,
            settings.showIntervalInReviewButtons,
            determineButtonSchedule,
        );

        const rawQ: string = sessionData.currentQuestion.questionText.actualQuestion;
        const wikiLinks = Array.from(rawQ.matchAll(/\[\[(.*?)(?:\|.*?)?\]\]/g)).map((m) => m[1]);
        if (wikiLinks.length > 0) {
            const detailsEl = this.content.createEl("details", { cls: "sr-linked-context-box" });
            detailsEl.createEl("summary", {
                cls: "sr-linked-context-title",
                text: `關聯筆記脈絡 (${wikiLinks.length})`,
            });
            const listEl = detailsEl.createDiv({ cls: "sr-linked-context-list" });
            for (const linkText of Array.from(new Set(wikiLinks))) {
                const targetFile = this.app.metadataCache.getFirstLinkpathDest(
                    linkText,
                    sessionData.currentNote.filePath,
                );
                if (targetFile) {
                    const content = await this.app.vault.cachedRead(targetFile);
                    const snippet =
                        content
                            .replace(/^---[\s\S]*?---/, "")
                            .trim()
                            .slice(0, 200) + "...";
                    const itemEl = listEl.createDiv({ cls: "sr-linked-context-item" });
                    itemEl.createEl("strong", { text: targetFile.basename });
                    itemEl.createEl("p", { text: snippet });
                }
            }
        }

        if (this.plugin.uiManager === null) throw new Error("UI manager not initialized!!!");
        this.plugin.uiManager.setSRViewInFocus(true);
        this.response.againButton.buttonEl.focus();
    }
}

