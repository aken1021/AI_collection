import { _decorator, Button, Color, Component, EventKeyboard, Graphics, input, Input,
    KeyCode, Label, Mask, Node, sp, Sprite, SpriteFrame, UITransform, UIOpacity, Vec3 } from 'cc';
import { PREVIEW } from 'cc/env';
import { BattleOptions, Board, Cell, FIGHTER_ROSTER, FIGHTER_SYMBOL, FighterId, Health, NUDGE_IDS, NUDGE_SCATTER_TRIGGER, NudgeCounts,
    NudgeGain, NudgeId, NudgeStep, SpinResult, SymbolId } from '../../SlotModule/SlotRules';
import { SlotError, SlotMachine } from '../../SlotModule/SlotMachine';
import { BattleHealthBar } from './BattleHealthBar';
import { BattleIdleController } from './BattleIdleController';
import { DefeatParticleFx, PARTICLE_PALETTE, ParticlePalette } from './DefeatParticleFx';
import { FighterEntranceFx } from './FighterEntranceFx';
import { PrewinSettings, SlotReelView } from './SlotReelView';

/**
 * SlotOnePice 主流程控制器（掛在 Canvas/root/Game）。
 *
 * 職責：接收 SPIN／空白鍵／預覽 API → 向 SlotMachine 取得當手唯一結果 → 依序演出
 *       （轉輪 → 角色數量 → 攻防 → 擊敗轉 Wild → 中獎 Bingo／大獎）→ 演出完才 settleSpin 結算。
 * 原則：不自行計算扣血、改盤或獎金，所有數字都來自 SpinResult。
 *
 * 取消保護：每手有一個 token（= 開轉時的 epoch）。停用元件、例外收尾都會 epoch++，
 * 所有 await 之後都會比對 token，舊手的 async 流程就不會再改畫面或結算。
 */
const { ccclass, property } = _decorator;
const GOLD = new Color(255, 211, 103);
const WHITE = new Color(242, 246, 255);
const NAVY = new Color(10, 23, 44, 245);
/** 新角色上場（換 Spine 後）淡入的秒數。 */
const FIGHTER_ENTER_SECONDS = 0.4;
/**
 * 中獎 Bingo：中獎格每 BINGO_PULSE_SECONDS 秒「放大→縮回原大小」一次，一直循環到下一手開轉才停。
 * 流程上先等 BINGO_LEAD_PULSES 次（讓玩家看清楚中獎格）才進大獎面板或結算，之後動畫繼續播。
 */
const BINGO_PULSE_SECONDS = 2;
const BINGO_LEAD_PULSES = 1;
/** 聽牌時第 3 輪亮框呼吸與 Scatter 循環放大的週期（秒），維持較快節奏營造緊張感，與 Bingo 分開調。 */
const PREWIN_PULSE_SECONDS = 0.5;
const BINGO_SCALE_UP = 0.22;
/** 聽牌時壓暗非 Scatter 格子的顏色（乘色）。 */
const PREWIN_DIM_COLOR = new Color(105, 105, 115, 255);
/** 中獎時壓暗「沒中獎」格子的顏色（乘色），讓中獎格更突出；持續到下一手開轉。 */
const WIN_DIM_COLOR = new Color(95, 95, 105, 255);
/** 上方三個 nudge 頭像框的 Y（WheelEffectsRoot 座標）：轉輪遮罩頂 324 與外框頂 380 之間的木框橫條中央。 */
const NUDGE_BAR_Y = 352;
/** nudge 數量增加時頭像框「彈一下」的秒數與最大放大量。 */
const NUDGE_PULSE_SECONDS = 0.45;
const NUDGE_SCALE_UP = 0.35;
/** nudge 宣告頁最短停留（避免同一下點擊直接關掉）與自動進入的秒數。 */
const NUDGE_INTRO_MIN_SECONDS = 0.4;
const NUDGE_INTRO_AUTO_SECONDS = 4;
/**
 * nudge 玩法演出時間（遊戲時間，秒）：
 * 開場停留 → 每次消牌：框出中獎格並 Bingo 停 NUDGE_CLEAR_SHOW → 縮小消失 NUDGE_VANISH → 掉落補牌 NUDGE_DROP；
 * 每次推輪 NUDGE_PUSH，推完停 NUDGE_AFTER_PUSH；角色技能：角色彈跳停 NUDGE_SKILL_CALL → 光球飛 NUDGE_SKILL_FLIGHT
 * 打到要變的牌（M1／M2）或該輪頭像（M3）並炸開，同一刻換牌／加 nudge → 停 NUDGE_SKILL_SHOW；
 * 結束停留 NUDGE_OUTRO 後收起靜態圖、角色回到戰鬥區。
 */
const NUDGE_FEATURE_INTRO = 0.6;
const NUDGE_CLEAR_SHOW = 0.7;
const NUDGE_VANISH = 0.22;
const NUDGE_DROP = 0.38;
const NUDGE_PUSH = 0.35;
const NUDGE_AFTER_PUSH = 0.25;
const NUDGE_SKILL_CALL = 0.35;
const NUDGE_SKILL_FLIGHT = 0.6;
const NUDGE_SKILL_SHOW = 0.6;
const NUDGE_OUTRO = 1.2;
/** nudge 玩法上方靜態圖的排列（左→右）：M2、M1、M3，M1 在中間放大。 */
const NUDGE_CAST_ORDER: NudgeId[] = ['M2', 'M1', 'M3'];
/** 角色技能發動時標示格子的顏色（粉紅，與 Scatter 框同色系）。 */
const NUDGE_SKILL_COLOR = new Color(255, 120, 230);
/** 角色技能光球的顏色：M1 紅橘、M2 綠、M3 金黃（glow＝外暈與拖尾，core＝中心亮點）。 */
const NUDGE_SKILL_PALETTE: Record<NudgeId, ParticlePalette> = {
    M1: { glow: new Color(255, 104, 40), core: new Color(255, 236, 200) },
    M2: { glow: new Color(70, 220, 110), core: new Color(220, 255, 226) },
    M3: { glow: new Color(255, 200, 50), core: new Color(255, 248, 210) },
};
/**
 * Big／Mega／Super Win 彈窗時間軸（遊戲時間，秒）：
 * 彈出（從小放大衝過頭再縮回原大小）→ 跑分（0 跑到贏分）→ 停留 → 縮小淡出消失。
 * 點擊彈窗或空白鍵：跑分中＝直接跳到最終分數；停留中＝立刻開始消失。
 */
const AWARD_IN_SECONDS = 0.5;
const AWARD_COUNT_SECONDS = 5;
const AWARD_HOLD_SECONDS = 1;
const AWARD_OUT_SECONDS = 0.5;
/** 彈出時衝過頭的最大倍率（之後縮回 1）。 */
const AWARD_POP_SCALE = 1.15;
/** 0 血角色的透明度（目前沒有正式倒地動作，用半透明表示）。 */
const DEFEATED_OPACITY = 95;
/** 擊敗演出：角色淡出秒數、淡出開始後多久射出粒子、粒子飛到目標格的秒數（全部同時抵達、炸開並同時變牌）。 */
const DEFEAT_FADE_SECONDS = 0.6;
const DEFEAT_LAUNCH_DELAY = 0.12;
const DEFEAT_FLIGHT_SECONDS = 0.7;
/** 自動轉：按住 SPIN 超過這個秒數（實際時間，不受預覽速度影響）彈出手數選單；未達就當一般點擊。 */
const LONG_PRESS_SECONDS = 0.5;
/** 自動轉手數選項；Infinity＝無限（直到手動停止、點數不足或觸發 NUDGE）。 */
const AUTO_SPIN_OPTIONS = [20, 50, Infinity];
/**
 * 自動轉的「快速收尾」只用在沒中獎與一般中獎（非 Big／Mega／Super、沒有擊敗、沒有觸發 NUDGE）：
 * 停輪後立即結算，沒中獎等 AUTO_SPIN_GAP_NO_WIN_SECONDS、一般中獎等 AUTO_SPIN_GAP_WIN_SECONDS 就開下一手。
 * 擊敗（飛粒子變 Wild）、大獎面板、NUDGE 宣告不能取消，照完整流程演完，結算後再等 AUTO_SPIN_GAP_AFTER_SHOW_SECONDS。
 * 秒數都是遊戲時間。
 */
const AUTO_SPIN_GAP_NO_WIN_SECONDS = 0.25;
const AUTO_SPIN_GAP_WIN_SECONDS = 1.0;
const AUTO_SPIN_GAP_AFTER_SHOW_SECONDS = 0.25;

@ccclass('SlotGameController')
export class SlotGameController extends Component {
    @property(Node) reel1Root: Node = null!;
    @property(Node) reel2Root: Node = null!;
    @property(Node) reel3Root: Node = null!;
    private reels: Node[] = [];
    @property(Node) battleRoot: Node = null!;
    @property(Node) playerHealthNode: Node = null!;
    @property(Node) opponentHealthNode: Node = null!;
    @property(Node) wheelEffectsRoot: Node = null!;
    @property(Node) foregroundEffectsRoot: Node = null!;
    @property(Node) gameBarRoot: Node = null!;
    @property(SpriteFrame) m1Frame: SpriteFrame = null!;
    @property(SpriteFrame) m2Frame: SpriteFrame = null!;
    @property(SpriteFrame) m3Frame: SpriteFrame = null!;
    @property(SpriteFrame) symbol01Frame: SpriteFrame = null!;
    @property(SpriteFrame) symbol02Frame: SpriteFrame = null!;
    @property(SpriteFrame) symbol03Frame: SpriteFrame = null!;
    @property(SpriteFrame) symbol04Frame: SpriteFrame = null!;
    @property(SpriteFrame) symbol05Frame: SpriteFrame = null!;
    @property(SpriteFrame) wildFrame: SpriteFrame = null!;
    @property(SpriteFrame) scatterFrame: SpriteFrame = null!;
    /*
     * 角色輪替用的 Spine（順序見 SlotRules.FIGHTER_ROSTER：左 Symbol05 → Symbol03 → Symbol01、右 M1 → M2 → M3）。
     * 血被扣到 0 的一方，下一手開轉時把同一個 Spine 節點換成下一個角色的 SkeletonData（位置、大小沿用場景設定）。
     */
    @property({ type: sp.SkeletonData, tooltip: '左方第 1 個角色 Symbol05 的戰鬥 Spine' })
    symbol05Spine: sp.SkeletonData = null!;
    @property({ type: sp.SkeletonData, tooltip: '左方第 2 個角色 Symbol03 的戰鬥 Spine' })
    symbol03Spine: sp.SkeletonData = null!;
    @property({ type: sp.SkeletonData, tooltip: '左方第 3 個角色 Symbol01 的戰鬥 Spine' })
    symbol01Spine: sp.SkeletonData = null!;
    @property({ type: sp.SkeletonData, tooltip: '右方第 1 個角色 M1 的戰鬥 Spine' })
    m1Spine: sp.SkeletonData = null!;
    @property({ type: sp.SkeletonData, tooltip: '右方第 2 個角色 M2 的戰鬥 Spine' })
    m2Spine: sp.SkeletonData = null!;
    @property({ type: sp.SkeletonData, tooltip: '右方第 3 個角色 M3 的戰鬥 Spine' })
    m3Spine: sp.SkeletonData = null!;
    /*
     * 聽牌（第 1、2 輪都停出 SCATTER → 第 3 輪聽牌）參數。全部是 @property，可直接在編輯器的 Game 節點上調。
     * 第 3 輪從聽牌開始到停穩 ≈ prewinDuration + 2 × 846 ÷ prewinSlowSpeed（從最低速度整段等減速換入結果圖並停住）+ 0.2 秒回彈。
     */
    @property({ tooltip: '聽牌多轉的秒數：從第 2 輪停穩開始算，到第 3 輪開始換結果圖為止' })
    prewinDuration = 2;
    @property({ tooltip: '聽牌前段維持一般轉速（1600 px/秒）的比例，其餘時間平滑煞到最低速度', range: [0, 0.95, 0.05], slide: true })
    prewinHoldRatio = 0.15;
    @property({ tooltip: '聽牌煞完後的最低速度（px/秒）；之後從這個速度整段等減速換入結果圖並停住（越低停得越久）。60～1600' })
    prewinSlowSpeed = 600;
    @property({ tooltip: '聽牌期間 Game 節點拉近的倍率（1 = 不縮放）' })
    prewinZoom = 1.04;
    @property({ tooltip: '聽牌開始拉近的秒數（sineIn）' })
    prewinZoomInSeconds = 0.4;
    @property({ tooltip: '第 3 輪停穩後彈回原大小的秒數（quartIn：前段幾乎不動、尾段猛彈）' })
    prewinZoomOutSeconds = 0.25;

    private machine = new SlotMachine();
    private views: SlotReelView[] = [];
    private frames!: Record<SymbolId, SpriteFrame>;
    private battle!: BattleIdleController;
    private creditsLabel!: Label;
    private winLabel!: Label;
    private statusLabel!: Label;
    private countBadges!: Record<FighterId, { node: Node; label: Label; icon: Sprite }>;
    /** 角色圖騰 → 戰鬥 Spine 資料（由上方六個 @property 組成）。 */
    private fighterSpines: Partial<Record<SymbolId, sp.SkeletonData>> = {};
    /** 畫面上目前顯示的雙方角色（Spine 節點名稱為 `${圖騰}_BattleSpine`）。 */
    private shownFighters: Record<FighterId, SymbolId> = { ...FIGHTER_SYMBOL };
    private bingoLayer!: Node;
    private bingoElapsed = -1;
    /** 中獎時被壓暗的轉輪格 Sprite，clearBingo 時還原成白色。 */
    private bingoDimmed: Sprite[] = [];
    private spinButton!: Button;
    private spinLabel!: Label;
    private highlights!: Graphics;
    private award!: Node;
    private awardImage!: Sprite;
    private awardTitle!: Label;
    private awardAmount!: Label;
    private awardSkipped = false;
    /** 彈窗卡片（彈出／縮小用）與整個彈窗的透明度（含深色遮罩，淡入淡出用）。 */
    private awardCard!: Node;
    private awardOpacity!: UIOpacity;
    /** 以遊戲幀時間推進的補間（大獎彈窗用）；token 過期或 resetRound 時以 false 結束。 */
    private tweens: { token: number; elapsed: number; duration: number; step: (t: number) => void;
        until?: () => boolean; resolve: (ok: boolean) => void }[] = [];
    /** 上方三個轉輪框的 M1～M3 頭像＋nudge 數量。 */
    private nudgeBadges!: Record<NudgeId, { node: Node; label: Label }>;
    /** 畫面目前顯示的 nudge 數量（演出中逐段增加；模型要到結算才提交）。 */
    private displayedNudge: NudgeCounts = { M1: 0, M2: 0, M3: 0 };
    private nudgePulses: { node: Node; elapsed: number }[] = [];
    /** M1～M3 靜態圖合成的 nudge 玩法宣告頁。 */
    private nudgeIntro!: Node;
    private nudgeIntroCounts!: Record<NudgeId, Label>;
    private nudgeIntroSkipped = false;
    /** nudge 玩法期間上方的 M2／M1／M3 靜態圖（取代戰鬥角色與血條），以及技能發動時的字樣。 */
    private nudgeCast!: Node;
    private nudgeCastImages!: Record<NudgeId, { node: Node; burst: Label }>;
    /** nudge 玩法目前在推的那一輪外框。 */
    private nudgeReelFrame!: Node;
    /** 擊敗時從角色射向變牌格的粒子特效（ForegroundEffectsRoot 最上層）。 */
    private defeatFx!: DefeatParticleFx;
    private defeatFxNode!: Node;
    /** 新角色登場特效（光柱、腳下光環、閃光、火花＋角色彈出）。 */
    private entranceFx!: FighterEntranceFx;
    /** 進行中的角色淡出。 */
    private fades: { opacity: UIOpacity; from: number; to: number; elapsed: number; duration: number }[] = [];
    /** 流程階段字串（ready／spinning／battle／transforming／award），給預覽 API snapshot 判讀。 */
    private phase = 'ready';
    private epoch = 0;
    private busy = false;
    private initialized = false;
    /** 預覽測試用的整體速度倍率（0.25～20），同時影響轉輪、等待與戰鬥動作。 */
    private speed = 1;
    /** 以遊戲幀時間倒數的等待（取代 setTimeout，才能被 speed 加速、被取消，也不受背景分頁計時器影響）。 */
    private waiters: { remaining: number; resolve: (ok: boolean) => void }[] = [];
    private testApi: unknown;
    /** 聽牌：第 3 輪外框光暈、停在第 1、2 輪的 Scatter 複本（循環放大）、Game 節點原始 scale 與縮放動畫。 */
    private prewinGlow!: Node;
    private prewinLayer!: Node;
    private prewinElapsed = -1;
    private prewinDimmed: Sprite[] = [];
    private baseScale = new Vec3(1, 1, 1);
    private zoomAnim: { from: number; to: number; elapsed: number; duration: number; ease: (t: number) => number } | null = null;
    /*
     * 自動轉（長按 SPIN 彈出 20／50／無限）。
     * autoActive：是否在自動轉；autoLeft：這手之後還剩幾手（Infinity＝無限）。
     * autoSession：每次開始或停止自動轉就 +1，舊的自動轉迴圈看到不一致就結束，不會兩個迴圈同時跑。
     * holdElapsed：SPIN 按住的秒數（-1＝沒按住）；holdTriggered：這次按住已彈出選單，放開時不要再當成點擊。
     */
    private autoActive = false;
    private autoLeft = 0;
    private autoSession = 0;
    private autoMenu!: Node;
    private holdElapsed = -1;
    private holdTriggered = false;

    start(): void {
        this.reels = [this.reel1Root, this.reel2Root, this.reel3Root];
        this.frames = { M1: this.m1Frame, M2: this.m2Frame, M3: this.m3Frame,
            Symbol01: this.symbol01Frame, Symbol02: this.symbol02Frame, Symbol03: this.symbol03Frame,
            Symbol04: this.symbol04Frame, Symbol05: this.symbol05Frame, WILD: this.wildFrame, SCATTER: this.scatterFrame };
        if (this.reels.length !== 3 || Object.values(this.frames).some(frame => !frame)) {
            throw new Error('SlotGameController requires three reels and all ten SpriteFrames');
        }
        this.fighterSpines = { Symbol05: this.symbol05Spine, Symbol03: this.symbol03Spine, Symbol01: this.symbol01Spine,
            M1: this.m1Spine, M2: this.m2Spine, M3: this.m3Spine };
        const missingSpine = (['player', 'opponent'] as FighterId[])
            .flatMap(fighter => FIGHTER_ROSTER[fighter]).filter(symbol => !this.fighterSpines[symbol]);
        if (missingSpine.length) throw new Error(`SlotGameController is missing battle Spine data: ${missingSpine.join(', ')}`);
        this.views = this.reels.map(root => new SlotReelView(root, this.frames));
        // 聽牌拉近以場景上設定的 scale 為基準（不一定是 1），在任何縮放動畫開始前記下。
        this.baseScale = this.node.scale.clone();
        this.battle = this.battleRoot.getComponent(BattleIdleController)!;
        this.battle.gameplayManaged = true;
        this.createHud();
        this.createAward();
        this.highlights = this.makeNode('WinningCells', this.wheelEffectsRoot, 600, 760).addComponent(Graphics);
        // 中獎圖騰的放大演出放在盤面最上層（遮罩、外框與中獎框之上），放大時不會被裁切或蓋住。
        this.bingoLayer = this.makeNode('BingoLayer', this.wheelEffectsRoot, 600, 760);
        this.createPrewin();
        this.createCountBadges();
        this.createNudgeCounters();
        this.createNudgeIntro();
        this.createNudgeStage();
        this.defeatFxNode = this.makeNode('DefeatParticles', this.foregroundEffectsRoot, 720, 1280);
        this.defeatFx = new DefeatParticleFx(this.defeatFxNode.addComponent(Graphics));
        // 登場特效分兩層：後層插在 BattleRoot 最底（角色後面），前層放最上（角色與血條前面）。
        const battleSize = this.battleRoot.getComponent(UITransform)!.contentSize;
        const entranceBack = this.makeNode('EntranceFxBack', this.battleRoot, battleSize.width, battleSize.height);
        entranceBack.setSiblingIndex(0);
        const entranceFront = this.makeNode('EntranceFxFront', this.battleRoot, battleSize.width, battleSize.height);
        this.entranceFx = new FighterEntranceFx(entranceBack.addComponent(Graphics), entranceFront.addComponent(Graphics),
            this.battleRoot.getComponent(UITransform)!);
        this.initialized = true;
        this.presentFighters(this.machine.snapshot().fighters, false);
        this.setHealth({ player: 3, opponent: 3 });
        this.setNudge(this.machine.snapshot().nudge);
        this.updateCredits();
        this.bindInput();
        if (PREVIEW) {
            this.testApi = { snapshot: () => this.snapshot(), spin: (board?: Board, battle?: BattleOptions) => this.spin(board, battle),
                setSpeed: (speed: number) => { this.speed = Math.max(0.25, Math.min(20, speed)); },
                autoSpin: (count: number) => this.startAutoSpin(count), stopAutoSpin: () => this.stopAutoSpin(),
                openAutoMenu: () => this.openAutoMenu() };
            (globalThis as any).__slotGame = this.testApi;
        }
    }

    onEnable(): void { if (this.initialized) this.bindInput(); }
    onDisable(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKey, this);
        this.resetRound();
    }
    /** 讓目前這手失效、退回押注，畫面回到已結算狀態（停用元件或演出途中發生例外時使用）。 */
    private resetRound(): void {
        this.epoch++;
        this.views.forEach(view => view.cancel());
        this.waiters.splice(0).forEach(waiter => waiter.resolve(false));
        this.tweens.splice(0).forEach(tween => tween.resolve(false));
        this.machine.cancelSpin();
        this.busy = false;
        // 取消或例外收尾時一併結束自動轉，避免退款後又自動開下一手。
        this.autoActive = false;
        this.autoSession++;
        this.holdElapsed = -1;
        if (this.initialized) {
            this.award.active = false;
            this.nudgeIntro.active = false;
            this.exitNudgeStage();
            this.autoMenu.active = false;
            this.phase = 'ready';
            this.refreshSpinButton();
            this.clearBingo();
            this.endPrewin(true);
            this.highlights.clear();
            this.defeatFx.clear();
            this.entranceFx.clear();
            this.fades = [];
            const snapshot = this.machine.snapshot();
            // 上一手有 nudge 玩法時，盤面停在玩法結束的樣子。
            const lastBoard = snapshot.last ? snapshot.last.nudgeFeature?.finalBoard ?? snapshot.last.board : null;
            if (lastBoard) this.views.forEach((view, reel) => view.setSymbols(lastBoard[reel]));
            this.presentFighters(snapshot.fighters, false);
            this.setHealth(snapshot.health);
            this.setNudge(snapshot.nudge);
            this.updateCredits();
        }
    }
    onDestroy(): void {
        if ((globalThis as any).__slotGame === this.testApi) delete (globalThis as any).__slotGame;
    }

    /** 每幀推進轉輪、Bingo 動畫與等待計時；dt 上限 0.06 秒，避免切回分頁時一次跳太多。 */
    update(delta: number): void {
        // 長按判定用實際時間（不乘預覽速度），手感才不會跟著加速變短。
        if (this.holdElapsed >= 0) {
            this.holdElapsed += delta;
            if (this.holdElapsed >= LONG_PRESS_SECONDS) {
                this.holdElapsed = -1;
                this.holdTriggered = true;
                this.openAutoMenu();
            }
        }
        const dt = Math.min(delta, 0.06) * this.speed;
        this.views.forEach(view => view.update(dt));
        this.updateBingo(dt);
        this.updatePrewin(dt);
        this.updateNudgePulses(dt);
        this.updateFades(dt);
        if (this.defeatFx) this.defeatFx.update(dt);
        if (this.entranceFx) this.entranceFx.update(dt);
        this.updateTweens(dt);
        const pending = this.waiters.splice(0);
        pending.forEach(waiter => {
            waiter.remaining -= dt;
            if (waiter.remaining <= 0) waiter.resolve(true);
            else this.waiters.push(waiter);
        });
    }

    public async spin(board?: Board, battle: BattleOptions = {}): Promise<SpinResult | null> {
        if (!this.initialized || this.busy || !this.enabledInHierarchy) return null;
        let result: SpinResult;
        try { result = this.machine.beginSpin(board, battle); }
        catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            this.statusLabel.string = error instanceof SlotError && error.code === 'INSUFFICIENT_CREDITS'
                ? '試玩點數不足' : `無法開始：${message}`;
            return null;
        }
        // 到這裡押注已扣、pending 已建立；從此任何結束路徑都必須是「結算」或「取消退款」其中之一。
        const token = ++this.epoch;
        try {
            return await this.playRound(result, token);
        } catch (error) {
            // 演出途中的非預期例外：不能讓 busy 永遠卡住，也不能結算半套結果。
            console.error('[SlotGameController] spin failed', error);
            if (token === this.epoch) {
                this.resetRound();
                this.statusLabel.string = '本手發生錯誤，已退回押注';
            }
            return null;
        }
    }

    /**
     * 依 SpinResult 播完整手演出，最後結算。每個 await 之後若 token 已過期（被取消）就回傳 null，不再碰畫面。
     * phase：spinning → battle → transforming（只有擊敗時）→ award → ready。
     */
    private async playRound(result: SpinResult, token: number): Promise<SpinResult | null> {
        this.busy = true;
        this.refreshSpinButton();
        this.phase = 'spinning';
        this.highlights.clear();
        this.clearBingo();
        this.endPrewin(true); // 保險：上一手聽牌若沒正常收尾，開轉前強制還原縮放與壓暗
        this.setWinLabel(0);
        // 角色數量徽章不在開轉時收：轉動中保留上一手的數量，等第 1 輪停輪才隱藏，全部停輪後再顯示這手的數量。
        this.statusLabel.string = result.entered.length
            ? `${result.entered.map(fighter => result.fighters[fighter]).join('、')} 登場！` : '航向寶藏！';
        this.setHealth(result.healthBefore);
        // 上一手被擊敗的一方換下一個角色：換 Spine 並淡入（血條已由 setHealth 補滿）。
        this.presentFighters(result.fighters, true);
        this.setNudge(result.nudgeBefore);
        this.battle.playIdle();
        this.updateCredits();
        // 三輪同時開轉，快轉最短 0.7／0.9／1.1 秒，所以由左到右依序停；轉的是 landedBoard（尚未轉 Wild）。
        // 聽牌：第 1、2 輪都有 SCATTER 時，第 3 輪先不定停輪時間（Infinity），等第 2 輪停穩才進入聽牌並排定停輪。
        const prewin = this.isPrewin(result.landedBoard);
        const stopped = await Promise.all(this.views.map((view, reel) => {
            const spinning = view.spin(result.landedBoard[reel], prewin && reel === 2 ? Infinity : 0.7 + reel * 0.2);
            // 第 1 輪停輪：收掉上一手的角色數量徽章。
            if (reel === 0) return spinning.then(ok => { if (ok && token === this.epoch) this.showCounts(null); return ok; });
            if (!prewin) return spinning;
            if (reel === 1) return spinning.then(ok => { if (ok && token === this.epoch) this.beginPrewin(); return ok; });
            if (reel === 2) return spinning.then(ok => { if (ok && token === this.epoch) this.endPrewin(false); return ok; });
            return spinning;
        }));
        if (token !== this.epoch || stopped.some(ok => !ok)) return null;
        // 自動轉的沒中獎／一般中獎：停輪後不等演出，立即結算。擊敗、大獎、NUDGE 照下面的完整流程。
        if (this.autoActive && this.isQuickRound(result)) return this.finishQuickRound(result);
        this.phase = 'battle';
        // 停輪後在角色血條外側上方顯示雙方圖騰數量（數量多的一方攻擊）。
        this.showCounts(result.counts);
        if (result.attacks.length) {
            if (!await this.playAttackSequence(result, token, true)) return null;
        } else {
            this.statusLabel.string = result.counts.player ? '數量平手，本回合不攻擊' : '本回合沒有角色圖騰';
            if (!await this.pause(0.45, token)) return null;
        }
        if (result.defeated.length) {
            // 擊敗：青色框標出即將變身的格子 → 被擊敗角色淡出，淡出同時射出粒子（左方紅、右方藍，
            // 變幾格就射幾顆）→ 粒子沿貝茲曲線飛到各格，全部同時炸開，同一刻把盤面換成轉 Wild 後的 board。
            this.phase = 'transforming';
            this.statusLabel.string = `${this.fighterName(result.defeated[0])} 被擊敗！圖騰變成 WILD`;
            this.drawCells(result.transformations, new Color(110, 234, 255));
            result.defeated.forEach(fighter => this.fadeFighter(fighter, DEFEATED_OPACITY, DEFEAT_FADE_SECONDS));
            if (!await this.pause(DEFEAT_LAUNCH_DELAY, token)) return null;
            this.launchDefeatParticles(result);
            if (!await this.pause(DEFEAT_FLIGHT_SECONDS, token)) return null;
            this.defeatFx.explode();
            this.highlights.clear();
            this.views.forEach((view, reel) => view.setSymbols(result.board[reel]));
            // 右方角色（M1～M3）擊敗左方角色：上方對應頭像的 nudge +1。
            const defeatGains = result.nudgeGains.filter(gain => gain.source === 'defeat');
            if (defeatGains.length) {
                this.applyNudgeGains(defeatGains);
                this.statusLabel.string = `${defeatGains.map(gain => gain.id).join('、')} 擊敗 ${this.fighterName('player')}！NUDGE +${defeatGains[0].amount}`;
            }
            if (!await this.pause(defeatGains.length ? 0.8 : 0.5, token)) return null;
        }
        this.phase = 'award';
        const winCells = result.wins.flatMap(win => win.cells);
        this.drawCells(winCells, GOLD);
        const bigTier = result.tier === 'big' || result.tier === 'mega' || result.tier === 'super';
        // 大獎時下 bar WIN 先顯示 0，跟大獎彈窗同步跑分（見 playAward）；一般中獎直接顯示贏分。
        this.setWinLabel(bigTier ? 0 : result.win);
        if (result.win > 0) {
            // 中獎 Bingo：中獎格的複本在盤面最上層循環「放大→縮回」，直到下一手開轉（playRound 開頭 clearBingo）。
            // 先等一次完整脈衝（2 秒）讓玩家看清楚，再進大獎面板或結算；結算後動畫照樣繼續播。
            this.statusLabel.string = this.describeWins(result);
            this.playBingo(winCells, result.board);
            if (!await this.pause(BINGO_PULSE_SECONDS * BINGO_LEAD_PULSES, token)) return null;
        }
        if (bigTier) {
            // 大獎彈窗：彈出 0.5 秒 → 跑分 5 秒 → 停 1 秒 → 縮小消失 0.5 秒（可點擊或空白鍵略過跑分／停留）。
            if (!await this.playAward(result, token)) return null;
        } else if (result.win > 0) {
            if (!await this.pause(0.15, token)) return null;
        }
        // 同一手三個 Scatter（每輪最多一個）：框出 Scatter，M1～M3 nudge 各 +3，再彈出 nudge 宣告頁。
        const scatterGains = result.nudgeGains.filter(gain => gain.source === 'scatter');
        if (scatterGains.length) {
            this.phase = 'nudge';
            const scatterCells: Cell[] = [];
            result.board.forEach((column, reel) => column.forEach((symbol, row) => {
                if (symbol === 'SCATTER') scatterCells.push({ reel, row });
            }));
            this.drawCells(scatterCells, new Color(255, 120, 230));
            this.applyNudgeGains(scatterGains);
            this.statusLabel.string = `集滿 ${NUDGE_SCATTER_TRIGGER} 個 SCATTER！M1～M3 NUDGE 各 +${scatterGains[0].amount}`;
            if (!await this.pause(0.9, token)) return null;
        }
        if (result.nudgeTriggered) {
            this.showNudgeIntro(result.nudgeFeature ? result.nudgeFeature.startNudge : result.nudgeAfter);
            if (!await this.pause(NUDGE_INTRO_MIN_SECONDS, token)) return null;
            let elapsed = 0;
            while (elapsed < NUDGE_INTRO_AUTO_SECONDS && !this.nudgeIntroSkipped) {
                if (!await this.pause(0.1, token)) return null;
                elapsed += 0.1;
            }
            this.nudgeIntro.active = false;
            if (!await this.playNudgeFeature(result, token)) return null;
        }
        if (token !== this.epoch) return null;
        // 演出全部完成才結算：此時才入帳獎金（含 nudge 玩法）、提交血量與 nudge。
        this.machine.settleSpin(result.id);
        this.updateCredits();
        this.setWinLabel(result.totalWin);
        this.statusLabel.string = result.totalWin > 0 ? `獲得 ${result.totalWin.toLocaleString()} 試玩點數` : '再轉一次，迎戰對手！';
        this.phase = 'ready';
        this.busy = false;
        this.refreshSpinButton();
        return result;
    }

    /**
     * 攻防動作：攻擊方出拳 → 拳頭碰到時被攻擊方播防守／受擊並更新血條 → 兩邊播完回待機。
     * announce 為 false 時不改狀態列（自動轉背景播放用，狀態列留給中獎資訊）。
     * 回傳 false 代表這手已被取消（或下一手已開轉），呼叫端應立即結束。
     */
    private async playAttackSequence(result: SpinResult, token: number, announce: boolean): Promise<boolean> {
        const attack = result.attacks[0];
        const didHit = attack.outcome === 'hit';
        if (announce) this.statusLabel.string = `${this.fighterName(attack.attacker)} 攻擊 ${this.fighterName(attack.target)}！`;
        this.battle.playAttack(this.spineName(attack.attacker));
        const attacker = this.fighterSkeleton(attack.attacker);
        const target = this.fighterSkeleton(attack.target);
        // 戰鬥動作以原素材 3 倍速播放；另外乘上預覽測試速度 speed。
        const playbackRate = 3;
        if (attacker) attacker.timeScale = playbackRate * this.speed;
        const attackDuration = (attacker?.findAnimation('attack_punch')?.duration ?? 1.2) / playbackRate;
        // attack_punch 素材在 0.42 秒時拳頭碰到對手（Spine 沒有 event，所以用程式時間對齊）。
        // 命中點才讓被攻擊方播防守／受擊並更新血條，畫面上出拳與扣血同步。
        const impactTime = Math.min(0.42 / playbackRate, attackDuration);
        if (!await this.pause(impactTime, token)) return false;
        this.battle.playReceiveAttack(this.spineName(attack.target), didHit);
        if (target) target.timeScale = playbackRate * this.speed;
        const reactionName = didHit ? 'hit_react' : 'defend_hit';
        const reactionDuration = (target?.findAnimation(reactionName)?.duration ?? (didHit ? 1.2 : 3)) / playbackRate;
        if (announce) {
            this.statusLabel.string = didHit
                ? `${this.fighterName(attack.target)} 被擊中！`
                : `${this.fighterName(attack.target)} 擋下攻擊！`;
        }
        // 扣到 0 血的角色先不變透明，留到擊敗演出時再淡出。
        this.setHealth(result.healthAfter, false);
        // 等「攻擊剩餘時間」與「反應動作時間」較長者播完，再一起回到待機呼吸。
        if (!await this.pause(Math.max(0.1, attackDuration - impactTime, reactionDuration), token)) return false;
        this.battle.playIdle();
        return true;
    }
    /**
     * 自動轉可以走快速收尾的手：沒中獎或一般中獎。
     * 擊敗（飛粒子變 Wild）、Big／Mega／Super 大獎、觸發 NUDGE 的演出不能取消，回傳 false 走完整流程。
     */
    private isQuickRound(result: SpinResult): boolean {
        return !result.defeated.length && !result.nudgeTriggered
            && result.tier !== 'big' && result.tier !== 'mega' && result.tier !== 'super';
    }
    /**
     * 自動轉的快速收尾（停輪後立即呼叫，只用在 isQuickRound 的手）：不等任何演出，馬上更新 WIN、nudge、
     * 中獎框與 Bingo 並結算；runAutoSpin 再等 0.25 秒（沒中獎）／1.0 秒（一般中獎）開下一手。
     * 角色攻防在背景播放（不 await，沒有擊敗所以不會變牌）；下一手開轉時 epoch 改變會讓它中止，
     * Bingo、壓暗、角色動作也由下一手開頭直接收掉，不等播完。
     */
    private finishQuickRound(result: SpinResult): SpinResult {
        const token = this.epoch;
        this.phase = 'award';
        this.showCounts(result.counts);
        if (result.nudgeGains.length) this.applyNudgeGains(result.nudgeGains);
        const winCells = result.wins.flatMap(win => win.cells);
        this.drawCells(winCells, GOLD);
        this.setWinLabel(result.win);
        if (result.win > 0) this.playBingo(winCells, result.board);
        if (result.attacks.length) void this.playAttackSequence(result, token, false);
        this.machine.settleSpin(result.id);
        this.updateCredits();
        const attack = result.attacks[0];
        this.statusLabel.string = result.win > 0 ? this.describeWins(result)
            : attack ? `${this.fighterName(attack.target)} ${attack.outcome === 'hit' ? '被擊中！' : '擋下攻擊！'}`
            : '自動轉中';
        this.phase = 'ready';
        this.busy = false;
        this.refreshSpinButton();
        return result;
    }
    /**
     * 依狀態更新 SPIN 按鈕：自動轉中＝可點的「停止」並顯示剩餘手數；一般演出中＝不可點「旋轉中」；
     * 待機＝點數夠押注才可點「SPIN」。
     */
    private refreshSpinButton(): void {
        if (this.autoActive) {
            this.spinButton.interactable = true;
            this.spinLabel.string = this.autoLeft === Infinity ? '停止\n無限' : this.autoLeft > 0 ? `停止\n剩 ${this.autoLeft} 手` : '停止\n最後一手';
        } else if (this.busy) {
            this.spinButton.interactable = false;
            this.spinLabel.string = '旋轉中';
        } else {
            this.spinButton.interactable = this.machine.snapshot().credits >= this.machine.bet;
            this.spinLabel.string = 'SPIN';
        }
    }
    /** SPIN 按下：自動轉中或演出中不開始計長按（自動轉中放開＝停止）。 */
    private onSpinTouchStart(): void {
        this.holdTriggered = false;
        this.holdElapsed = this.autoActive || this.busy || this.autoMenu.active ? -1 : 0;
    }
    /** SPIN 放開：已彈出選單就不動作；自動轉中＝停止自動轉；否則照一般點擊開轉。 */
    private onSpinTouchEnd(): void {
        this.holdElapsed = -1;
        if (this.holdTriggered) { this.holdTriggered = false; return; }
        if (this.autoActive) this.stopAutoSpin('已停止自動轉');
        else void this.spin();
    }
    /** 手指滑出按鈕或被系統取消：取消長按計時，不開轉。 */
    private onSpinTouchCancel(): void {
        this.holdElapsed = -1;
        this.holdTriggered = false;
    }
    /** 彈出自動轉手數選單（只在待機時）。 */
    private openAutoMenu(): void {
        if (!this.initialized || this.busy || this.autoActive) return;
        this.autoMenu.active = true;
    }
    private closeAutoMenu(): void { this.autoMenu.active = false; }
    /**
     * 開始自動轉 count 手（Infinity＝無限）。每手開轉前扣一次剩餘手數，演出與結算照一般流程跑，
     * 結算後隔 0.25 秒（沒中獎）／1.0 秒（一般中獎）／0.25 秒（擊敗、大獎等完整演出之後）再開下一手。下列情況自動停止：手數用完、點數不足、觸發 NUDGE、
     * 這手被取消或發生錯誤、玩家點「停止」或按空白鍵（停止後目前這手照常演完結算）。
     */
    private startAutoSpin(count: number): void {
        this.closeAutoMenu();
        if (!this.initialized || this.busy || this.autoActive || !(count > 0)) return;
        this.autoActive = true;
        this.autoLeft = count;
        void this.runAutoSpin(++this.autoSession);
    }
    private async runAutoSpin(session: number): Promise<void> {
        while (this.autoActive && session === this.autoSession) {
            if (this.machine.snapshot().credits < this.machine.bet) { this.stopAutoSpin('試玩點數不足，自動轉已停止'); return; }
            if (this.autoLeft !== Infinity) this.autoLeft--;
            this.refreshSpinButton();
            const result = await this.spin();
            if (session !== this.autoSession) return;
            if (!result) { this.stopAutoSpin(); return; }
            if (result.nudgeTriggered) { this.stopAutoSpin('觸發 NUDGE，自動轉已停止'); return; }
            if (this.autoLeft <= 0) { this.stopAutoSpin('自動轉完成'); return; }
            const gap = !this.isQuickRound(result) ? AUTO_SPIN_GAP_AFTER_SHOW_SECONDS
                : result.win > 0 ? AUTO_SPIN_GAP_WIN_SECONDS : AUTO_SPIN_GAP_NO_WIN_SECONDS;
            if (!await this.pause(gap, this.epoch) || session !== this.autoSession) return;
        }
    }
    /** 停止自動轉；message 有給就顯示在狀態列（目前若有進行中的一手，照常演完結算）。 */
    private stopAutoSpin(message?: string): void {
        if (!this.autoActive) return;
        this.autoActive = false;
        this.autoSession++;
        this.autoLeft = 0;
        if (message) this.statusLabel.string = message;
        this.refreshSpinButton();
    }

    /** 聽牌條件：第 1 輪與第 2 輪都停出 SCATTER（每輪最多一個），第 3 輪再一個就集滿觸發 nudge。 */
    private isPrewin(board: Board): boolean {
        return board[0].includes('SCATTER') && board[1].includes('SCATTER');
    }
    /** 建立第 3 輪聽牌外框（兩層：外圈半透明粗光暈＋內圈亮邊）與 Scatter 循環圖層；預設隱藏。 */
    private createPrewin(): void {
        this.prewinGlow = this.makeNode('PrewinGlow', this.wheelEffectsRoot, 190, 680, 162, 0);
        const glow = this.prewinGlow.addComponent(Graphics);
        glow.lineWidth = 18;
        glow.strokeColor = new Color(255, 120, 230, 90);
        glow.roundRect(-88, -332, 176, 664, 22);
        glow.stroke();
        glow.lineWidth = 6;
        glow.strokeColor = new Color(255, 214, 250, 255);
        glow.roundRect(-84, -328, 168, 656, 20);
        glow.stroke();
        this.prewinGlow.addComponent(UIOpacity);
        this.prewinGlow.active = false;
        this.prewinLayer = this.makeNode('PrewinScatterLayer', this.wheelEffectsRoot, 600, 760);
    }
    /**
     * 進入聽牌（第 2 輪停穩時呼叫）：第 3 輪開始變慢、Game 節點拉近、第 3 輪亮框、
     * 第 1、2 輪的 Scatter 在最上層循環放大，其餘已停的格子壓暗，讓視線集中在第 3 輪。
     */
    private beginPrewin(): void {
        const settings: PrewinSettings = { duration: this.prewinDuration, holdRatio: this.prewinHoldRatio, slowSpeed: this.prewinSlowSpeed };
        this.views[2].startPrewin(settings);
        this.statusLabel.string = '聽牌！第 3 輪 SCATTER？';
        this.startZoom(this.prewinZoom, this.prewinZoomInSeconds, t => 1 - Math.cos(t * Math.PI / 2));
        this.prewinGlow.active = true;
        this.prewinGlow.setSiblingIndex(this.wheelEffectsRoot.children.length - 1);
        this.prewinLayer.setSiblingIndex(this.wheelEffectsRoot.children.length - 1);
        for (const reel of [0, 1]) {
            this.views[reel].getSymbols().forEach((symbol, row) => {
                const sprite = this.views[reel].sprites[row];
                if (symbol !== 'SCATTER') {
                    sprite.color = PREWIN_DIM_COLOR;
                    this.prewinDimmed.push(sprite);
                    return;
                }
                const node = this.makeNode(`PrewinScatter_${reel}_${row}`, this.prewinLayer, 150, 150, (reel - 1) * 162, 243 - row * 162);
                const copy = node.addComponent(Sprite);
                copy.sizeMode = Sprite.SizeMode.CUSTOM;
                copy.trim = false;
                copy.spriteFrame = this.frames.SCATTER;
            });
        }
        this.prewinElapsed = 0;
    }
    /**
     * 結束聽牌：第 3 輪停穩時（force=false）彈回原大小；開新手、取消時（force=true）直接回到原 scale。
     * 兩種都會收掉亮框、Scatter 複本與壓暗。
     */
    private endPrewin(force: boolean): void {
        if (!this.prewinGlow) return;
        this.prewinElapsed = -1;
        this.prewinGlow.active = false;
        this.prewinLayer.children.slice().forEach(node => { node.removeFromParent(); node.destroy(); });
        this.prewinDimmed.splice(0).forEach(sprite => { if (sprite.isValid) sprite.color = Color.WHITE; });
        if (force) {
            this.zoomAnim = null;
            this.node.setScale(this.baseScale);
        } else if (this.node.scale.x !== this.baseScale.x || this.zoomAnim) {
            this.startZoom(1, this.prewinZoomOutSeconds, t => t * t * t * t);
        }
    }
    /** Game 節點縮放到 baseScale × ratio（以目前大小為起點，遊戲時間驅動，受預覽速度影響）。 */
    private startZoom(ratio: number, duration: number, ease: (t: number) => number): void {
        this.zoomAnim = { from: this.node.scale.x / this.baseScale.x, to: ratio, elapsed: 0, duration: Math.max(0.001, duration), ease };
    }
    /** 每幀推進：縮放動畫、第 3 輪亮框呼吸、Scatter 複本循環放大（週期 PREWIN_PULSE_SECONDS）。 */
    private updatePrewin(dt: number): void {
        if (this.zoomAnim) {
            const anim = this.zoomAnim;
            anim.elapsed += dt;
            const t = Math.min(1, anim.elapsed / anim.duration);
            const ratio = anim.from + (anim.to - anim.from) * anim.ease(t);
            this.node.setScale(this.baseScale.x * ratio, this.baseScale.y * ratio, this.baseScale.z);
            if (t >= 1) this.zoomAnim = null;
        }
        if (this.prewinElapsed < 0) return;
        this.prewinElapsed = (this.prewinElapsed + dt) % PREWIN_PULSE_SECONDS;
        const wave = Math.sin(Math.PI * this.prewinElapsed / PREWIN_PULSE_SECONDS);
        this.prewinGlow.getComponent(UIOpacity)!.opacity = Math.round(150 + 105 * wave);
        const scale = 1 + BINGO_SCALE_UP * wave;
        this.prewinLayer.children.forEach(node => node.setScale(scale, scale, 1));
    }

    /** 預覽 API 用：模型狀態＋畫面狀態（目前盤面、畫面血條、大獎面板）。 */
    private snapshot() {
        return { ...this.machine.snapshot(), phase: this.phase, visibleBoard: this.views.map(view => view.getSymbols()),
            displayedHealth: { player: this.playerHealthNode.getComponent(BattleHealthBar)!.filledSegments,
                opponent: this.opponentHealthNode.getComponent(BattleHealthBar)!.filledSegments },
            awardVisible: this.award.active, awardTitle: this.awardTitle.string,
            displayedNudge: { ...this.displayedNudge }, nudgeIntroVisible: this.nudgeIntro.active,
            nudgeStageVisible: this.nudgeCast.active,
            prewinActive: this.prewinElapsed >= 0, gameScale: this.node.scale.x / this.baseScale.x,
            autoSpin: { active: this.autoActive, left: this.autoLeft === Infinity ? 'infinite' : this.autoLeft, menuVisible: this.autoMenu.active },
            spinCaption: this.spinLabel.string };
    }
    /** 等待 seconds 秒（遊戲時間）。回傳 false 代表這手已被取消，呼叫端應立即結束。 */
    private pause(seconds: number, token: number): Promise<boolean> {
        if (token !== this.epoch) return Promise.resolve(false);
        return new Promise(resolve => { this.waiters.push({ remaining: seconds, resolve: ok => resolve(ok && token === this.epoch) }); });
    }
    private bindInput(): void {
        input.off(Input.EventType.KEY_DOWN, this.onKey, this);
        input.on(Input.EventType.KEY_DOWN, this.onKey, this);
    }
    private onKey(event: EventKeyboard): void {
        if (event.keyCode !== KeyCode.SPACE) return;
        // 空白鍵：先處理面板略過；選單開著就關選單；自動轉中＝停止自動轉；其餘＝開轉。
        if (this.nudgeIntro.active) this.nudgeIntroSkipped = true;
        else if (this.award.active) this.awardSkipped = true;
        else if (this.autoMenu.active) this.closeAutoMenu();
        else if (this.autoActive) this.stopAutoSpin('已停止自動轉');
        else void this.spin();
    }
    private updateCredits(): void { this.creditsLabel.string = `試玩點數  ${this.machine.snapshot().credits.toLocaleString()}`; }
    /**
     * 更新兩條血條。applyOpacity 為 true 時同時把角色 Spine 設成對應透明度（0 血半透明，並中止進行中的淡出）；
     * 戰鬥命中時傳 false，讓 0 血角色留到擊敗演出再淡出。
     */
    private setHealth(health: Health, applyOpacity = true): void {
        for (const fighter of ['player', 'opponent'] as FighterId[]) {
            const node = fighter === 'player' ? this.playerHealthNode : this.opponentHealthNode;
            const bar = node.getComponent(BattleHealthBar)!;
            bar.filledSegments = health[fighter];
            bar.refresh();
            if (!applyOpacity) continue;
            const opacity = this.fighterOpacity(fighter);
            if (!opacity) continue;
            this.fades = this.fades.filter(fade => fade.opacity !== opacity);
            opacity.opacity = health[fighter] === 0 ? DEFEATED_OPACITY : 255;
        }
    }
    /** 角色顯示名稱，直接沿用目前角色的圖騰 ID（例如 Symbol03、M2）。 */
    private fighterName(fighter: FighterId): string { return this.shownFighters[fighter]; }
    /** 角色 Spine 節點名稱；BattleIdleController 以節點名找要播動作的 Skeleton，換角色時節點會一起改名。 */
    private spineName(fighter: FighterId): string { return `${this.shownFighters[fighter]}_BattleSpine`; }
    private fighterSkeleton(fighter: FighterId): sp.Skeleton | undefined {
        const name = this.spineName(fighter);
        return this.battleRoot.getComponentsInChildren(sp.Skeleton).find(s => s.node.name === name);
    }
    /**
     * 讓畫面上的雙方角色與 fighters 一致：角色不同的一方，把同一個 Spine 節點換成新角色的 SkeletonData、
     * 節點改名為 `${圖騰}_BattleSpine`、播 battle_idle；animate 為 true 時從全透明淡入並播登場特效
     * （光柱、腳下光環、閃光、火花，角色以腳底為中心 0.6 → 1.08 → 1 倍彈出，見 FighterEntranceFx）。
     * 換 SkeletonData 時引擎會依骨架邊界改 UITransform 尺寸與錨點，這裡還原成場景設定，點擊範圍與位置不變。
     */
    private presentFighters(fighters: Record<FighterId, SymbolId>, animate: boolean): void {
        for (const fighter of ['player', 'opponent'] as FighterId[]) {
            const symbol = fighters[fighter];
            if (symbol === this.shownFighters[fighter]) continue;
            const skeleton = this.fighterSkeleton(fighter);
            const data = this.fighterSpines[symbol];
            if (!skeleton || !data) {
                console.warn(`[SlotGameController] 找不到 ${fighter} 的 Spine 節點或 ${symbol} 的 SkeletonData，略過換角色`);
                continue;
            }
            const transform = skeleton.node.getComponent(UITransform);
            const size = transform?.contentSize.clone();
            const anchor = transform?.anchorPoint.clone();
            skeleton.skeletonData = data;
            if (transform && size && anchor) {
                transform.setContentSize(size);
                transform.setAnchorPoint(anchor);
            }
            skeleton.node.name = `${symbol}_BattleSpine`;
            this.shownFighters[fighter] = symbol;
            skeleton.loop = true;
            skeleton.paused = false;
            skeleton.timeScale = 1;
            skeleton.setAnimation(0, 'battle_idle', true);
            const opacity = this.fighterOpacity(fighter);
            if (!opacity) continue;
            this.fades = this.fades.filter(fade => fade.opacity !== opacity);
            opacity.opacity = animate ? 0 : 255;
            if (!animate) continue;
            this.fadeFighter(fighter, 255, FIGHTER_ENTER_SECONDS);
            this.entranceFx.play(skeleton.node, PARTICLE_PALETTE[fighter === 'player' ? 'left' : 'right']);
        }
    }
    private fighterOpacity(fighter: FighterId): UIOpacity | null {
        const skeleton = this.fighterSkeleton(fighter);
        return skeleton ? (skeleton.getComponent(UIOpacity) || skeleton.addComponent(UIOpacity)) : null;
    }
    /** 角色 Spine 由目前透明度淡到 to（遊戲時間，受預覽速度影響）。 */
    private fadeFighter(fighter: FighterId, to: number, duration: number): void {
        const opacity = this.fighterOpacity(fighter);
        if (!opacity) return;
        this.fades = this.fades.filter(fade => fade.opacity !== opacity);
        this.fades.push({ opacity, from: opacity.opacity, to, elapsed: 0, duration });
    }
    private updateFades(dt: number): void {
        this.fades = this.fades.filter(fade => {
            fade.elapsed += dt;
            const t = Math.min(1, fade.elapsed / fade.duration);
            if (fade.opacity.isValid) fade.opacity.opacity = Math.round(fade.from + (fade.to - fade.from) * t);
            return t < 1 && fade.opacity.isValid;
        });
    }
    /**
     * 每個被擊敗角色依自己的變牌格數射出粒子：左方（player）紅色、右方（opponent）藍色。
     * 起點取角色 Spine 與血條的中間（約胸口），終點為各變牌格中心；座標都轉成粒子節點的局部座標。
     */
    private launchDefeatParticles(result: SpinResult): void {
        const fxTransform = this.defeatFxNode.getComponent(UITransform)!;
        const wheelTransform = this.wheelEffectsRoot.getComponent(UITransform)!;
        this.defeatFxNode.setSiblingIndex(this.foregroundEffectsRoot.children.length - 1);
        for (const fighter of ['player', 'opponent'] as FighterId[]) {
            const cells = result.transformations.filter(cell => cell.fighter === fighter);
            if (!cells.length) continue;
            const bar = fighter === 'player' ? this.playerHealthNode : this.opponentHealthNode;
            const body = this.fighterSkeleton(fighter)?.node ?? bar.parent!;
            const chest = new Vec3();
            Vec3.lerp(chest, body.worldPosition, bar.worldPosition, 0.5);
            const from = fxTransform.convertToNodeSpaceAR(chest);
            const targets = cells.map(cell => fxTransform.convertToNodeSpaceAR(
                wheelTransform.convertToWorldSpaceAR(new Vec3((cell.reel - 1) * 162, 243 - cell.row * 162, 0))));
            const side = fighter === 'player' ? -1 : 1;
            this.defeatFx.launch(from, targets, side, PARTICLE_PALETTE[side < 0 ? 'left' : 'right'], DEFEAT_FLIGHT_SECONDS);
        }
    }
    /** 在 WheelEffectsRoot 畫格子外框（中獎金框／擊敗青框）。座標與場景格子相同：X=(reel−1)×162，Y=243−row×162。 */
    private drawCells(cells: { reel: number; row: number }[], color: Color): void {
        const graphics = this.highlights;
        graphics.clear();
        graphics.strokeColor = color;
        graphics.lineWidth = 5;
        const unique = new Set<string>();
        cells.forEach(cell => {
            const key = `${cell.reel}:${cell.row}`;
            if (unique.has(key)) return;
            unique.add(key);
            graphics.roundRect((cell.reel - 1) * 162 - 75, 243 - cell.row * 162 - 75, 150, 150, 16);
        });
        graphics.stroke();
    }
    /** 建立帶 UITransform 的子節點（layer 跟父節點一致，才會被同一台 Camera 畫出）。 */
    private makeNode(name: string, parent: Node, width: number, height: number, x = 0, y = 0): Node {
        const node = new Node(name);
        node.layer = parent.layer;
        parent.addChild(node);
        node.setPosition(x, y);
        node.addComponent(UITransform).setContentSize(width, height);
        return node;
    }
    /** 建立置中、超出自動縮字的 Label。 */
    private text(name: string, parent: Node, text: string, width: number, height: number, x: number, y: number, size = 26, color = WHITE): Label {
        const label = this.makeNode(name, parent, width, height, x, y).addComponent(Label);
        label.string = text;
        label.fontSize = size;
        label.lineHeight = size + 6;
        label.color = color;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = Label.Overflow.SHRINK;
        return label;
    }
    /** 用 Graphics 畫圓角底板＋金邊。 */
    private panel(node: Node, width: number, height: number, fill: Color, border = GOLD): void {
        const g = node.addComponent(Graphics);
        g.fillColor = fill;
        g.strokeColor = border;
        g.lineWidth = 2;
        g.roundRect(-width / 2, -height / 2, width, height, 18);
        g.fill(); g.stroke();
    }
    /** 執行時建立下方 HUD（點數、押注、WIN、SPIN 按鈕）與狀態文字；編輯器靜態場景看不到是正常的。 */
    private createHud(): void {
        const hud = this.makeNode('SlotHUD', this.gameBarRoot, 720, 128);
        this.panel(hud, 708, 112, NAVY);
        this.creditsLabel = this.text('Credits', hud, '', 290, 40, -196, 22, 24);
        this.text('Bet', hud, `押注  ${this.machine.bet}`, 290, 34, -196, -22, 22, GOLD);
        this.winLabel = this.text('Win', hud, 'WIN  0', 180, 72, 42, 0, 27, GOLD);
        const button = this.makeNode('Spin', hud, 196, 90, 244, 0);
        this.panel(button, 196, 90, new Color(23, 118, 130));
        this.spinLabel = this.text('Caption', button, 'SPIN', 190, 74, 0, 0, 35, GOLD);
        this.spinButton = button.addComponent(Button);
        this.spinButton.transition = Button.Transition.SCALE;
        // 不用 Button 的 CLICK：要自己分辨「短按＝開轉／停止自動轉」與「長按＝彈出自動轉選單」。
        // Button 元件只負責按下縮放的視覺效果。
        button.on(Node.EventType.TOUCH_START, this.onSpinTouchStart, this);
        button.on(Node.EventType.TOUCH_END, this.onSpinTouchEnd, this);
        button.on(Node.EventType.TOUCH_CANCEL, this.onSpinTouchCancel, this);
        this.createAutoMenu(hud, button);
        this.statusLabel = this.text('RoundStatus', this.foregroundEffectsRoot, '按 SPIN 或空白鍵開始，長按 SPIN 自動轉', 640, 42, 0, -501, 23, GOLD);
    }
    /**
     * 自動轉選單：SPIN 按鈕正上方的直列面板（標題＋20 手／50 手／無限），底下墊一層全螢幕半透明遮罩，
     * 點遮罩＝關閉不開始。放在 GameBarRoot（HUD）底下，畫在整個 Game 節點之上，也不受聽牌拉近影響。
     */
    private createAutoMenu(hud: Node, spinButton: Node): void {
        this.autoMenu = this.makeNode('AutoSpinMenu', hud, 720, 128);
        // GameBarRoot 在 root 的 y=-576，所以 HUD 座標 (0, 576) 是畫面中心；遮罩蓋滿 720×1280 整個畫面。
        const shade = this.makeNode('Shade', this.autoMenu, 720, 1280, 0, 576);
        const shadeGraphics = shade.addComponent(Graphics);
        shadeGraphics.fillColor = new Color(0, 5, 16, 120);
        shadeGraphics.rect(-360, -640, 720, 1280);
        shadeGraphics.fill();
        shade.on(Node.EventType.TOUCH_END, () => this.closeAutoMenu(), this);
        const optionHeight = 64, gap = 10, titleHeight = 44, padding = 12;
        const width = 196;
        const height = titleHeight + AUTO_SPIN_OPTIONS.length * (optionHeight + gap) - gap + padding * 2;
        // 面板底邊在 SPIN 按鈕頂（y=45）上方 12px。
        const bottom = spinButton.position.y + 45 + 12;
        const panel = this.makeNode('Panel', this.autoMenu, width, height, spinButton.position.x, bottom + height / 2);
        this.panel(panel, width, height, NAVY);
        // 面板本身也吃掉點擊，避免點到選項間的空隙時穿透到遮罩而關閉選單。
        panel.on(Node.EventType.TOUCH_END, () => {}, this);
        this.text('Title', panel, '自動轉', width - 20, titleHeight, 0, height / 2 - padding - titleHeight / 2, 24, WHITE);
        AUTO_SPIN_OPTIONS.forEach((count, index) => {
            const y = height / 2 - padding - titleHeight - optionHeight / 2 - index * (optionHeight + gap);
            const option = this.makeNode(`Auto_${count === Infinity ? 'Infinite' : count}`, panel, width - 24, optionHeight, 0, y);
            this.panel(option, width - 24, optionHeight, new Color(23, 118, 130));
            this.text('Caption', option, count === Infinity ? '無限' : `${count} 手`, width - 36, optionHeight - 8, 0, 0, 30, GOLD);
            const optionButton = option.addComponent(Button);
            optionButton.transition = Button.Transition.SCALE;
            option.on(Button.EventType.CLICK, () => this.startAutoSpin(count), this);
        });
        this.autoMenu.active = false;
    }
    /** 每個角色血條外側上方（角色背後那一側）放一個「圖騰 ×數量」徽章，不蓋到血條。 */
    private createCountBadges(): void {
        const badges = {} as Record<FighterId, { node: Node; label: Label; icon: Sprite }>;
        for (const fighter of ['player', 'opponent'] as FighterId[]) {
            const bar = fighter === 'player' ? this.playerHealthNode : this.opponentHealthNode;
            const barSize = bar.getComponent(UITransform)!.contentSize;
            const side = fighter === 'player' ? -1 : 1;
            const width = 96, height = 44;
            const node = this.makeNode(`${fighter === 'player' ? 'Player' : 'Opponent'}SymbolCount`, bar.parent!, width, height,
                bar.position.x + side * (barSize.width / 2 + 8 + width / 2), bar.position.y + barSize.height / 2 + 4);
            this.panel(node, width, height, NAVY);
            const icon = this.makeNode('Icon', node, 36, 36, -24, 0).addComponent(Sprite);
            icon.sizeMode = Sprite.SizeMode.CUSTOM;
            icon.trim = false;
            icon.spriteFrame = this.frames[this.shownFighters[fighter]];
            const label = this.text('Count', node, '×0', 52, 40, 18, 0, 26, GOLD);
            node.active = false;
            badges[fighter] = { node, label, icon };
        }
        this.countBadges = badges;
    }
    private showCounts(counts: Record<FighterId, number> | null): void {
        for (const fighter of ['player', 'opponent'] as FighterId[]) {
            const badge = this.countBadges[fighter];
            badge.node.active = !!counts;
            if (!counts) continue;
            badge.label.string = `×${counts[fighter]}`;
            // 圖示跟著目前角色換（新角色在開轉時已上場，這裡顯示的是這手的數量）。
            badge.icon.spriteFrame = this.frames[this.shownFighters[fighter]];
        }
    }
    private describeWins(result: SpinResult): string {
        const names = result.wins.map(win => win.kind === 'scatter'
            ? `SCATTER ×${win.cells.length}` : `${win.symbol} ${win.ways} 線`);
        return `中獎！${names.join('、')}`;
    }
    /**
     * 在最上層複製中獎格的圖騰，開始循環播放「放大→縮回原大小」（由 clearBingo 停止）；
     * 同時把轉輪上沒中獎的格子壓暗（中獎格本身被複本蓋住，維持原色）。
     */
    private playBingo(cells: { reel: number; row: number }[], board: Board): void {
        this.clearBingo();
        const unique = new Set<string>();
        cells.forEach(cell => {
            const key = `${cell.reel}:${cell.row}`;
            if (unique.has(key)) return;
            unique.add(key);
            const node = this.makeNode(`Bingo_${key}`, this.bingoLayer, 150, 150, (cell.reel - 1) * 162, 243 - cell.row * 162);
            const sprite = node.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.trim = false;
            sprite.spriteFrame = this.frames[board[cell.reel][cell.row]];
        });
        this.views.forEach((view, reel) => view.sprites.forEach((sprite, row) => {
            if (unique.has(`${reel}:${row}`)) return;
            sprite.color = WIN_DIM_COLOR;
            this.bingoDimmed.push(sprite);
        }));
        this.bingoLayer.setSiblingIndex(this.wheelEffectsRoot.children.length - 1);
        this.bingoElapsed = 0;
    }
    /** bingoElapsed < 0 代表沒有在播；否則依經過時間算出目前脈衝的相位，sin 半週期＝放大再縮回。 */
    private updateBingo(dt: number): void {
        if (this.bingoElapsed < 0) return;
        // 取餘數避免長時間閒置時數字一直變大（只需要相位）。
        this.bingoElapsed = (this.bingoElapsed + dt) % BINGO_PULSE_SECONDS;
        const scale = 1 + BINGO_SCALE_UP * Math.sin(Math.PI * this.bingoElapsed / BINGO_PULSE_SECONDS);
        this.bingoLayer.children.forEach(node => node.setScale(scale, scale, 1));
    }
    /** 停止 Bingo、移除所有複本並還原壓暗的格子（下一手開轉、取消或例外收尾時呼叫）。 */
    private clearBingo(): void {
        this.bingoElapsed = -1;
        this.bingoDimmed.splice(0).forEach(sprite => { if (sprite.isValid) sprite.color = Color.WHITE; });
        if (!this.bingoLayer) return;
        this.bingoLayer.children.slice().forEach(node => { node.removeFromParent(); node.destroy(); });
    }
    private createAward(): void {
        this.award = this.makeNode('StaticWinAward', this.foregroundEffectsRoot, 720, 1280);
        const shade = this.award.addComponent(Graphics);
        shade.fillColor = new Color(0, 5, 16, 225);
        shade.rect(-360, -640, 720, 1280); shade.fill();
        // Consume touches so an award dismissal cannot trigger a second spin underneath.
        this.award.on(Node.EventType.TOUCH_END, () => { this.awardSkipped = true; }, this);
        this.awardOpacity = this.award.addComponent(UIOpacity);
        const card = this.awardCard = this.makeNode('Card', this.award, 590, 560);
        this.panel(card, 590, 560, NAVY);
        this.awardTitle = this.text('Tier', card, '', 560, 85, 0, 205, 56, GOLD);
        const imageNode = this.makeNode('StaticMImage', card, 250, 250, 0, 24);
        this.awardImage = imageNode.addComponent(Sprite);
        this.awardImage.sizeMode = Sprite.SizeMode.CUSTOM;
        this.awardAmount = this.text('Amount', card, '', 550, 72, 0, -148, 55, GOLD);
        this.text('Dismiss', card, '點擊繼續', 540, 40, 0, -230, 22);
        this.award.active = false;
    }
    /** 設定靜態大獎面板內容（Big＝M3、Mega＝M2、Super＝M1 圖），以縮到 0、全透明的狀態放到最上層，等 playAward 彈出。 */
    private showAward(result: SpinResult): void {
        const tier = result.tier;
        this.awardImage.spriteFrame = tier === 'super' ? this.m1Frame : tier === 'mega' ? this.m2Frame : this.m3Frame;
        this.awardTitle.string = tier === 'super' ? 'SUPER WIN' : tier === 'mega' ? 'MEGA WIN' : 'BIG WIN';
        this.awardAmount.string = '0';
        this.awardSkipped = false;
        this.awardCard.setScale(0, 0, 1);
        this.awardOpacity.opacity = 0;
        this.award.setSiblingIndex(this.foregroundEffectsRoot.children.length - 1);
        this.award.active = true;
    }
    /**
     * 大獎彈窗完整演出，回傳 false 代表這手已被取消。
     * 1. 彈出 AWARD_IN_SECONDS：卡片 0 → AWARD_POP_SCALE（前 60%，easeOut）→ 1（後 40%，sine），遮罩同時淡入。
     * 2. 跑分 AWARD_COUNT_SECONDS：0 → 贏分（easeOutQuad，前段跑得快、尾段慢慢停），下 bar WIN 同步跑；點擊／空白鍵兩邊一起跳到最終分數。
     * 3. 停留 AWARD_HOLD_SECONDS；點擊／空白鍵提早結束。
     * 4. 消失 AWARD_OUT_SECONDS：卡片 1 → 0（easeIn）並整體淡出，最後隱藏、還原縮放與透明度。
     * 彈出途中的點擊會保留到跑分開始時生效（直接跳分）。
     */
    /** 更新下 bar WIN 欄文字。 */
    private setWinLabel(amount: number) {
        this.winLabel.string = `WIN  ${amount.toLocaleString()}`;
    }

    private async playAward(result: SpinResult, token: number): Promise<boolean> {
        this.showAward(result);
        const card = this.awardCard;
        const fade = this.awardOpacity;
        const popAt = 0.6;
        if (!await this.animate(AWARD_IN_SECONDS, token, t => {
            const scale = t < popAt
                ? AWARD_POP_SCALE * (1 - Math.pow(1 - t / popAt, 2))
                : AWARD_POP_SCALE + (1 - AWARD_POP_SCALE) * (1 - Math.cos(Math.PI * (t - popAt) / (1 - popAt))) / 2;
            card.setScale(scale, scale, 1);
            fade.opacity = Math.round(255 * Math.min(1, t / popAt));
        })) return false;
        // 跑分時彈窗金額與下 bar WIN 用同一個數字一起跑；略過時兩邊一起跳到最終分數。
        if (!await this.animate(AWARD_COUNT_SECONDS, token, t => {
            const amount = Math.floor(result.win * (1 - (1 - t) * (1 - t)));
            this.awardAmount.string = amount.toLocaleString();
            this.setWinLabel(amount);
        }, () => this.awardSkipped)) return false;
        this.awardAmount.string = result.win.toLocaleString();
        this.setWinLabel(result.win);
        this.awardSkipped = false;
        if (!await this.animate(AWARD_HOLD_SECONDS, token, () => {}, () => this.awardSkipped)) return false;
        if (!await this.animate(AWARD_OUT_SECONDS, token, t => {
            const scale = 1 - t * t;
            card.setScale(scale, scale, 1);
            fade.opacity = Math.round(255 * (1 - t));
        })) return false;
        this.award.active = false;
        card.setScale(1, 1, 1);
        fade.opacity = 255;
        return true;
    }
    /**
     * 開始一段 duration 秒的補間：每幀以進度 t（0～1）呼叫 step，until 回傳 true 時提早以 t=1 結束。
     * 回傳 false 代表 token 過期（這手被取消或下一手已開轉），呼叫端應立即結束。
     */
    private animate(duration: number, token: number, step: (t: number) => void, until?: () => boolean): Promise<boolean> {
        if (token !== this.epoch) return Promise.resolve(false);
        step(0);
        return new Promise(resolve => {
            this.tweens.push({ token, elapsed: 0, duration: Math.max(0.001, duration), step, until, resolve });
        });
    }
    /** 每幀推進補間；token 已過期的直接以 false 結束，不再改畫面。 */
    private updateTweens(dt: number): void {
        this.tweens.splice(0).forEach(tween => {
            if (tween.token !== this.epoch) { tween.resolve(false); return; }
            tween.elapsed += dt;
            const done = tween.elapsed >= tween.duration || !!tween.until?.();
            tween.step(done ? 1 : tween.elapsed / tween.duration);
            if (done) tween.resolve(true);
            else this.tweens.push(tween);
        });
    }

    /** 上方三個轉輪框（第 1／2／3 輪）各放一個 M1／M2／M3 圓形頭像＋「×nudge 數量」。 */
    private createNudgeCounters(): void {
        const root = this.makeNode('NudgeCounters', this.wheelEffectsRoot, 486, 60, 0, NUDGE_BAR_Y);
        const badges = {} as Record<NudgeId, { node: Node; label: Label }>;
        NUDGE_IDS.forEach((id, reel) => {
            const width = 136, height = 50;
            const node = this.makeNode(`${id}Nudge`, root, width, height, (reel - 1) * 162, 0);
            this.panel(node, width, height, NAVY);
            // 頭像：圓形遮罩裁切 M 圖騰，放大一點讓臉部填滿圓框。
            const avatar = this.makeNode('Avatar', node, 58, 58, -40, 3);
            avatar.addComponent(Mask).type = Mask.Type.GRAPHICS_ELLIPSE;
            const face = this.makeNode('Face', avatar, 82, 82, 0, -4).addComponent(Sprite);
            face.sizeMode = Sprite.SizeMode.CUSTOM;
            face.trim = false;
            face.spriteFrame = this.frames[id];
            const ring = this.makeNode('Ring', node, 62, 62, -40, 3).addComponent(Graphics);
            ring.strokeColor = GOLD;
            ring.lineWidth = 3;
            ring.circle(0, 0, 29.5);
            ring.stroke();
            const label = this.text('Count', node, '×0', 72, 44, 28, 0, 28, GOLD);
            badges[id] = { node, label };
        });
        this.nudgeBadges = badges;
    }
    /** 直接設定畫面 nudge 數量（開局、每手開始、取消還原）。 */
    private setNudge(counts: NudgeCounts): void {
        this.displayedNudge = { ...counts };
        NUDGE_IDS.forEach(id => { this.nudgeBadges[id].label.string = `×${counts[id]}`; });
    }
    /** 把 nudge 增加套到畫面上，並讓有增加的頭像框彈一下。 */
    private applyNudgeGains(gains: NudgeGain[]): void {
        const next = { ...this.displayedNudge };
        gains.forEach(gain => { next[gain.id] += gain.amount; });
        this.setNudge(next);
        new Set(gains.map(gain => gain.id)).forEach(id => {
            const node = this.nudgeBadges[id].node;
            this.nudgePulses = this.nudgePulses.filter(pulse => pulse.node !== node);
            this.nudgePulses.push({ node, elapsed: 0 });
        });
    }
    private updateNudgePulses(dt: number): void {
        this.nudgePulses = this.nudgePulses.filter(pulse => {
            pulse.elapsed += dt;
            const done = pulse.elapsed >= NUDGE_PULSE_SECONDS;
            const scale = done ? 1 : 1 + NUDGE_SCALE_UP * Math.sin(Math.PI * pulse.elapsed / NUDGE_PULSE_SECONDS);
            pulse.node.setScale(scale, scale, 1);
            return !done;
        });
    }
    /** nudge 玩法宣告頁：M1～M3 靜態圖合成一張，下方顯示各自的 nudge 數量。 */
    private createNudgeIntro(): void {
        this.nudgeIntro = this.makeNode('NudgeIntro', this.foregroundEffectsRoot, 720, 1280);
        const shade = this.nudgeIntro.addComponent(Graphics);
        shade.fillColor = new Color(0, 5, 16, 230);
        shade.rect(-360, -640, 720, 1280); shade.fill();
        // 吃掉點擊，避免關閉宣告頁時穿透觸發下一手。
        this.nudgeIntro.on(Node.EventType.TOUCH_END, () => { this.nudgeIntroSkipped = true; }, this);
        const card = this.makeNode('Card', this.nudgeIntro, 660, 720, 0, 30);
        this.panel(card, 660, 720, NAVY);
        this.text('Title', card, 'NUDGE FEATURE', 620, 80, 0, 280, 60, GOLD);
        this.text('Subtitle', card, `集滿 ${NUDGE_SCATTER_TRIGGER} 個 SCATTER，進入 NUDGE 玩法！`, 600, 44, 0, 214, 26);
        const counts = {} as Record<NudgeId, Label>;
        NUDGE_IDS.forEach((id, index) => {
            // 中間的 M2 稍微抬高放大，三張圖排成一組合成主視覺。
            const center = index === 1;
            const size = center ? 220 : 190;
            const x = (index - 1) * 205;
            const y = center ? 40 : 10;
            const image = this.makeNode(`${id}Image`, card, size, size, x, y).addComponent(Sprite);
            image.sizeMode = Sprite.SizeMode.CUSTOM;
            image.trim = false;
            image.spriteFrame = this.frames[id];
            this.text(`${id}Name`, card, id, 160, 36, x, y - size / 2 - 22, 26);
            counts[id] = this.text(`${id}Count`, card, 'NUDGE ×0', 190, 44, x, y - size / 2 - 60, 30, GOLD);
        });
        this.nudgeIntroCounts = counts;
        this.text('Enter', card, '點擊進入', 540, 40, 0, -300, 24);
        this.nudgeIntro.active = false;
    }
    private showNudgeIntro(counts: NudgeCounts): void {
        NUDGE_IDS.forEach(id => { this.nudgeIntroCounts[id].string = `NUDGE ×${counts[id]}`; });
        this.nudgeIntroSkipped = false;
        this.nudgeIntro.setSiblingIndex(this.foregroundEffectsRoot.children.length - 1);
        this.nudgeIntro.active = true;
    }
    /**
     * nudge 玩法的舞台：上方戰鬥區放 M2／M1／M3 靜態圖（M1 在中間放大），每張圖上方有名字，
     * 中央疊一個「發動！」字樣（技能發動時才顯示）；轉輪上另有一個框標示目前在推的那一輪。預設都隱藏。
     */
    private createNudgeStage(): void {
        const size = this.battleRoot.getComponent(UITransform)!.contentSize;
        this.nudgeCast = this.makeNode('NudgeCast', this.battleRoot, size.width, size.height);
        const images = {} as Record<NudgeId, { node: Node; burst: Label }>;
        NUDGE_CAST_ORDER.forEach((id, index) => {
            const center = index === 1;
            const imageSize = center ? 230 : 190;
            const x = (index - 1) * 205;
            const y = center ? 0 : -15;
            const node = this.makeNode(`${id}Static`, this.nudgeCast, imageSize, imageSize, x, y);
            const image = node.addComponent(Sprite);
            image.sizeMode = Sprite.SizeMode.CUSTOM;
            image.trim = false;
            image.spriteFrame = this.frames[id];
            // 名字疊在天空與白雲上，加深色描邊才看得清楚。
            const name = this.text('Name', node, id, 160, 36, 0, imageSize / 2 + 26, 28, GOLD);
            name.enableOutline = true;
            name.outlineColor = new Color(10, 23, 44);
            name.outlineWidth = 3;
            const burst = this.text('Burst', node, '發動！', imageSize, 60, 0, 0, 44, GOLD);
            burst.enableOutline = true;
            burst.outlineColor = new Color(120, 20, 90);
            burst.outlineWidth = 4;
            burst.node.active = false;
            images[id] = { node, burst };
        });
        this.nudgeCastImages = images;
        this.nudgeCast.active = false;
        this.nudgeReelFrame = this.makeNode('NudgeReelFrame', this.wheelEffectsRoot, 190, 680);
        const frame = this.nudgeReelFrame.addComponent(Graphics);
        frame.lineWidth = 14;
        frame.strokeColor = new Color(255, 211, 103, 90);
        frame.roundRect(-88, -332, 176, 664, 22);
        frame.stroke();
        frame.lineWidth = 5;
        frame.strokeColor = GOLD;
        frame.roundRect(-84, -328, 168, 656, 20);
        frame.stroke();
        this.nudgeReelFrame.active = false;
    }
    /** 進入 nudge 玩法：收起戰鬥角色、血條與數量徽章（都在 PlayerAnchor／OpponentAnchor 底下），顯示靜態圖。 */
    private enterNudgeStage(): void {
        [this.playerHealthNode.parent, this.opponentHealthNode.parent].forEach(anchor => { if (anchor) anchor.active = false; });
        NUDGE_IDS.forEach(id => { this.nudgeCastImages[id].burst.node.active = false; this.nudgeCastImages[id].node.setScale(1, 1, 1); });
        this.nudgeCast.active = true;
    }
    /** 離開 nudge 玩法：收起靜態圖與推輪框，戰鬥角色回來（重新播待機）。 */
    private exitNudgeStage(): void {
        if (!this.nudgeCast) return;
        this.nudgeCast.active = false;
        this.nudgeReelFrame.active = false;
        [this.playerHealthNode.parent, this.opponentHealthNode.parent].forEach(anchor => { if (anchor) anchor.active = true; });
        this.battle.playIdle();
    }
    /** 推輪框移到第 reel 輪（-1＝隱藏）。 */
    private showNudgeReel(reel: number): void {
        this.nudgeReelFrame.active = reel >= 0;
        if (reel < 0) return;
        this.nudgeReelFrame.setPosition((reel - 1) * 162, 0);
        this.nudgeReelFrame.setSiblingIndex(this.wheelEffectsRoot.children.length - 1);
    }
    /** 讓節點彈一下（沿用 nudge 頭像的脈衝）。 */
    private pulseNode(node: Node): void {
        this.nudgePulses = this.nudgePulses.filter(pulse => pulse.node !== node);
        this.nudgePulses.push({ node, elapsed: 0 });
    }
    /**
     * 角色技能光球：起點是上方角色靜態圖中心，終點是要變的格子中心（M1／M2）或該輪 nudge 頭像（M3）。
     * 沿用擊敗用的 DefeatParticleFx；目標在起點左邊的往左外側拋、右邊的往右外側拋，所以中間的 M1 會往兩側散開。
     */
    private launchSkillParticles(step: Extract<NudgeStep, { kind: 'skill' }>): void {
        const fxTransform = this.defeatFxNode.getComponent(UITransform)!;
        const wheelTransform = this.wheelEffectsRoot.getComponent(UITransform)!;
        this.defeatFxNode.setSiblingIndex(this.foregroundEffectsRoot.children.length - 1);
        const from = fxTransform.convertToNodeSpaceAR(this.nudgeCastImages[step.id].node.worldPosition);
        const targets = step.changes.length
            ? step.changes.map(cell => fxTransform.convertToNodeSpaceAR(
                wheelTransform.convertToWorldSpaceAR(new Vec3((cell.reel - 1) * 162, 243 - cell.row * 162, 0))))
            : [fxTransform.convertToNodeSpaceAR((this.nudgeBadges[NUDGE_IDS[step.reel]].node.getChildByName('Avatar')
                ?? this.nudgeBadges[NUDGE_IDS[step.reel]].node).worldPosition)];
        const palette = NUDGE_SKILL_PALETTE[step.id];
        const left = targets.filter(target => target.x < from.x);
        const right = targets.filter(target => target.x >= from.x);
        if (left.length) this.defeatFx.launch(from, left, -1, palette, NUDGE_SKILL_FLIGHT);
        if (right.length) this.defeatFx.launch(from, right, 1, palette, NUDGE_SKILL_FLIGHT);
    }
    /** 某一步的狀態文字。 */
    private describeNudgeStep(step: NudgeStep): string {
        if (step.kind === 'cascade') {
            const names = step.wins.map(win => `${win.symbol} ${win.ways} 線`).join('、');
            return step.paid ? `消牌！${names}  +${step.win.toLocaleString()}` : `消除盤面上的中獎圖騰（${names}）`;
        }
        if (step.kind === 'push') {
            const id = NUDGE_IDS[step.reel];
            return `第 ${step.reel + 1} 輪 NUDGE！往下推 1 格（${id} 剩 ${step.nudge[id]}）`;
        }
        if (step.id === 'M1') return 'M1 發動！3 顆圖騰變成 WILD';
        if (step.id === 'M2') return `M2 發動！${step.changes.length} 格變成 ${step.changes[0]?.to ?? ''}，一定能消牌`;
        return `M3 發動！第 ${step.reel + 1} 輪 NUDGE +1`;
    }
    /**
     * nudge 玩法演出（宣告頁關閉後呼叫）：照 SpinResult.nudgeFeature.steps 逐步播放，不自行重算。
     * - cascade：金框＋Bingo 標出中獎格 → 中獎格縮小消失 → 同輪留下的圖往下掉、上方補新圖；下 bar WIN 累加派彩。
     * - push：推輪框移到該輪、頭像數量 −1 並彈一下 → 整輪往下推 1 格。
     * - skill：上方對應角色彈跳並顯示「發動！」→ M1／M2 改格子並以粉紅框標示；M3 該輪頭像 +1。
     * 回傳 false 代表這手已被取消。
     */
    private async playNudgeFeature(result: SpinResult, token: number): Promise<boolean> {
        const feature = result.nudgeFeature;
        if (!feature) return token === this.epoch;
        this.phase = 'nudgeFeature';
        this.clearBingo();
        this.highlights.clear();
        this.enterNudgeStage();
        this.setNudge(feature.startNudge);
        this.statusLabel.string = 'NUDGE 玩法開始！';
        let paid = 0;
        let board = feature.startBoard;
        if (!await this.pause(NUDGE_FEATURE_INTRO, token)) return false;
        for (const step of feature.steps) {
            this.statusLabel.string = this.describeNudgeStep(step);
            if (step.kind === 'cascade') {
                this.showNudgeReel(-1);
                this.drawCells(step.removed, GOLD);
                this.playBingo(step.removed, board);
                paid += step.win;
                this.setWinLabel(result.win + paid);
                if (!await this.pause(NUDGE_CLEAR_SHOW, token)) return false;
                this.clearBingo();
                this.highlights.clear();
                const rowsOf = (reel: number) => step.removed.filter(cell => cell.reel === reel).map(cell => cell.row);
                const vanished = await Promise.all(this.views.map((view, reel) =>
                    rowsOf(reel).length ? view.vanish(rowsOf(reel), NUDGE_VANISH) : Promise.resolve(true)));
                if (token !== this.epoch || vanished.some(ok => !ok)) return false;
                const dropped = await Promise.all(this.views.map((view, reel) =>
                    rowsOf(reel).length ? view.dropIn(rowsOf(reel), step.board[reel], NUDGE_DROP) : Promise.resolve(true)));
                if (token !== this.epoch || dropped.some(ok => !ok)) return false;
            } else if (step.kind === 'push') {
                const id = NUDGE_IDS[step.reel];
                this.showNudgeReel(step.reel);
                this.setNudge(step.nudge);
                this.pulseNode(this.nudgeBadges[id].node);
                if (!await this.views[step.reel].nudgeDown(step.board[step.reel], NUDGE_PUSH) || token !== this.epoch) return false;
                if (!await this.pause(NUDGE_AFTER_PUSH, token)) return false;
            } else {
                const cast = this.nudgeCastImages[step.id];
                cast.burst.node.active = true;
                this.pulseNode(cast.node);
                if (!await this.pause(NUDGE_SKILL_CALL, token)) return false;
                // 從角色靜態圖射出光球：M1／M2 打到每一格要變的牌，M3 打到該輪的 nudge 頭像；炸開同一刻才套用結果。
                this.launchSkillParticles(step);
                if (!await this.pause(NUDGE_SKILL_FLIGHT, token)) return false;
                this.defeatFx.explode();
                if (step.changes.length) {
                    this.views.forEach((view, reel) => view.setSymbols(step.board[reel]));
                    this.drawCells(step.changes, NUDGE_SKILL_COLOR);
                } else {
                    this.setNudge(step.nudge);
                    this.pulseNode(this.nudgeBadges[NUDGE_IDS[step.reel]].node);
                }
                if (!await this.pause(NUDGE_SKILL_SHOW, token)) return false;
                cast.burst.node.active = false;
                this.highlights.clear();
            }
            board = step.board;
        }
        this.showNudgeReel(-1);
        this.views.forEach((view, reel) => view.setSymbols(feature.finalBoard[reel]));
        this.setNudge(feature.finalNudge);
        this.statusLabel.string = `NUDGE 玩法結束！玩法贏得 ${feature.win.toLocaleString()}`;
        if (!await this.pause(NUDGE_OUTRO, token)) return false;
        this.exitNudgeStage();
        this.setHealth(result.healthAfter);
        return token === this.epoch;
    }
}
