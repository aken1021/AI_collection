/**
 * SlotOnePice 本機規則（純邏輯，不依賴 Cocos 引擎、伺服器或 IGS 共用模組）。
 *
 * 這支檔案負責「一手的結果怎麼算」：盤面亂數、角色攻防、血量、擊敗轉 Wild、相鄰連線對獎與報獎分級。
 * 畫面（SlotGameController）只能讀取這裡產生的 SpinResult 來演出，不可自行另算扣血、改盤或獎金。
 *
 * 盤面座標一律是 board[reel][row]：外層 3 個陣列是左→右三輪，內層 4 個值是每輪由上→下四列，索引從 0 開始。
 */

/** 輪數（左→右）。改這個值時，場景、SlotReelView、中獎框座標與測試都要一起改。 */
export const REEL_COUNT = 3;
/** 每輪可視列數（上→下）。 */
export const ROW_COUNT = 4;
/** 受到攻擊時防守成功的機率（80% 防守、20% 被打中）。每次實際攻擊只抽一次。 */
export const DEFAULT_DEFENSE_PROBABILITY = 0.8;
/** 所有圖騰 ID。順序必須與下方 WEIGHTS 一一對齊。 */
export const SYMBOL_IDS = [
    'M1', 'M2', 'M3', 'Symbol01', 'Symbol02', 'Symbol03', 'Symbol04', 'Symbol05', 'WILD', 'SCATTER',
] as const;
export type SymbolId = typeof SYMBOL_IDS[number];
/** 盤面：board[reel][row]。 */
export type Board = SymbolId[][];
/** player＝左方角色（依序 Symbol05 → Symbol03 → Symbol01）；opponent＝右方角色（依序 M1 → M2 → M3）。 */
export type FighterId = 'player' | 'opponent';
/** 雙方剩餘血格數（0～3）。 */
export type Health = Record<FighterId, number>;
/** 報獎分級：依整手總贏分 ÷ 押注判斷，見 winTier()。 */
export type WinTier = 'none' | 'normal' | 'big' | 'mega' | 'super';
/**
 * 指定攻防結果（測試或回放用）。
 * - 不傳 defending：由 SlotMachine 依防守機率自動抽。
 * - defending 列出的角色若被攻擊，視為防守成功；空陣列＝有攻擊就一定命中。
 */
export interface BattleOptions { defending?: readonly FighterId[]; }
/** 一次攻擊：攻擊者、被攻擊者，以及結果（hit 扣一格血／blocked 不扣血）。 */
export interface Attack { attacker: FighterId; target: FighterId; outcome: 'hit' | 'blocked'; }
/** 盤面上的一格。 */
export interface Cell { reel: number; row: number; }
/**
 * 一筆中獎。
 * - kind='ways'：symbol 從第 1 輪起、經第 2、3 輪相鄰相接（可由 Wild 替代）；ways 是連線路徑數，cells 是在中獎路徑上的格子。
 * - kind='scatter'：全盤 Scatter 達 3 個以上的額外獎，ways 固定為 0。
 */
export interface Win { symbol: SymbolId; amount: number; cells: Cell[]; kind: 'ways' | 'scatter'; ways: number; }
/** 擊敗後「角色圖騰 → WILD」的單格轉換紀錄，畫面用它標示要變身的格子。 */
export interface Transformation extends Cell { from: SymbolId; to: 'WILD'; fighter: FighterId; }
export const FIGHTERS: readonly FighterId[] = ['player', 'opponent'];
/**
 * 雙方角色輪替順序。某一方血被扣到 0（被擊敗）後，下一手開始換成清單裡的下一個角色、血量補滿 3 格；
 * 最後一個被擊敗後回到第一個。盤面上「目前角色」的圖騰數量決定誰攻擊誰，擊敗轉 Wild 也只轉目前角色的圖騰。
 */
export const FIGHTER_ROSTER: Record<FighterId, readonly SymbolId[]> = {
    player: ['Symbol05', 'Symbol03', 'Symbol01'],
    opponent: ['M1', 'M2', 'M3'],
};
/** 雙方目前角色在 FIGHTER_ROSTER 裡的索引。 */
export type Lineup = Record<FighterId, number>;
/** 開局陣容：雙方都是清單第一個角色。 */
export function startLineup(): Lineup { return { player: 0, opponent: 0 }; }
/** 陣容索引 → 雙方目前角色的圖騰。 */
export function lineupSymbols(lineup: Lineup): Record<FighterId, SymbolId> {
    return { player: FIGHTER_ROSTER.player[lineup.player], opponent: FIGHTER_ROSTER.opponent[lineup.opponent] };
}
/**
 * 這一手實際上場的陣容：上一手結束時 0 血（被擊敗）的一方換成下一個角色（循環）。
 * health 是上一手提交的血量（換人前），lineup 是上一手的陣容。
 */
export function enteringLineup(health: Health, lineup: Lineup): Lineup {
    const next = { ...lineup };
    for (const fighter of FIGHTERS) {
        const index = lineup[fighter];
        if (!Number.isInteger(index) || index < 0 || index >= FIGHTER_ROSTER[fighter].length) {
            throw new Error('Lineup index is out of the fighter roster');
        }
        if (health[fighter] === 0) next[fighter] = (index + 1) % FIGHTER_ROSTER[fighter].length;
    }
    return next;
}
/** 開局角色與其圖騰（Symbol05／M1）。角色會輪替，演出與計算請用 SpinResult.fighters 或 lineupSymbols()。 */
export const FIGHTER_SYMBOL: Record<FighterId, SymbolId> = lineupSymbols(startLineup());

/**
 * Nudge 計數：上方三個轉輪框各一個頭像，第 1 輪＝M1、第 2 輪＝M2、第 3 輪＝M3（NUDGE_IDS[reel]）。
 * - 右方目前角色（M1～M3 其中之一）擊敗左方角色：該角色 nudge +NUDGE_DEFEAT_BONUS。
 * - 同一手盤面出現 NUDGE_SCATTER_TRIGGER 個 Scatter（每輪最多一個 → 三輪各一個）：M1～M3 各 +NUDGE_SCATTER_BONUS，
 *   並觸發 nudge 玩法宣告（nudgeTriggered）。nudge 玩法本身的規格之後再補。
 * 計數跨手累積，由 SlotMachine 保存，結算時才提交（與血量相同）。
 */
export const NUDGE_IDS = ['M1', 'M2', 'M3'] as const;
export type NudgeId = typeof NUDGE_IDS[number];
export type NudgeCounts = Record<NudgeId, number>;
/** 右方角色擊敗左方角色時，該角色 nudge 增加的數量。 */
export const NUDGE_DEFEAT_BONUS = 1;
/** 觸發 nudge 玩法所需的 Scatter 數量（同一手盤面）。 */
export const NUDGE_SCATTER_TRIGGER = 3;
/** 集滿 Scatter 時，M1～M3 各自增加的 nudge 數量。 */
export const NUDGE_SCATTER_BONUS = 3;
/** 每一輪最多出現的 Scatter 數量。 */
export const MAX_SCATTER_PER_REEL = 1;
/** 一筆 nudge 增加：來源（擊敗／Scatter）、角色與數量。 */
export interface NudgeGain { source: 'defeat' | 'scatter'; id: NudgeId; amount: number; }
export function emptyNudge(): NudgeCounts { return { M1: 0, M2: 0, M3: 0 }; }
/** 圖騰若是 M1～M3 回傳對應的 NudgeId，否則 null。 */
export function nudgeIdOf(symbol: SymbolId): NudgeId | null {
    return (NUDGE_IDS as readonly string[]).includes(symbol) ? symbol as NudgeId : null;
}

/**
 * 3 連賠率，參考 WildFrontier（G1028）odds 的 3 輪值（index 2）：
 * H1=20、H2=16、H3/H4=10、LA/LK=4、LQ/LJ=2，依本遊戲原本的高低順序對應。
 * WildFrontier 的 Wild 不會出現在第 1 輪所以沒有自己的賠率；本遊戲第 1 輪可能出現 Wild，
 * 「三格都是 Wild」的連線由 WILD 支付，賠率比照最高的 M1。
 * 每一條相鄰連線（way）派彩 = bet × 賠率 ÷ WAYS_BET_UNIT。SCATTER 不參與連線，所以是 0。
 */
export const WAYS_ODDS: Record<SymbolId, number> = {
    M1: 20, M2: 16, M3: 10, Symbol05: 10, Symbol04: 4, Symbol03: 4,
    Symbol02: 2, Symbol01: 2, WILD: 20, SCATTER: 0,
};
/**
 * 押注換算單位：bet ÷ 10 視為一條連線的單位押注（類似 WildFrontier 的 line_bet）。
 * 押注 10 時每條連線剛好是整數：M1=20、M2=16、M3/Symbol05=10、Symbol04/03=4、Symbol02/01=2。
 * 相鄰連線規則下，以目前 WEIGHTS 模擬 20 萬手約 RTP 72%、中獎率 48%（試玩值，非正式數值）；
 * 改 8 約 92%（但押注 10 時低賠圖騰會四捨五入）。要調 RTP 優先改這個值或 WEIGHTS。
 */
export const WAYS_BET_UNIT = 10;
/** @deprecated 舊的橫線賠率名稱，保留給舊程式相容；請改用 WAYS_ODDS。 */
export const LINE_MULTIPLIERS = WAYS_ODDS;
/** 每格獨立抽樣的權重，與 SYMBOL_IDS 同順序，總和 62。不是正式轉輪帶。 */
const WEIGHTS = [3, 4, 5, 11, 10, 10, 9, 6, 2, 2];

/** 複製盤面（每輪各自 slice），避免外部修改影響原資料。 */
export function cloneBoard(board: Board): Board { return board.map(column => column.slice()); }

/** 檢查盤面是否為 3 輪 × 4 列、每格都是已知圖騰，且每輪 Scatter 不超過 MAX_SCATTER_PER_REEL；不合法直接丟錯。 */
export function validateBoard(value: unknown): asserts value is Board {
    if (!Array.isArray(value) || value.length !== REEL_COUNT || value.some(column =>
        !Array.isArray(column) || column.length !== ROW_COUNT ||
        column.some(symbol => !(SYMBOL_IDS as readonly unknown[]).includes(symbol)))) {
        throw new Error('Expected a valid 3-reel by 4-row symbol board');
    }
    if ((value as Board).some(column => column.filter(symbol => symbol === 'SCATTER').length > MAX_SCATTER_PER_REEL)) {
        throw new Error(`Each reel may contain at most ${MAX_SCATTER_PER_REEL} SCATTER`);
    }
}

/**
 * 依 WEIGHTS 抽一個圖騰。random 必須回傳 [0, 1)，否則丟錯（防止壞掉的亂數源默默產生偏差盤面）。
 * 作法：把 [0, 總權重) 切成各圖騰的區段，sample × 總權重 落在哪段就是哪個圖騰。
 */
export function randomSymbol(random: () => number, exclude?: SymbolId): SymbolId {
    const sample = random();
    if (!Number.isFinite(sample) || sample < 0 || sample >= 1) throw new Error('RNG must return [0, 1)');
    // exclude 的圖騰權重視為 0（用來讓同一輪不再抽出第二個 Scatter）。
    const weights = WEIGHTS.map((weight, index) => SYMBOL_IDS[index] === exclude ? 0 : weight);
    let remaining = sample * weights.reduce((sum, weight) => sum + weight, 0);
    for (let index = 0; index < SYMBOL_IDS.length; index++) {
        remaining -= weights[index];
        if (remaining < 0) return SYMBOL_IDS[index];
    }
    // 只有浮點誤差讓 remaining 剛好等於 0 時才會走到這裡，回傳任一一般圖騰即可。
    return 'Symbol04';
}

/** 產生一個完整的原始盤面（每格獨立抽樣；同一輪抽滿 MAX_SCATTER_PER_REEL 個 Scatter 後，其餘格子不再抽 Scatter）。 */
export function randomBoard(random: () => number): Board {
    return Array.from({ length: REEL_COUNT }, () => {
        const column: SymbolId[] = [];
        for (let row = 0; row < ROW_COUNT; row++) {
            const scatters = column.filter(symbol => symbol === 'SCATTER').length;
            column.push(randomSymbol(random, scatters >= MAX_SCATTER_PER_REEL ? 'SCATTER' : undefined));
        }
        return column;
    });
}

/**
 * 相鄰連線的列距上限：第 r 輪的格子只能接到第 r+1 輪「同一列或上下差 ADJACENT_ROW_STEP 列以內」的格子。
 * 1＝同列與斜對角都算相鄰（八方向相鄰）；改成 0 就變成只算同一列的水平連線。
 */
export const ADJACENT_ROW_STEP = 1;

/**
 * 一種「格子是否可走」條件下的連線路徑統計。
 * - total：從第 1 輪走到最後一輪、每一步都相鄰且每格都可走的路徑數。
 * - through[reel][row]：經過這一格的路徑數（＝從左邊走到這格的條數 × 從這格走到右邊的條數）。
 */
interface PathCount { total: number; through: number[][]; }

/**
 * 以動態規劃計算相鄰連線路徑數。
 *   left[r][row]  ＝ 從第 1 輪任一可走格出發、一路相鄰走到 (r,row) 的路徑數
 *   right[r][row] ＝ 從 (r,row) 一路相鄰走到最後一輪的路徑數
 * 兩者相乘就是「經過這格的完整路徑數」，用來判斷哪些格子真的參與中獎。
 */
function countAdjacentPaths(board: Board, walkable: (symbol: SymbolId) => boolean): PathCount {
    const last = board.length - 1;
    const near = (a: number, b: number) => Math.abs(a - b) <= ADJACENT_ROW_STEP;
    const left = board.map(column => column.map(() => 0));
    const right = board.map(column => column.map(() => 0));
    for (let reel = 0; reel <= last; reel++) {
        board[reel].forEach((symbol, row) => {
            if (!walkable(symbol)) return;
            left[reel][row] = reel === 0 ? 1 :
                left[reel - 1].reduce((sum, count, prev) => sum + (near(prev, row) ? count : 0), 0);
        });
    }
    for (let reel = last; reel >= 0; reel--) {
        board[reel].forEach((symbol, row) => {
            if (!walkable(symbol)) return;
            right[reel][row] = reel === last ? 1 :
                right[reel + 1].reduce((sum, count, next) => sum + (near(next, row) ? count : 0), 0);
        });
    }
    return {
        total: left[last].reduce((sum, count) => sum + count, 0),
        through: left.map((column, reel) => column.map((count, row) => count * right[reel][row])),
    };
}

/**
 * 相鄰連線對獎：從第 1 輪開始，往第 2、3 輪每一步都接到「相鄰」（同列或上下一列）的同一圖騰就中獎。
 *
 * - Wild 可以當任何一般圖騰（M1～M3、Symbol01～05，包含雙方角色圖騰）；Scatter 不參與連線，另外以全盤數量計。
 * - 一條「路徑」＝每輪挑一格、相鄰相接的一組 3 格。圖騰 s 的路徑數 ways＝每格都是 s 或 WILD 的路徑數，
 *   扣掉「3 格全是 WILD」的路徑；全 Wild 路徑不屬於任何一般圖騰，改由 WILD 自己支付一次，避免同一條被重複派彩。
 * - amount = round(bet × WAYS_ODDS[s] × ways ÷ WAYS_BET_UNIT)。
 * - cells 只放「至少在一條 s 的中獎路徑上」的格子；沒接上路徑的同圖騰不會被框、也不會播 Bingo。
 *
 * 例：第 1 輪第 0 列 M3、第 2 輪第 1 列 M3、第 3 輪第 2 列 M3 → 斜對角相鄰，1 way。
 *     第 1 輪第 0 列 M3、第 2 輪第 3 列 M3 → 差 3 列不相鄰，斷線不中獎。
 * Scatter 全盤 3 個以上另發 bet × 2 × (數量 − 2)，ways 記 0。
 */
export function evaluateBoard(board: Board, bet: number): Win[] {
    validateBoard(board);
    if (!Number.isFinite(bet) || bet <= 0) throw new Error('Bet must be positive');
    const wins: Win[] = [];
    const cellsWhere = (keep: (count: number) => boolean, through: number[][]) => {
        const cells: Cell[] = [];
        through.forEach((column, reel) => column.forEach((count, row) => { if (keep(count)) cells.push({ reel, row }); }));
        return cells;
    };
    // 只走 Wild 的路徑：每個一般圖騰都要扣掉這部分，最後由 WILD 支付。
    const wildPaths = countAdjacentPaths(board, symbol => symbol === 'WILD');
    // 候選圖騰：依盤面出現順序（左輪上→下，再往右）收集，Wild／Scatter 不單獨當候選。
    const candidates: SymbolId[] = [];
    board.forEach(column => column.forEach(symbol => {
        if (symbol !== 'WILD' && symbol !== 'SCATTER' && !candidates.includes(symbol)) candidates.push(symbol);
    }));
    for (const symbol of candidates) {
        if (WAYS_ODDS[symbol] <= 0) continue;
        const paths = countAdjacentPaths(board, s => s === symbol || s === 'WILD');
        const ways = paths.total - wildPaths.total;
        if (ways <= 0) continue; // 沒有路徑，或路徑全靠 Wild（交給下面的 WILD）
        // 經過這格的 s 路徑數扣掉經過這格的全 Wild 路徑數 > 0，才代表這格真的在某條 s 的中獎路徑上。
        const through = paths.through.map((column, reel) => column.map((count, row) => count - wildPaths.through[reel][row]));
        wins.push({ symbol, ways, kind: 'ways', cells: cellsWhere(count => count > 0, through),
            amount: Math.round(bet * WAYS_ODDS[symbol] * ways / WAYS_BET_UNIT) });
    }
    if (wildPaths.total > 0) {
        // 三輪 Wild 相鄰相接：全 Wild 路徑支付 WILD 賠率（擊敗保證列就是靠這一筆一定中獎）。
        wins.push({ symbol: 'WILD', ways: wildPaths.total, kind: 'ways', cells: cellsWhere(count => count > 0, wildPaths.through),
            amount: Math.round(bet * WAYS_ODDS.WILD * wildPaths.total / WAYS_BET_UNIT) });
    }
    const scatterCells: Cell[] = [];
    board.forEach((column, reel) => column.forEach((symbol, row) => {
        if (symbol === 'SCATTER') scatterCells.push({ reel, row });
    }));
    if (scatterCells.length >= 3) {
        wins.push({ symbol: 'SCATTER', ways: 0, amount: Math.round(bet * 2 * (scatterCells.length - 2)),
            kind: 'scatter', cells: scatterCells });
    }
    return wins;
}

/** 依「整手總贏分 ÷ 押注」分級：≥18 Super、≥10 Mega、≥5 Big、>0 一般中獎、0 無獎。門檻為試玩值。 */
export function winTier(amount: number, bet: number): WinTier {
    const multiplier = amount / bet;
    return multiplier >= 18 ? 'super' : multiplier >= 10 ? 'mega' : multiplier >= 5 ? 'big' : amount > 0 ? 'normal' : 'none';
}

/** 一手的完整、唯一結果。畫面與結算都只讀它，不重新計算。 */
export interface SpinResult {
    /** 遞增手號；取消也不回收。 */
    id: number;
    /** 當手押注。 */
    bet: number;
    /** 轉輪實際停出的盤面（可能已套用擊敗保證列），角色數量以它計算。 */
    landedBoard: Board;
    /** 擊敗角色圖騰轉 WILD 之後的盤面，用來計獎；沒有擊敗時與 landedBoard 相同。 */
    board: Board;
    /** 當手上場陣容（上一手被擊敗的一方已換成下一個角色）。 */
    lineup: Lineup;
    /** 當手雙方角色的圖騰（＝lineupSymbols(lineup)）；角色數量、攻防、擊敗轉 Wild 都以它計算。 */
    fighters: Record<FighterId, SymbolId>;
    /** 當手開始時換上場的一方（上一手被擊敗）；畫面在開轉時換 Spine。 */
    entered: FighterId[];
    /** 當手開始血量（上一手零血的角色＝新上場角色，已恢復 3 格）。 */
    healthBefore: Health;
    /** 當手結束應提交的血量。 */
    healthAfter: Health;
    /** landedBoard 上雙方目前角色圖騰數量；Wild 不算任何一方。 */
    counts: Record<FighterId, number>;
    /** 當手攻擊（目前最多一次；平手為空陣列）。 */
    attacks: Attack[];
    /** 真正被打中（扣血）的角色。 */
    hits: FighterId[];
    /** 被打到 0 血的角色。 */
    defeated: FighterId[];
    /** 擊敗後要轉成 WILD 的格子。 */
    transformations: Transformation[];
    /** 為被擊敗角色保留、整列放滿其圖騰的列索引（轉 WILD 後保證中獎）。 */
    guaranteedRows: Partial<Record<FighterId, number>>;
    /** 各筆中獎（Ways 與 Scatter）。 */
    wins: Win[];
    /** wins 的 amount 總和。 */
    win: number;
    /** 報獎分級。 */
    tier: WinTier;
    /** 當手開始時的 M1～M3 nudge 數量。 */
    nudgeBefore: NudgeCounts;
    /** 當手結算後應提交的 nudge 數量。 */
    nudgeAfter: NudgeCounts;
    /** 當手 nudge 增加明細（擊敗在前、Scatter 在後），畫面依此分段演出。 */
    nudgeGains: NudgeGain[];
    /** 當手集滿 Scatter，報獎後要彈出 nudge 玩法宣告頁。 */
    nudgeTriggered: boolean;
    /** nudge 玩法的完整過程（消牌、推輪、角色技能）；沒觸發時為 null。 */
    nudgeFeature: NudgeFeature | null;
    /** 整手要入帳的總贏分 = win（主遊戲）＋ nudgeFeature.win。 */
    totalWin: number;
}

/** 計算盤面上雙方目前角色圖騰的數量（與是否中獎、是否在同一列無關）。symbols 預設為開局角色。 */
export function countFighters(board: Board, symbols: Record<FighterId, SymbolId> = FIGHTER_SYMBOL): Record<FighterId, number> {
    const count = (symbol: SymbolId) => board.reduce((n, col) => n + col.filter(s => s === symbol).length, 0);
    return { player: count(symbols.player), opponent: count(symbols.opponent) };
}

/**
 * 自動抽攻防：只有真的發生攻擊（雙方數量不同）才抽一次亂數；平手不消耗亂數。
 * sample < 防守機率 → 被攻擊方防守成功；否則命中。結果以 BattleOptions 形式交給 resolveSpin。
 */
export function randomBattle(board: Board, defenseProbability: number, random: () => number,
    symbols: Record<FighterId, SymbolId> = FIGHTER_SYMBOL): BattleOptions {
    validateBoard(board);
    if (!Number.isFinite(defenseProbability) || defenseProbability < 0 || defenseProbability > 1) {
        throw new Error('Defense probability must be from 0 through 1');
    }
    const counts = countFighters(board, symbols);
    if (counts.player === counts.opponent) return { defending: [] };
    const target: FighterId = counts.player > counts.opponent ? 'opponent' : 'player';
    const sample = random();
    if (!Number.isFinite(sample) || sample < 0 || sample >= 1) throw new Error('RNG must return [0, 1)');
    return { defending: sample < defenseProbability ? [target] : [] };
}

/**
 * 由原始盤面、目前血量、陣容與攻防結果，一次算出整手的 SpinResult。步驟：
 * 1. 上一手 0 血（被擊敗）的一方換成輪替清單的下一個角色，血量恢復 3 格。
 * 2. 比較原始盤面雙方圖騰數量：多的一方攻擊少的一方；平手不攻擊。
 * 3. 套用 battle.defending 決定防守／命中；命中扣 1 格，扣到 0 列為 defeated。
 * 4. 有角色被擊敗時，挑一列（(id + index) % 4）三輪全放該角色圖騰，作為保證中獎列。
 * 5. 若插入保證列讓數量勝負顛倒，改動保證列以外的格子，維持「停輪畫面上攻擊者數量較多」。
 * 6. 把被擊敗角色在盤面上所有圖騰轉成 WILD，得到計獎盤面 board。
 * 7. 以 board 做相鄰連線對獎；並驗證保證列三格確實被某筆連線中獎涵蓋，否則視為規則錯誤直接丟錯。
 * 8. 計算 nudge：右方 M 角色擊敗左方角色 +1；Scatter 達 3 個 M1～M3 各 +3 並觸發 nudge 宣告。
 * 9. 觸發 nudge 時，以計獎盤面與累積後的 nudge 數量算出整個 nudge 玩法（resolveNudgeFeature），
 *    玩法會把 M1～M3 的 nudge 全部用完，所以 nudgeAfter 變回 0。
 * random 只在 nudge 玩法使用（推輪補圖、消牌補圖、角色技能）。
 */
export function resolveSpin(input: Board, health: Health, bet: number, id: number, battle: BattleOptions = {},
    nudge: NudgeCounts = emptyNudge(), previousLineup: Lineup = startLineup(), random: () => number = Math.random): SpinResult {
    validateBoard(input);
    for (const key of NUDGE_IDS) {
        if (!Number.isInteger(nudge[key]) || nudge[key] < 0) throw new Error('Nudge counts must be non-negative integers');
    }
    const landedBoard = cloneBoard(input);
    const healthBefore = { ...health };
    // 步驟 1：上一手被擊敗（0 血）的一方換下一個角色上場；之後所有圖騰判斷都用這手的角色。
    const lineup = enteringLineup(health, previousLineup);
    const fighters = lineupSymbols(lineup);
    const entered = FIGHTERS.filter(fighter => lineup[fighter] !== previousLineup[fighter]);
    const countOf = (board: Board) => countFighters(board, fighters);
    for (const fighter of FIGHTERS) {
        if (!Number.isInteger(healthBefore[fighter]) || healthBefore[fighter] < 0 || healthBefore[fighter] > 3) {
            throw new Error('Health must be an integer from 0 through 3');
        }
        // 步驟 1：被擊敗的角色在擊敗當手維持 0 血到報獎結束，下一手開始換新角色並補滿。
        if (healthBefore[fighter] === 0) healthBefore[fighter] = 3;
    }
    // 步驟 2：以「原始」盤面決定攻擊方向（保證列是之後才插入的）。
    const initialCounts = countOf(landedBoard);
    const winner: FighterId | null = initialCounts.player === initialCounts.opponent ? null :
        initialCounts.player > initialCounts.opponent ? 'player' : 'opponent';
    const target: FighterId = winner === 'player' ? 'opponent' : 'player';
    // 步驟 3：防守結果屬於本手結果的一部分，在血量、擊敗保證與獎金之前就決定好。
    const attacks: Attack[] = winner ? [{ attacker: winner, target,
        outcome: battle.defending?.includes(target) ? 'blocked' : 'hit' }] : [];
    const hits = attacks.filter(attack => attack.outcome === 'hit').map(attack => attack.target);
    const healthAfter = { ...healthBefore };
    hits.forEach(fighter => { healthAfter[fighter]--; });
    const defeated = hits.filter(fighter => healthAfter[fighter] === 0);
    // 步驟 4：保證列。整列三輪都放被擊敗角色的圖騰，轉 WILD 後同一列三個 WILD 水平相接 → 必定有連線獎。
    const guaranteedRows: Partial<Record<FighterId, number>> = {};
    defeated.forEach((fighter, index) => {
        const row = (id + index) % ROW_COUNT;
        guaranteedRows[fighter] = row;
        landedBoard.forEach(column => { column[row] = fighters[fighter]; });
    });
    // 步驟 5：插入保證列後，被擊敗方的圖騰可能變多，使停輪畫面上的數量看起來是它贏。
    // 保證列不動，從其他 9 格把被擊敗方圖騰（優先）或其他非攻擊方圖騰改成攻擊方圖騰，直到攻擊方嚴格較多。
    if (winner && defeated.length) {
        const reserved = Object.values(guaranteedRows);
        const available: Cell[] = [];
        landedBoard.forEach((column, reel) => column.forEach((_, row) => {
            if (!reserved.includes(row)) available.push({ reel, row });
        }));
        let counts = countOf(landedBoard);
        while (counts[winner] <= counts[target]) {
            const cell = available.find(c => landedBoard[c.reel][c.row] === fighters[target]) ||
                available.find(c => landedBoard[c.reel][c.row] !== fighters[winner]);
            if (!cell) throw new Error('Cannot preserve the stopped-board attack majority');
            landedBoard[cell.reel][cell.row] = fighters[winner];
            counts = countOf(landedBoard);
        }
    }
    // 步驟 6：被擊敗角色的所有圖騰（不只保證列）轉成 WILD。
    const board = cloneBoard(landedBoard);
    const transformations: Transformation[] = [];
    board.forEach((column, reel) => column.forEach((symbol, row) => {
        const fighter = defeated.find(candidate => fighters[candidate] === symbol);
        if (fighter) {
            transformations.push({ reel, row, from: symbol, to: 'WILD', fighter });
            column[row] = 'WILD';
        }
    }));
    // 步驟 7：計獎並自我檢查擊敗保證。
    const wins = evaluateBoard(board, bet);
    for (const fighter of defeated) {
        const row = guaranteedRows[fighter]!;
        // 某筆連線中獎的 cells 同時包含保證列在三輪上的格子，才算保證成立。
        const covered = (win: Win) => win.kind === 'ways' &&
            board.every((_, reel) => win.cells.some(cell => cell.reel === reel && cell.row === row));
        if (!wins.some(covered)) {
            throw new Error('Defeated fighter must create a winning Wild line');
        }
    }
    const win = wins.reduce((sum, item) => sum + item.amount, 0);
    // 步驟 8：nudge。右方目前角色（M1～M3）擊敗左方角色，該角色 +1；同一手 Scatter 達門檻 M1～M3 各 +3。
    const nudgeGains: NudgeGain[] = [];
    attacks.forEach(attack => {
        const nudgeId = nudgeIdOf(fighters[attack.attacker]);
        if (attack.target === 'player' && defeated.includes('player') && nudgeId) {
            nudgeGains.push({ source: 'defeat', id: nudgeId, amount: NUDGE_DEFEAT_BONUS });
        }
    });
    const scatterCount = board.reduce((n, column) => n + column.filter(symbol => symbol === 'SCATTER').length, 0);
    const nudgeTriggered = scatterCount >= NUDGE_SCATTER_TRIGGER;
    if (nudgeTriggered) NUDGE_IDS.forEach(key => nudgeGains.push({ source: 'scatter', id: key, amount: NUDGE_SCATTER_BONUS }));
    const nudgeBefore = { ...nudge };
    let nudgeAfter = { ...nudge };
    nudgeGains.forEach(gain => { nudgeAfter[gain.id] += gain.amount; });
    // 步驟 9：nudge 玩法。主遊戲的贏分已在上面算完，玩法裡的消牌贏分另外累計。
    const nudgeFeature = nudgeTriggered ? resolveNudgeFeature(board, nudgeAfter, bet, random) : null;
    if (nudgeFeature) nudgeAfter = { ...nudgeFeature.finalNudge };
    return { id, bet, landedBoard, board, lineup, fighters, entered, healthBefore, healthAfter, counts: countOf(landedBoard), attacks,
        hits: [...hits], defeated,
        transformations, guaranteedRows, wins, win, tier: winTier(win, bet),
        nudgeBefore, nudgeAfter, nudgeGains, nudgeTriggered, nudgeFeature,
        totalWin: win + (nudgeFeature ? nudgeFeature.win : 0) };
}

/*
 * ───────────────────────── Nudge 玩法 ─────────────────────────
 * 觸發後從當手計獎盤面開始，改成「消牌掉落」：
 * 1. 消牌：用與主遊戲相同的相鄰連線對獎（只看 ways，Scatter 不算）。中獎格全部消掉，同一輪剩下的圖騰往下掉，
 *    空出的上方補新圖。一直消到盤面沒有中獎為止。
 * 2. 不能消牌時推輪：從第 1 輪開始，把這一輪往下推 1 格（最下面那格推出去、最上面補新圖），該輪 nudge −1。
 *    第 1 輪用 M1 的數量、第 2 輪 M2、第 3 輪 M3（NUDGE_IDS[reel]）。
 * 3. 推完能消牌就回到 1；不能消牌時抽 NUDGE_SKILL_CHANCE（10%）發動上方角色技能，三個角色平均抽一個：
 *    - M1：隨機把 3 顆不是 WILD 的圖騰變成 WILD，而且一定能消牌。
 *    - M2：隨機挑格子改成同一個圖騰，讓盤面一定能消牌（優先只改 1 格，不行才改 2 格、3 格）。
 *    - M3：目前在推的這一輪 nudge +1。
 *    沒發動就繼續推。這一輪 nudge 用完換下一輪，第 3 輪用完玩法結束。
 * 起始盤面若本來就有中獎（主遊戲已派彩），第一次消牌只消不再派彩（paid=false），避免重複入帳。
 * 新補進來的圖騰不會出現 SCATTER（玩法中不會再觸發）。
 */
/** 推輪後不能消牌時，發動上方角色技能的機率。 */
export const NUDGE_SKILL_CHANCE = 0.1;
/** M1 技能變成 WILD 的格數。 */
export const NUDGE_M1_WILD_COUNT = 3;
/** M3 技能給目前推輪增加的 nudge。 */
export const NUDGE_M3_BONUS = 1;
/** 安全上限：玩法最多步數，避免極端亂數造成無限迴圈（正常遠低於此值）。 */
export const NUDGE_FEATURE_MAX_STEPS = 2000;
/** M2 技能可以改成的圖騰（有賠率的一般圖騰，不含 WILD／SCATTER）。 */
const NUDGE_M2_SYMBOLS: SymbolId[] = SYMBOL_IDS.filter(symbol => symbol !== 'WILD' && symbol !== 'SCATTER');

/** 技能改動的一格：原本的圖騰與改成的圖騰。 */
export interface NudgeChange extends Cell { from: SymbolId; to: SymbolId; }
/**
 * nudge 玩法的一步，board 一律是「這一步做完之後」的盤面，nudge 是這一步做完之後的剩餘數量。
 * - cascade：消牌。removed 是被消掉的格子，fills[reel] 是該輪從上方補進來的新圖（上→下）。
 * - push：第 reel 輪往下推 1 格，incoming 是從上方推進來的新圖。
 * - skill：角色技能。changes 是 M1／M2 改動的格子；M3 沒有改格子，只加 nudge。
 */
export type NudgeStep =
    | { kind: 'cascade'; reel: number; wins: Win[]; win: number; paid: boolean; removed: Cell[]; fills: SymbolId[][];
        board: Board; nudge: NudgeCounts }
    | { kind: 'push'; reel: number; incoming: SymbolId; board: Board; nudge: NudgeCounts }
    | { kind: 'skill'; id: NudgeId; reel: number; changes: NudgeChange[]; board: Board; nudge: NudgeCounts };
/** nudge 玩法完整結果。 */
export interface NudgeFeature {
    /** 玩法開始時的盤面（＝主遊戲計獎盤面）。 */
    startBoard: Board;
    /** 玩法開始時 M1～M3 的 nudge 數量（含當手 Scatter 的 +3）。 */
    startNudge: NudgeCounts;
    steps: NudgeStep[];
    /** 玩法中消牌的派彩總和（不含 paid=false 的那次）。 */
    win: number;
    finalBoard: Board;
    /** 玩法結束時的 nudge 數量（正常全部為 0）。 */
    finalNudge: NudgeCounts;
}

/** 只取相鄰連線中獎（nudge 玩法消牌用，Scatter 不算）。 */
export function waysWins(board: Board, bet: number): Win[] {
    return evaluateBoard(board, bet).filter(win => win.kind === 'ways');
}
/** 以亂數取 [0, count) 的整數索引；亂數源壞掉時丟錯。 */
function pickIndex(random: () => number, count: number): number {
    const sample = random();
    if (!Number.isFinite(sample) || sample < 0 || sample >= 1) throw new Error('RNG must return [0, 1)');
    return Math.min(count - 1, Math.floor(sample * count));
}
/** 從 count 個裡取 size 個的所有組合（索引）。盤面只有 12 格，組合數很小。 */
function combinations(count: number, size: number): number[][] {
    const result: number[][] = [];
    const walk = (start: number, picked: number[]) => {
        if (picked.length === size) { result.push(picked.slice()); return; }
        for (let index = start; index < count; index++) { picked.push(index); walk(index + 1, picked); picked.pop(); }
    };
    walk(0, []);
    return result;
}
function applyChanges(board: Board, changes: NudgeChange[]): Board {
    const next = cloneBoard(board);
    changes.forEach(change => { next[change.reel][change.row] = change.to; });
    return next;
}
/** M1 技能：在所有「3 顆非 WILD 變 WILD 後能消牌」的組合中隨機挑一組。 */
function m1Changes(board: Board, bet: number, random: () => number): NudgeChange[] {
    const cells: Cell[] = [];
    board.forEach((column, reel) => column.forEach((symbol, row) => { if (symbol !== 'WILD') cells.push({ reel, row }); }));
    const size = Math.min(NUDGE_M1_WILD_COUNT, cells.length);
    const toChanges = (combo: number[]) => combo.map(index => ({ ...cells[index], from: board[cells[index].reel][cells[index].row], to: 'WILD' as SymbolId }));
    const valid = combinations(cells.length, size).map(toChanges)
        .filter(changes => waysWins(applyChanges(board, changes), bet).length > 0);
    if (valid.length) return valid[pickIndex(random, valid.length)];
    // 理論上不會發生（每輪各一顆相鄰的 WILD 就一定連線）；保險起見仍照規格變 3 顆。
    return size ? toChanges(combinations(cells.length, size)[pickIndex(random, combinations(cells.length, size).length)]) : [];
}
/** M2 技能：找最少格數（1→2→3）改成同一個圖騰就能消牌的所有改法，隨機挑一種。 */
function m2Changes(board: Board, bet: number, random: () => number): NudgeChange[] {
    const cells: Cell[] = [];
    board.forEach((column, reel) => column.forEach((_, row) => cells.push({ reel, row })));
    for (let size = 1; size <= REEL_COUNT; size++) {
        const valid: NudgeChange[][] = [];
        for (const combo of combinations(cells.length, size)) {
            for (const symbol of NUDGE_M2_SYMBOLS) {
                const changes = combo.map(index => ({ ...cells[index], from: board[cells[index].reel][cells[index].row], to: symbol }))
                    .filter(change => change.from !== change.to);
                // 只算「每格都真的有改」的改法，避免同一種結果被較小的組合重複計入。
                if (changes.length !== size) continue;
                if (waysWins(applyChanges(board, changes), bet).length) valid.push(changes);
            }
        }
        if (valid.length) return valid[pickIndex(random, valid.length)];
    }
    // 同一列三輪改成同一圖騰一定水平相接，所以 3 格以內一定找得到；走到這裡代表規則被改壞。
    throw new Error('M2 skill could not create a winning board');
}

/**
 * 計算整個 nudge 玩法（純邏輯）。board 是起始盤面，nudge 是起始數量。
 * 回傳每一步與總派彩；畫面依 steps 依序演出。
 */
export function resolveNudgeFeature(board: Board, nudge: NudgeCounts, bet: number, random: () => number): NudgeFeature {
    validateBoard(board);
    for (const key of NUDGE_IDS) {
        if (!Number.isInteger(nudge[key]) || nudge[key] < 0) throw new Error('Nudge counts must be non-negative integers');
    }
    let current = cloneBoard(board);
    const counts = { ...nudge };
    const steps: NudgeStep[] = [];
    let win = 0;
    let reel = 0;
    let first = true;
    const fresh = () => randomSymbol(random, 'SCATTER');
    // 一直消到沒有中獎為止。
    const cascadeAll = () => {
        for (let wins = waysWins(current, bet); wins.length; wins = waysWins(current, bet)) {
            if (steps.length >= NUDGE_FEATURE_MAX_STEPS) return;
            const removed: Cell[] = [];
            wins.forEach(item => item.cells.forEach(cell => {
                if (!removed.some(other => other.reel === cell.reel && other.row === cell.row)) removed.push({ ...cell });
            }));
            const fills: SymbolId[][] = [];
            current = current.map((column, index) => {
                const survivors = column.filter((_, row) => !removed.some(cell => cell.reel === index && cell.row === row));
                const added = Array.from({ length: ROW_COUNT - survivors.length }, fresh);
                fills.push(added);
                return [...added, ...survivors];
            });
            const paid = !first;
            const amount = paid ? wins.reduce((sum, item) => sum + item.amount, 0) : 0;
            win += amount;
            steps.push({ kind: 'cascade', reel: Math.min(reel, REEL_COUNT - 1), wins, win: amount, paid, removed, fills,
                board: cloneBoard(current), nudge: { ...counts } });
            first = false;
        }
        first = false;
    };
    cascadeAll();
    while (reel < REEL_COUNT && steps.length < NUDGE_FEATURE_MAX_STEPS) {
        const id = NUDGE_IDS[reel];
        if (counts[id] <= 0) { reel++; continue; }
        // 推輪：往下推 1 格，最下面那格推出盤面，上方補一張新圖。
        const incoming = fresh();
        current[reel] = [incoming, ...current[reel].slice(0, ROW_COUNT - 1)];
        counts[id]--;
        steps.push({ kind: 'push', reel, incoming, board: cloneBoard(current), nudge: { ...counts } });
        if (waysWins(current, bet).length) { cascadeAll(); continue; }
        // 推完不能消牌：10% 發動角色技能。
        if (random() >= NUDGE_SKILL_CHANCE) continue;
        const skill = NUDGE_IDS[pickIndex(random, NUDGE_IDS.length)];
        let changes: NudgeChange[] = [];
        if (skill === 'M1') changes = m1Changes(current, bet, random);
        else if (skill === 'M2') changes = m2Changes(current, bet, random);
        else counts[id] += NUDGE_M3_BONUS;
        current = applyChanges(current, changes);
        steps.push({ kind: 'skill', id: skill, reel, changes, board: cloneBoard(current), nudge: { ...counts } });
        cascadeAll();
    }
    return { startBoard: cloneBoard(board), startNudge: { ...nudge }, steps, win, finalBoard: cloneBoard(current), finalNudge: { ...counts } };
}

/** 深層複製 nudge 玩法結果。 */
export function cloneNudgeFeature(feature: NudgeFeature): NudgeFeature {
    const cloneWin = (item: Win) => ({ ...item, cells: item.cells.map(cell => ({ ...cell })) });
    return { ...feature, startBoard: cloneBoard(feature.startBoard), startNudge: { ...feature.startNudge },
        finalBoard: cloneBoard(feature.finalBoard), finalNudge: { ...feature.finalNudge },
        steps: feature.steps.map(step => step.kind === 'cascade'
            ? { ...step, wins: step.wins.map(cloneWin), removed: step.removed.map(cell => ({ ...cell })),
                fills: step.fills.map(column => column.slice()), board: cloneBoard(step.board), nudge: { ...step.nudge } }
            : step.kind === 'push' ? { ...step, board: cloneBoard(step.board), nudge: { ...step.nudge } }
            : { ...step, changes: step.changes.map(change => ({ ...change })), board: cloneBoard(step.board), nudge: { ...step.nudge } }) };
}
