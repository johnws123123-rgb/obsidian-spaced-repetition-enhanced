import { Card } from "src/data/data-structures/card/card";
import { Question } from "src/data/data-structures/card/questions/question";
import { Deck } from "src/data/data-structures/deck/deck";
import { TopicPath } from "src/data/data-structures/deck/topic-path";
import { RepetitionItem, RepItemState } from "src/scheduling/algorithms/base/repetition-item";
import { globalRandomNumberProvider, WeightedRandomNumber } from "src/utils/numbers";

export enum RepItemOrder {
    NewFirstSequential,
    NewFirstRandom,
    DueFirstSequential,
    DueFirstRandom,
    EveryCardRandomDeckAndCard,
    DueFirstRandomDeckAndCard,
}

export function isRandomDeckAndCardOrder(order: RepItemOrder): boolean {
    return (
        order === RepItemOrder.EveryCardRandomDeckAndCard ||
        order === RepItemOrder.DueFirstRandomDeckAndCard
    );
}
export enum DeckOrder {
    PrevDeckComplete_Sequential,
    PrevDeckComplete_Random,
}

export interface IIteratorOrder {
    repItemOrder: RepItemOrder;
    deckOrder: DeckOrder;
}

export interface IDeckTreeIterator {
    get currentDeck(): Deck | null;
    get currentRepItem(): RepetitionItem | null;
    get hasCurrentCard(): boolean;
    setBaseDeck(baseDeck: Deck): void;
    setIteratorTopicPath(topicPath: TopicPath): void;
    deleteCurrentRepItemFromAllDecks(): boolean;
    deleteCurrentQuestionFromAllDecks(): boolean;
    moveCurrentRepItemToEndOfList(): void;
    nextRepItem(): boolean;
}

class SingleDeckIterator {
    deck: Deck | null = null;
    iteratorOrder: IIteratorOrder;
    preferredCardListType: RepItemState;
    cardIdx?: number | null;
    cardListType?: RepItemState;
    weightedRandomNumber: WeightedRandomNumber;
    activeTableQuestion: Question | null = null;

    get hasCurrentCard(): boolean {
        return this.cardIdx !== null && this.cardIdx !== undefined;
    }

    get currentCard(): Card | null {
        let result: Card | null = null;
        if (this.cardIdx !== null && this.cardIdx !== undefined && this.deck !== null)
            result = this.deck.getRepItem(this.cardIdx, this.cardListType);
        return result;
    }

    constructor(iteratorOrder: IIteratorOrder) {
        this.iteratorOrder = iteratorOrder;
        this.preferredCardListType = SingleDeckIterator.getCardListTypeForIterator(
            this.iteratorOrder,
        );
        this.weightedRandomNumber = WeightedRandomNumber.create();
    }

    setDeck(deck: Deck): void {
        this.deck = deck;
        this.activeTableQuestion = null;
        this.setCardListType(null);
    }

    setNewOrDueCardIdx(cardIndex: number): void {
        let cardListType: RepItemState = RepItemState.NewItem;
        let index: number = cardIndex;
        if (cardIndex >= this.deck.newRepItems.length) {
            cardListType = RepItemState.DueItem;
            index = cardIndex - this.deck.newRepItems.length;
        }
        this.setCardListType(cardListType, index);
    }

    setRepItemIdx(cardListType: RepItemState, cardIndex: number): void {
        this.setCardListType(cardListType, cardIndex);
    }

    private setCardListType(cardListType?: RepItemState, cardIdx: number | null = null): void {
        this.cardListType = cardListType;
        this.cardIdx = cardIdx;
    }

    nextCard(): boolean {
        if (isRandomDeckAndCardOrder(this.iteratorOrder.repItemOrder)) {
            this.nextRandomCard();
        } else {
            if (this.cardListType === null) {
                this.setCardListType(this.preferredCardListType);
            }

            if (!this.nextCardWithinCurrentList()) {
                if (this.cardListType === this.preferredCardListType) {
                    this.setCardListType(Deck.otherListType(this.cardListType));
                    if (!this.nextCardWithinCurrentList()) {
                        this.setCardListType(null);
                    }
                } else {
                    this.cardIdx = null;
                }
            }
        }

        return this.cardIdx !== null && this.cardIdx !== undefined;
    }

    private nextRandomCard(): void {
        const newCount: number = this.deck.newRepItems.length;
        const dueCount: number = this.deck.dueRepItems.length;
        if (newCount + dueCount > 0) {
            const weights: Partial<Record<RepItemState, number>> = {};
            const dueFirst: boolean =
                this.iteratorOrder.repItemOrder === RepItemOrder.DueFirstRandomDeckAndCard;
            if (dueCount > 0) weights[RepItemState.DueItem] = dueCount;
            if (newCount > 0 && !(dueFirst && dueCount > 0))
                weights[RepItemState.NewItem] = newCount;
            const [cardListType, index] = this.weightedRandomNumber.getRandomValues(weights);
            this.setCardListType(cardListType, index);
        } else {
            this.setCardListType(null);
        }
    }

    private nextCardWithinCurrentList(): boolean {
        const cardList: Card[] = this.deck.getRepItemListForRepItemState(this.cardListType);

        const result: boolean = cardList.length > 0;
        if (result) {
            if (this.activeTableQuestion) {
                const sameTableIdx = cardList.findIndex(
                    (c) => c.question === this.activeTableQuestion,
                );
                if (sameTableIdx !== -1) {
                    this.cardIdx = sameTableIdx;
                    return true;
                }
                this.activeTableQuestion = null;
            }

            switch (this.iteratorOrder.repItemOrder) {
                case RepItemOrder.DueFirstSequential:
                case RepItemOrder.NewFirstSequential:
                    this.cardIdx = 0;
                    break;

                case RepItemOrder.DueFirstRandom:
                case RepItemOrder.NewFirstRandom:
                    this.cardIdx = globalRandomNumberProvider.getInteger(0, cardList.length - 1);
                    break;
            }

            const pickedCard = cardList[this.cardIdx];
            if (pickedCard?.question?.questionText?.original?.includes("|")) {
                this.activeTableQuestion = pickedCard.question;
            }
        }
        return result;
    }

    moveCurrentCardToEndOfList(): void {
        this.ensureCurrentCard();
        const card = this.currentCard;
        this.deck.deleteRepItemAtIndex(this.cardIdx, this.cardListType);
        this.deck.appendRepItemToRootDeck(card);
        this.setNoCurrentCard();
    }

    setNoCurrentCard() {
        this.cardIdx = null;
    }

    ensureCurrentCard() {
        if (this.cardIdx === null || this.cardListType === null) throw new Error("no current card");
    }

    private static getCardListTypeForIterator(iteratorOrder: IIteratorOrder): RepItemState | null {
        let result: RepItemState = null;
        switch (iteratorOrder.repItemOrder) {
            case RepItemOrder.DueFirstRandom:
            case RepItemOrder.DueFirstSequential:
                result = RepItemState.DueItem;
                break;

            case RepItemOrder.NewFirstRandom:
            case RepItemOrder.NewFirstSequential:
                result = RepItemState.NewItem;
                break;
        }
        return result;
    }
}
export class DeckTreeIterator implements IDeckTreeIterator {
    private iteratorOrder: IIteratorOrder;

    private singleDeckIterator: SingleDeckIterator;
    private baseDeckTree: Deck | null = null;

    private deckArray: Deck[];
    private deckIdx?: number;

    private weightedRandomNumber: WeightedRandomNumber;

    get hasCurrentCard(): boolean {
        return (
            this.deckIdx !== null &&
            this.deckIdx !== undefined &&
            this.singleDeckIterator.hasCurrentCard
        );
    }

    get currentTopicPath(): TopicPath {
        return this.currentDeck?.getTopicPath();
    }

    get currentDeck(): Deck | null {
        if (this.deckIdx === null || this.deckIdx === undefined) return null;
        return this.deckArray[this.deckIdx];
    }

    get currentRepItem(): Card | null {
        let result: Card | null = null;
        if (
            this.deckIdx !== null &&
            this.deckIdx !== undefined &&
            this.singleDeckIterator.hasCurrentCard
        )
            result = this.singleDeckIterator.currentCard;
        return result;
    }

    get currentQuestion(): Question | null {
        return this.currentRepItem?.question || null;
    }

    constructor(iteratorOrder: IIteratorOrder, baseDeckTree: Deck | null) {
        this.singleDeckIterator = new SingleDeckIterator(iteratorOrder);
        this.iteratorOrder = iteratorOrder;
        this.weightedRandomNumber = WeightedRandomNumber.create();

        this.setBaseDeck(baseDeckTree);
    }

    setBaseDeck(baseDeck: Deck | null): void {
        this.baseDeckTree = baseDeck;
        this.singleDeckIterator.setNoCurrentCard();
    }

    setIteratorTopicPath(topicPath: TopicPath): void {
        const iteratorDeck: Deck = this.baseDeckTree.getDeck(topicPath);
        this.deckArray = DeckTreeIterator.filterForDecksWithCards(iteratorDeck.toDeckArray());
        this.setDeckIdx(null);
    }

    private static filterForDecksWithCards(sourceArray: Deck[]): Deck[] {
        const result: Deck[] = [];
        for (let idx = 0; idx < sourceArray.length; idx++) {
            const deck: Deck = sourceArray[idx];
            const hasAnyCards = deck.getRepItemCount(RepItemState.AnyItem, false) > 0;
            if (hasAnyCards) {
                result.push(deck);
            }
        }
        return result;
    }

    private setDeckIdx(deckIdx?: number): void {
        this.deckIdx = deckIdx;
        if (deckIdx !== null && deckIdx !== undefined)
            this.singleDeckIterator.setDeck(this.deckArray[deckIdx]);
    }

    nextRepItem(): boolean {
        let result: boolean = false;

        if (this.hasCurrentCard) {
            this.baseDeckTree.deleteCardFromAllDecks(this.currentRepItem, true);
        }

        if (isRandomDeckAndCardOrder(this.iteratorOrder.repItemOrder)) {
            result = this.nextCardEveryCardRandomDeck();
        } else {
            if (this.deckIdx === null || this.deckIdx === undefined) {
                this.chooseNextDeck(true);
            }
            while (this.deckIdx < this.deckArray.length) {
                if (this.singleDeckIterator.nextCard()) {
                    result = true;
                    break;
                }
                this.chooseNextDeck(false);
            }
        }
        if (!result) this.deckIdx = null;

        return result;
    }

    private chooseNextDeck(firstTime: boolean): void {
        switch (this.iteratorOrder.deckOrder) {
            case DeckOrder.PrevDeckComplete_Sequential:
                this.deckIdx = firstTime ? 0 : this.deckIdx + 1;
                break;

            case DeckOrder.PrevDeckComplete_Random: {
                const weights: Record<number, number> = {};
                let hasDeck: boolean = false;
                for (let i = 0; i < this.deckArray.length; i++) {
                    if (this.deckArray[i].getRepItemCount(RepItemState.AnyItem, false)) {
                        weights[i] = 1;
                        hasDeck = true;
                    }
                }
                if (hasDeck) {
                    const [deckIdx, _] = this.weightedRandomNumber.getRandomValues(weights);
                    this.deckIdx = deckIdx;
                } else {
                    this.deckIdx = this.deckArray.length;
                }
                break;
            }
        }

        if (this.deckIdx < this.deckArray.length) {
            this.singleDeckIterator.setDeck(this.deckArray[this.deckIdx]);
        }
    }

    private nextCardEveryCardRandomDeck(): boolean {
        const states: RepItemState[] =
            this.iteratorOrder.repItemOrder === RepItemOrder.DueFirstRandomDeckAndCard
                ? [RepItemState.DueItem, RepItemState.NewItem]
                : [RepItemState.AnyItem];

        for (const state of states) {
            const weights: Record<number, number> = {};
            for (let i = 0; i < this.deckArray.length; i++) {
                const cardCount: number = this.deckArray[i].getRepItemCount(state, false);
                if (cardCount) {
                    weights[i] = cardCount;
                }
            }
            if (Object.keys(weights).length === 0) continue;

            const [deckIdx, cardIdx] = this.weightedRandomNumber.getRandomValues(weights);
            this.setDeckIdx(deckIdx);
            if (state === RepItemState.AnyItem) {
                this.singleDeckIterator.setNewOrDueCardIdx(cardIdx);
            } else {
                this.singleDeckIterator.setRepItemIdx(state, cardIdx);
            }
            return true;
        }
        return false;
    }

    deleteCurrentQuestionFromAllDecks(): boolean {
        this.singleDeckIterator.ensureCurrentCard();

        this.baseDeckTree.deleteQuestionFromAllDecks(this.currentQuestion, false);
        this.singleDeckIterator.setNoCurrentCard();
        return this.nextRepItem();
    }

    deleteCurrentRepItemFromAllDecks(): boolean {
        this.singleDeckIterator.ensureCurrentCard();
        this.baseDeckTree.deleteCardFromAllDecks(this.currentRepItem, true);
        this.singleDeckIterator.setNoCurrentCard();
        return this.nextRepItem();
    }

    moveCurrentRepItemToEndOfList(): void {
        this.singleDeckIterator.moveCurrentCardToEndOfList();
    }

    private removeCurrentDeckIfEmpty(): void {
        if (this.currentDeck.getRepItemCount(RepItemState.AnyItem, false) === 0) {
            this.deckArray.splice(this.deckIdx, 1);

            if (this.deckIdx < this.deckArray.length) this.setDeckIdx(this.deckIdx);
        }
    }
}
