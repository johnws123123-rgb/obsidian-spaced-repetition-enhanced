import { ClozeCrafter } from "clozecraft";

import { SR_METADATA_CALLOUT } from "src/data/constants";
import { CardType } from "src/data/data-structures/card/questions/question";

export let debugParser = false;

export interface ParserOptions {
    singleLineCardSeparator: string;
    singleLineReversedCardSeparator: string;
    multilineCardSeparator: string;
    multilineReversedCardSeparator: string;
    multilineCardEndMarker: string;
    clozePatterns: string[];
}

export function setDebugParser(value: boolean) {
    debugParser = value;
}

export class ParsedQuestionInfo {
    cardType: CardType;
    text: string;

    firstLineNum: number;
    lastLineNum: number;

    constructor(cardType: CardType, text: string, firstLineNum: number, lastLineNum: number) {
        this.cardType = cardType;
        this.text = text;
        this.firstLineNum = firstLineNum;
        this.lastLineNum = lastLineNum;
    }

    isQuestionLineNum(lineNum: number): boolean {
        return lineNum >= this.firstLineNum && lineNum <= this.lastLineNum;
    }
}

function markerInsideCodeBlock(text: string, marker: string, markerIndex: number): boolean {
    let goingBack = markerIndex - 1,
        goingForward = markerIndex + marker.length;
    let backTicksBefore = 0,
        backTicksAfter = 0;

    while (goingBack >= 0) {
        if (text[goingBack] === "`") backTicksBefore++;
        goingBack--;
    }

    while (goingForward < text.length) {
        if (text[goingForward] === "`") backTicksAfter++;
        goingForward++;
    }

    return backTicksBefore % 2 === 1 && backTicksAfter % 2 === 1;
}

function hasInlineMarker(text: string, marker: string): boolean {
    if (marker.length === 0) return false;
    const markerIdx = text.indexOf(marker);
    if (markerIdx === -1) return false;
    return !markerInsideCodeBlock(text, marker, markerIdx);
}

function hasEmptyAnswer(cardType: CardType, cardText: string, options: ParserOptions): boolean {
    if (cardType !== CardType.MultiLineBasic && cardType !== CardType.MultiLineReversed) {
        return false;
    }
    const separator: string =
        cardType === CardType.MultiLineBasic
            ? options.multilineCardSeparator
            : options.multilineReversedCardSeparator;
    const textLines: string[] = cardText.split("\n");
    const separatorIdx: number = textLines.findIndex((line) => line.trim() === separator);
    return textLines.slice(separatorIdx + 1).every((line) => line.trim().length === 0);
}


const IGNORE_TABLE_MARKER_REGEX = /^%%\s*(?:skip|!|x)\s*%%$/i;
const TABLE_SEPARATOR_REGEX = /^\s*\|?[\s:-]+\|[\s|:-]*$/;

function stripIgnoredTables(rawText: string): string {
    const lines = rawText.split("\n");
    for (let i = 0; i < lines.length; i++) {
        if (!IGNORE_TABLE_MARKER_REGEX.test(lines[i].trim())) continue;

        let tableStart = -1;
        for (let j = i + 1; j < lines.length && j <= i + 2; j++) {
            const trimmed = lines[j].trim();
            if (trimmed === "") continue;
            if (trimmed.includes("|") && j + 1 < lines.length && TABLE_SEPARATOR_REGEX.test(lines[j + 1])) {
                tableStart = j;
            }
            break;
        }

        if (tableStart !== -1) {
            lines[i] = "";
            let k = tableStart;
            while (k < lines.length && lines[k].trim() !== "" && lines[k].includes("|")) {
                lines[k] = "";
                k++;
            }
            if (k < lines.length && /^<!--SR:.*-->$/.test(lines[k].trim())) {
                lines[k] = "";
            }
            i = k - 1;
        }
    }
    return lines.join("\n");
}

export function parse(text: string, options: ParserOptions): ParsedQuestionInfo[] {
    text = stripIgnoredTables(text);
    if (debugParser) {
        console.log("Text to parse:\n<<<" + text + ">>>");
    }

    const inlineSeparators = [
        { separator: options.singleLineCardSeparator, type: CardType.SingleLineBasic },
        { separator: options.singleLineReversedCardSeparator, type: CardType.SingleLineReversed },
    ];
    inlineSeparators.sort((a, b) => b.separator.length - a.separator.length);

    const cards: ParsedQuestionInfo[] = [];
    let cardText = "";
    let cardType: CardType | null = null;
    let firstLineNo = 0,
        lastLineNo: number;

    const clozecrafter = new ClozeCrafter(options.clozePatterns);
    const lines: string[] = text.replace(/\r\n/g, "\n").split("\n");
    for (let i = 0; i < lines.length; i++) {
        const currentLine = lines[i],
            currentTrimmed = lines[i].trim();

        if (
            currentLine.startsWith("<!--") &&
            !currentLine.startsWith("<!--SR:") &&
            !currentLine.startsWith("<!--SR-IO:")
        ) {
            while (i < lines.length && !lines[i].includes("-->")) i++;
            if (cardText.length === 0) {
                firstLineNo = i + 1;
            }
            continue;
        }

        const isEmptyLine = currentTrimmed.length === 0;
        const hasMultilineCardEndMarker =
            options.multilineCardEndMarker && currentTrimmed === options.multilineCardEndMarker;
        if (
            (isEmptyLine && !options.multilineCardEndMarker) ||
            (isEmptyLine && cardType === null) ||
            hasMultilineCardEndMarker
        ) {
            if (cardType) {
                if (!hasEmptyAnswer(cardType, cardText, options)) {
                    lastLineNo = i - 1;
                    cards.push(
                        new ParsedQuestionInfo(
                            cardType,
                            cardText.trimEnd(),
                            firstLineNo,
                            lastLineNo,
                        ),
                    );
                }
                cardType = null;
            }

            cardText = "";
            firstLineNo = i + 1;
            continue;
        }

        if (cardText.length > 0) {
            cardText += "\n";
        }
        cardText += currentLine.trimEnd();

        if (cardType === null) {
            for (const { separator, type } of inlineSeparators) {
                if (hasInlineMarker(currentLine, separator)) {
                    cardType = type;
                    break;
                }
            }
        }

        if (cardType === CardType.SingleLineBasic || cardType === CardType.SingleLineReversed) {
            cardText = currentLine;
            firstLineNo = i;

            if (i + 1 < lines.length && lines[i + 1].startsWith("<!--SR:")) {
                cardText += "\n" + lines[i + 1];
                i++;
            } else if (i + 1 < lines.length && lines[i + 1].startsWith(SR_METADATA_CALLOUT)) {
                for (let j = i + 1; j < lines.length; j++) {
                    cardText += "\n" + lines[j];
                    i++;
                    if (lines[j].includes("<!--SR:")) {
                        break;
                    }
                }
            }

            lastLineNo = i;
            cards.push(new ParsedQuestionInfo(cardType, cardText, firstLineNo, lastLineNo));

            cardType = null;
            cardText = "";
        } else if (currentTrimmed === options.multilineCardSeparator) {
            if (cardText.length > 1) {
                cardType = CardType.MultiLineBasic;
            }
        } else if (currentTrimmed === options.multilineReversedCardSeparator) {
            if (cardText.length > 1) {
                cardType = CardType.MultiLineReversed;
            }
        } else if (currentLine.startsWith("```") || currentLine.startsWith("~~~")) {
            const codeBlockClose = currentLine.match(/`+|~+/)[0];
            while (i + 1 < lines.length && !lines[i + 1].startsWith(codeBlockClose)) {
                i++;
                cardText += "\n" + lines[i];
            }
            cardText += "\n" + codeBlockClose;
            i++;
        } else if (
            cardType === null &&
            (clozecrafter.isClozeNote(currentLine) ||
                currentLine.includes("<!--SR-IO:") ||
                (currentLine.startsWith("|") && currentLine.endsWith("|")))
        ) {
            cardType = CardType.Cloze;
        }
    }

    if (cardType && cardText && !hasEmptyAnswer(cardType, cardText, options)) {
        lastLineNo = lines.length - 1;
        cards.push(new ParsedQuestionInfo(cardType, cardText.trimEnd(), firstLineNo, lastLineNo));
    }

    if (debugParser) {
        console.log("Parsed cards:\n", cards);
    }

    return cards;
}
