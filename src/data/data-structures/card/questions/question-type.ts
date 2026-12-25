import { ClozeCrafter, IClozeFormatter } from "clozecraft";

import { CardType } from "src/data/data-structures/card/questions/question";
import { SRSettings } from "src/data/settings";
import { findLineIndexOfSearchStringIgnoringWs } from "src/utils/strings";

interface ImageOcclusionBox {
    id: number;
    x: number;
    y: number;
    w: number;
    h: number;
}

export class CardFrontBack {
    front: string;
    back: string;

    constructor(front: string, back: string) {
        this.front = front;
        this.back = back;
    }
}

export class CardFrontBackUtil {
    static expand(
        questionType: CardType,
        questionText: string,
        settings: SRSettings,
    ): CardFrontBack[] {
        const imgMatch = questionText.match(/(!\[\[.*?\]\]|!\[.*?\]\(.*?\))/);
        const ioMatch = questionText.match(/<!--SR-IO:\s*(\[.*?\])\s*-->/);
        if (imgMatch && ioMatch) {
            try {
                const boxes = JSON.parse(ioMatch[1]) as ImageOcclusionBox[];
                const uniqueIds = Array.from(new Set(boxes.map((b) => b.id))).sort((a, b) => a - b);
                return uniqueIds.map((targetId) => {
                    const frontMasks = boxes
                        .map((box) => {
                            const cls =
                                box.id === targetId
                                    ? "sr-io-mask sr-io-target"
                                    : "sr-io-mask sr-io-other";
                            return `<div class="${cls}" style="left:${box.x}%;top:${box.y}%;width:${box.w}%;height:${box.h}%;"></div>`;
                        })
                        .join("");
                    const backMasks = boxes
                        .map((box) => {
                            if (box.id === targetId) return "";
                            return `<div class="sr-io-mask sr-io-other" style="left:${box.x}%;top:${box.y}%;width:${box.w}%;height:${box.h}%;"></div>`;
                        })
                        .join("");
                    return new CardFrontBack(
                        `<div class="sr-io-container">${imgMatch[1]}<div class="sr-io-overlay">${frontMasks}</div></div>`,
                        `<div class="sr-io-container">${imgMatch[1]}<div class="sr-io-overlay">${backMasks}</div></div>`,
                    );
                });
            } catch (e) {
                console.error("SR-IO Parse Error", e);
            }
        }

        if (questionText.includes("|") && /\|[\s-:]+\|/.test(questionText)) {
            const lines = questionText
                .trim()
                .split("\n")
                .map((l) => l.trim())
                .filter((l) => l.startsWith("|") && l.endsWith("|"));
            if (lines.length >= 3) {
                const parseRow = (r: string) =>
                    r
                        .slice(1, -1)
                        .split("|")
                        .map((c) => c.trim());
                const headers = parseRow(lines[0]);
                const cards: CardFrontBack[] = [];
                for (let i = 2; i < lines.length; i++) {
                    const cells = parseRow(lines[i]);
                    if (!cells[0]) continue;
                    for (let col = 1; col < headers.length; col++) {
                        if (!headers[col] || !cells[col] || cells[col] === "-") continue;
                        cards.push(
                            new CardFrontBack(`**${cells[0]}** — ${headers[col]}？`, cells[col]),
                        );
                    }
                }
                if (cards.length > 0) return cards;
            }
        }

        const handler: IQuestionTypeHandler = QuestionTypeFactory.create(questionType);
        return handler.expand(questionText, settings);
    }
}

export interface IQuestionTypeHandler {
    expand(questionText: string, settings: SRSettings): CardFrontBack[];
}

class QuestionTypeSingleLineBasic implements IQuestionTypeHandler {
    expand(questionText: string, settings: SRSettings): CardFrontBack[] {
        const idx: number = questionText.indexOf(settings.singleLineCardSeparator);
        const item: CardFrontBack = new CardFrontBack(
            questionText.substring(0, idx),
            questionText.substring(idx + settings.singleLineCardSeparator.length),
        );
        return [item];
    }
}

class QuestionTypeSingleLineReversed implements IQuestionTypeHandler {
    expand(questionText: string, settings: SRSettings): CardFrontBack[] {
        const idx: number = questionText.indexOf(settings.singleLineReversedCardSeparator);
        const side1: string = questionText.substring(0, idx),
            side2: string = questionText.substring(
                idx + settings.singleLineReversedCardSeparator.length,
            );
        return [new CardFrontBack(side1, side2), new CardFrontBack(side2, side1)];
    }
}

class QuestionTypeMultiLineBasic implements IQuestionTypeHandler {
    expand(questionText: string, settings: SRSettings): CardFrontBack[] {
        const questionLines = questionText.split("\n");
        const lineIdx = findLineIndexOfSearchStringIgnoringWs(
            questionLines,
            settings.multilineCardSeparator,
        );
        const side1: string = questionLines.slice(0, lineIdx).join("\n");
        const side2: string = questionLines.slice(lineIdx + 1).join("\n");
        return [new CardFrontBack(side1, side2)];
    }
}

class QuestionTypeMultiLineReversed implements IQuestionTypeHandler {
    expand(questionText: string, settings: SRSettings): CardFrontBack[] {
        const questionLines = questionText.split("\n");
        const lineIdx = findLineIndexOfSearchStringIgnoringWs(
            questionLines,
            settings.multilineReversedCardSeparator,
        );
        const side1: string = questionLines.slice(0, lineIdx).join("\n");
        const side2: string = questionLines.slice(lineIdx + 1).join("\n");
        return [new CardFrontBack(side1, side2), new CardFrontBack(side2, side1)];
    }
}

class QuestionTypeCloze implements IQuestionTypeHandler {
    expand(questionText: string, settings: SRSettings): CardFrontBack[] {
        const clozecrafter = new ClozeCrafter(settings.clozePatterns);
        const clozeNote = clozecrafter.createClozeNote(questionText);

        const clozeFormatter = settings.convertClozePatternsToInputs
            ? new QuestionTypeClozeInputFormatter()
            : new QuestionTypeClozeFormatter();

        let front: string, back: string;
        const result: CardFrontBack[] = [];
        if (clozeNote === null) return result;

        for (let i = 0; i < clozeNote.numCards; i++) {
            front = clozeNote.getCardFront(i, clozeFormatter);
            back = clozeNote.getCardBack(i, clozeFormatter);
            result.push(new CardFrontBack(front, back));
        }

        return result;
    }
}

export class QuestionTypeClozeFormatter implements IClozeFormatter {
    asking(_?: string, hint?: string): string {
        return `<span style='color:#2196f3'>${!hint ? "[...]" : `[${hint}]`}</span>`;
    }

    showingAnswer(answer: string, _?: string): string {
        return `<span style='color:#2196f3'>${answer}</span>`;
    }

    hiding(_?: string, hint?: string): string {
        return `<span style='color:var(--code-comment)'>${!hint ? "[...]" : `[${hint}]`}</span>`;
    }
}

export class QuestionTypeClozeInputFormatter implements IClozeFormatter {
    asking(answer?: string, hint?: string): string {
        return `<span style='color:#2196f3'><input class="cloze-input" type="text" size="${!answer ? 1 : answer.length}" />${!hint ? "" : `[${hint}]`}</span>`;
    }

    showingAnswer(answer: string, _?: string): string {
        return `<span class="cloze-answer" style='color:#2196f3'>${answer}</span>`;
    }

    hiding(_?: string, hint?: string): string {
        return `<span style='color:var(--code-comment)'>${!hint ? "[...]" : `[${hint}]`}</span>`;
    }
}

export class QuestionTypeFactory {
    static create(questionType: CardType): IQuestionTypeHandler {
        let handler: IQuestionTypeHandler;
        switch (questionType) {
            case CardType.SingleLineBasic:
                handler = new QuestionTypeSingleLineBasic();
                break;
            case CardType.SingleLineReversed:
                handler = new QuestionTypeSingleLineReversed();
                break;
            case CardType.MultiLineBasic:
                handler = new QuestionTypeMultiLineBasic();
                break;
            case CardType.MultiLineReversed:
                handler = new QuestionTypeMultiLineReversed();
                break;
            case CardType.Cloze:
                handler = new QuestionTypeCloze();
                break;
        }
        return handler;
    }
}
