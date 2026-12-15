import { BattleOptions, Board, cloneBoard, cloneNudgeFeature, DEFAULT_DEFENSE_PROBABILITY, emptyNudge, enteringLineup, Health, Lineup,
    lineupSymbols, NudgeCounts, randomBattle, randomBoard, resolveSpin, SpinResult, startLineup } from './SlotRules';

/**
 * 本機試玩的「一手交易」管理：持有點數與已提交血量，並保證
 * - 同時只有一筆待結算（pending）的手；
 * - 押注開轉時扣一次、獎金結算時加一次，不會重複扣款或重複入帳；
 * - 只接受目前 pending 的手號結算，過期的演出流程無法結算。
 * 結果在 beginSpin() 一次算完，之後演出、snapshot、結算都不會重抽亂數。
 */

/** SPIN_PENDING：已有一手未結算；INSUFFICIENT_CREDITS：點數不足；NO_MATCHING_SPIN：結算的手號不是目前 pending。 */
export type SlotErrorCode = 'SPIN_PENDING' | 'INSUFFICIENT_CREDITS' | 'NO_MATCHING_SPIN';
/** 帶錯誤代碼的交易錯誤，讓畫面依代碼顯示訊息，不必比對英文字串。 */
export class SlotError extends Error {
    constructor(readonly code: SlotErrorCode, message: string) { super(message); this.name = 'SlotError'; }
}

export class SlotMachine {
    /** 目前點數（開轉已扣押注、尚未加上 pending 的獎金）。 */
    private credits: number;
    /** 已提交（已結算）的血量；演出中畫面顯示的血量可能已先變，但這裡要到 settleSpin 才更新。 */
    private health: Health = { player: 3, opponent: 3 };
    /** 已提交（已結算）的雙方陣容（目前角色在 FIGHTER_ROSTER 的索引）；被擊敗的一方下一手開轉才換人。 */
    private lineup: Lineup = startLineup();
    /** 已提交（已結算）的 M1～M3 nudge 數量，跨手累積。 */
    private nudge: NudgeCounts = emptyNudge();
    /** 已開轉、尚未結算的那一手。 */
    private pending: SpinResult | null = null;
    /** 已使用的最大手號；取消也不回收。 */
    private counter = 0;
    /** 最後一筆已結算的結果（停用元件時用來還原盤面）。 */
    private last: SpinResult | null = null;

    /**
     * @param initialCredits 初始試玩點數
     * @param bet 每手押注
     * @param random 亂數源，必須回傳 [0, 1)；測試可注入固定種子
     * @param defenseProbability 受攻擊時防守成功機率
     */

    constructor(initialCredits = 1000, readonly bet = 10, private random: () => number = Math.random,
        readonly defenseProbability = DEFAULT_DEFENSE_PROBABILITY) {
        if (!Number.isFinite(initialCredits) || initialCredits < 0 || !Number.isFinite(bet) || bet <= 0) {
            throw new Error('Invalid credits or bet');
        }
        if (!Number.isFinite(defenseProbability) || defenseProbability < 0 || defenseProbability > 1) {
            throw new Error('Defense probability must be from 0 through 1');
        }
        this.credits = initialCredits;
    }

    /**
     * 開始一手：產生（或使用指定的）盤面、決定攻防、算出完整結果、扣押注並建立 pending。
     * @param board 指定原始盤面（測試／回放用）；不傳則依權重亂數產生
     * @param battle 指定攻防結果；不傳 defending 則自動依防守機率抽
     * 任何一步丟錯時都不會扣款、不會建立 pending、手號也不會前進。
     */
    beginSpin(board?: Board, battle: BattleOptions = {}): SpinResult {
        if (this.pending) throw new SlotError('SPIN_PENDING', 'A spin is already in progress');
        if (this.credits < this.bet) throw new SlotError('INSUFFICIENT_CREDITS', 'Not enough trial credits');
        const input = board || randomBoard(this.random);
        // 明確指定的攻防結果優先於亂數；空陣列代表「有攻擊就一定命中」，也算明確指定。
        // 攻防方向要用這手實際上場的角色圖騰判斷（上一手被擊敗的一方已換人）。
        const fighters = lineupSymbols(enteringLineup(this.health, this.lineup));
        const reaction = battle.defending === undefined
            ? randomBattle(input, this.defenseProbability, this.random, fighters) : battle;
        const result = resolveSpin(input, this.health, this.bet, this.counter + 1, reaction, this.nudge, this.lineup,
            this.random);
        this.counter++;
        this.credits -= this.bet;
        // 內部保存與回傳都用複本，畫面改動回傳物件不會影響權威的 pending 資料。
        this.pending = this.copy(result);
        return this.copy(result);
    }

    /** 結算目前 pending：加上總獎金（主遊戲＋nudge 玩法）、提交 healthAfter、陣容與 nudgeAfter、記錄為 last。只能結算一次。 */
    settleSpin(id: number): SpinResult {
        if (!this.pending || this.pending.id !== id) throw new SlotError('NO_MATCHING_SPIN', 'No matching pending spin');
        this.credits += this.pending.totalWin;
        this.health = { ...this.pending.healthAfter };
        this.lineup = { ...this.pending.lineup };
        this.nudge = { ...this.pending.nudgeAfter };
        this.last = this.copy(this.pending);
        this.pending = null;
        return this.copy(this.last);
    }

    /** 取消目前 pending 並退回押注（停用元件或演出出錯時用）；沒有 pending 時不做事，重複呼叫不會重複退款。 */
    cancelSpin(): void {
        if (!this.pending) return;
        this.credits += this.pending.bet;
        this.pending = null;
    }

    /** 回傳目前狀態的複本（給預覽 API 與畫面讀取），不會改動內部資料。 */
    snapshot() {
        return { credits: this.credits, bet: this.bet, defenseProbability: this.defenseProbability,
            health: { ...this.health }, lineup: { ...this.lineup }, fighters: lineupSymbols(this.lineup),
            nudge: { ...this.nudge }, spinCount: this.counter,
            busy: !!this.pending, pending: this.pending ? this.copy(this.pending) : null,
            last: this.last ? this.copy(this.last) : null };
    }

    /** 深層複製 SpinResult（所有陣列與物件都重建），避免外部持有內部參考。 */
    private copy(result: SpinResult): SpinResult {
        return { ...result, board: cloneBoard(result.board), landedBoard: cloneBoard(result.landedBoard),
            lineup: { ...result.lineup }, fighters: { ...result.fighters }, entered: result.entered.slice(),
            healthBefore: { ...result.healthBefore }, healthAfter: { ...result.healthAfter },
            counts: { ...result.counts }, attacks: result.attacks.map(attack => ({ ...attack })),
            hits: result.hits.slice(), defeated: result.defeated.slice(),
            guaranteedRows: { ...result.guaranteedRows }, transformations: result.transformations.map(cell => ({ ...cell })),
            wins: result.wins.map(win => ({ ...win, cells: win.cells.map(cell => ({ ...cell })) })),
            nudgeBefore: { ...result.nudgeBefore }, nudgeAfter: { ...result.nudgeAfter },
            nudgeGains: result.nudgeGains.map(gain => ({ ...gain })),
            nudgeFeature: result.nudgeFeature ? cloneNudgeFeature(result.nudgeFeature) : null };
    }
}
