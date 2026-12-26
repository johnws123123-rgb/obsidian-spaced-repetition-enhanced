import {
    OBSIDIAN_BLOCK_ID_ENDOFLINE_REGEX,
    OBSIDIAN_TAG_AT_STARTOFLINE_REGEX,
    SR_METADATA_CALLOUT as SR_METADATA_CALLOUT,
} from "src/data/constants";
import { DataStore } from "src/data/data-store/base/data-store";
import { DataStoreAlgorithm } from "src/data/data-store/base/data-store-algorithm";
import { Card } from "src/data/data-structures/card/card";
import {
    TopicPath,
    TopicPathList,
    TopicPathWithWs,
} from "src/data/data-structures/deck/topic-path";
import { SRSettings } from "src/data/settings";
import { Note } from "src/note/note";
import { ParsedQuestionInfo } from "src/parser";
import {
    cyrb53,
    MultiLineTextFinder,
    splitTextIntoLineArray,
    stringTrimStart,
    TextDirection,
} from "src/utils/strings";

export enum CardType {
    SingleLineBasic,
    SingleLineReversed,
    MultiLineBasic,
    MultiLineReversed,
    Cloze,
}

export class QuestionText {
    original: string;
    topicPathWithWs: TopicPathWithWs;
    actualQuestion: string;
    textDirection: TextDirection;
    obsidianBlockId: string;
    textHash: string;

    constructor(
        original: string,
        topicPathWithWs: TopicPathWithWs,
        actualQuestion: string,
        textDirection: TextDirection,
        blockId: string,
    ) {
        this.original = original;
        this.topicPathWithWs = topicPathWithWs;
        this.actualQuestion = actualQuestion;
        this.textDirection = textDirection;
        this.obsidianBlockId = blockId;
        this.textHash = cyrb53(this.formatTopicAndQuestion());
    }

    endsWithCodeBlock(): boolean {
        return this.actualQuestion.endsWith("```");
    }

    static create(
        original: string,
        textDirection: TextDirection,
        settings: SRSettings,
    ): QuestionText {
        const [topicPathWithWs, actualQuestion, blockId] = this.splitText(original, settings);

        return new QuestionText(original, topicPathWithWs, actualQuestion, textDirection, blockId);
    }

    static splitText(
        original: string,
        settings: SRSettings,
    ): [TopicPathWithWs | null, string, string] {
        const originalWithoutSR = DataStore.getInstance().removeScheduleInfo(original);
        let actualQuestion: string = originalWithoutSR.trimEnd();

        let topicPathWithWs: TopicPathWithWs | null = null;

        const topicPath = TopicPath.getTopicPathFromCardText(originalWithoutSR);
        if (topicPath?.hasPath) {
            const [preTopicPathWs, cardText2] = stringTrimStart(originalWithoutSR);
            const cardText3: string = cardText2.replaceAll(OBSIDIAN_TAG_AT_STARTOFLINE_REGEX, "");

            let postTopicPathWs: string;
            [postTopicPathWs, actualQuestion] = stringTrimStart(cardText3);
            if (!settings.convertFoldersToDecks) {
                topicPathWithWs = new TopicPathWithWs(topicPath, preTopicPathWs, postTopicPathWs);
            }
        }

        const [strippedQuestion, blockId] = this.extractObsidianBlockId(actualQuestion);
        return [topicPathWithWs, strippedQuestion, blockId];
    }

    static extractObsidianBlockId(text: string): [string, string] {
        let question: string = text;
        let blockId: string | null = null;
        const match = text.match(OBSIDIAN_BLOCK_ID_ENDOFLINE_REGEX);
        if (match) {
            blockId = match[0].trim();
            const newLength = question.length - blockId.length;
            question = question.substring(0, newLength).trimEnd();
        }

        return [question, blockId];
    }

    formatTopicAndQuestion(): string {
        let result: string = "";
        if (this.topicPathWithWs) {
            result += this.topicPathWithWs.formatWithWs();
        }

        result += this.actualQuestion;
        return result;
    }
}
export class Question {
    note: Note;
    parsedQuestionInfo: ParsedQuestionInfo;
    topicPathList: TopicPathList;
    questionText: QuestionText;
    questionContext: string[];
    cards: Card[];
    hasChanged: boolean;

    get questionType(): CardType {
        return this.parsedQuestionInfo.cardType;
    }
    get lineNo(): number {
        return this.parsedQuestionInfo.firstLineNum;
    }

    constructor(init?: Partial<Question>) {
        Object.assign(this, init);
    }

    getHtmlCommentSeparator(settings: SRSettings, hasMetadataCallout: boolean): string {
        const sep: string =
            this.isCardCommentsOnSameLine(settings) || hasMetadataCallout ? " " : "\n";
        return sep;
    }

    isCardCommentsOnSameLine(settings: SRSettings): boolean {
        let result: boolean = settings.cardCommentOnSameLine;
        if (this.questionText.endsWithCodeBlock()) {
            result = false;
        }
        return result;
    }

    setCardList(cards: Card[]): void {
        this.cards = cards;
        this.cards.forEach((card) => (card.question = this));
    }

    formatForNote(settings: SRSettings): string {
        let result: string = this.questionText.formatTopicAndQuestion();
        const blockId: string = this.questionText.obsidianBlockId;
        const hasSchedule: boolean = this.cards.some(
            (card) => card.hasSchedule || card.isSuspended,
        );
        if (hasSchedule) {
            result = result.trimEnd();

            const scheduleHtml =
                DataStoreAlgorithm.getInstance().questionFormatScheduleAsHtmlComment(this);

            if (scheduleHtml) {
                const isScheduleInSRMetadataCallout = result.includes(SR_METADATA_CALLOUT);

                if (settings.useCalloutsForSchedulingComments && !isScheduleInSRMetadataCallout) {
                    result += `${result.endsWith("\n") ? "" : "\n"}${SR_METADATA_CALLOUT} \n> `;
                }

                if (blockId) {
                    if (
                        this.isCardCommentsOnSameLine(settings) ||
                        isScheduleInSRMetadataCallout ||
                        settings.useCalloutsForSchedulingComments
                    )
                        result += ` ${scheduleHtml} ${blockId}`;
                    else result += ` ${blockId}\n${scheduleHtml}`;
                } else {
                    result +=
                        this.getHtmlCommentSeparator(
                            settings,
                            isScheduleInSRMetadataCallout ||
                                settings.useCalloutsForSchedulingComments,
                        ) + scheduleHtml;
                }
            } else {
                if (blockId) {
                    result += ` ${blockId}`;
                }
            }
        } else {
            if (blockId) result += ` ${blockId}`;
        }
        return result;
    }

    updateQuestionWithinNoteText(noteText: string, settings: SRSettings): string {
        const originalText: string = this.questionText.original;
        const replacementText = this.formatForNote(settings);

        let newText = MultiLineTextFinder.findAndReplace(noteText, originalText, replacementText);

        if (!newText) {
            const lines = splitTextIntoLineArray(noteText);
            const origLines = splitTextIntoLineArray(originalText.trim());
            if (origLines.length > 0) {
                const startIdx = lines.findIndex((l) => l.trim() === origLines[0].trim());
                if (startIdx !== -1) {
                    let endIdx = startIdx + origLines.length - 1;
                    while (
                        endIdx + 1 < lines.length &&
                        lines[endIdx + 1].trim().startsWith("<!--SR:")
                    ) {
                        endIdx++;
                    }
                    lines.splice(
                        startIdx,
                        endIdx - startIdx + 1,
                        ...splitTextIntoLineArray(replacementText),
                    );
                    newText = lines.join("\n");
                }
            }
        }

        if (newText) {
            this.questionText = QuestionText.create(
                replacementText,
                this.questionText.textDirection,
                settings,
            );
        } else {
            console.warn(
                `updateQuestionText: Text not found: ${originalText.substring(
                    0,
                    100,
                )} in note: ${noteText.substring(0, 100)}`,
            );
            newText = noteText;
        }
        return newText;
    }

    async writeQuestion(settings: SRSettings): Promise<void> {
        const fileText: string = await this.note.file.read();

        const newText: string = this.updateQuestionWithinNoteText(fileText, settings);
        await this.note.file.write(newText);
        this.hasChanged = false;
    }

    formatTopicPathList(): string {
        return this.topicPathList.format("|");
    }

    static Create(
        settings: SRSettings,
        parsedQuestionInfo: ParsedQuestionInfo,
        noteTopicPathList: TopicPathList,
        textDirection: TextDirection,
        context: string[],
    ): Question {
        const questionText: QuestionText = QuestionText.create(
            parsedQuestionInfo.text,
            textDirection,
            settings,
        );

        let topicPathList: TopicPathList = noteTopicPathList;
        if (questionText.topicPathWithWs) {
            topicPathList = new TopicPathList([questionText.topicPathWithWs.topicPath]);
        }

        const result: Question = new Question({
            parsedQuestionInfo,
            topicPathList,
            questionText,
            questionContext: context,
            cards: undefined,
            hasChanged: false,
        });

        return result;
    }
}
