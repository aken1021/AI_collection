import { Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { randomSymbol, SymbolId } from '../../SlotModule/SlotRules';

/** 格距（每列中心相距的 px），與場景 Cell 的 Y（243、81、−81、−243）一致。 */
const CELL_PITCH = 162;
/** 圖騰顯示尺寸（格子 162，圖騰留 6 px 邊）。 */
const SYMBOL_SIZE = 150;
/** 快轉速度（px／秒）。 */
const SPIN_SPEED = 1600;
/** 減速階段要再捲過的格數：4 個目標圖騰＋1 個收尾的隨機圖騰。 */
const STOP_CELLS = 5;
/** 減速階段捲到正確位置的距離（5 格 = 810 px）。 */
const STOP_DISTANCE = CELL_PITCH * STOP_CELLS;
/**
 * 一般停輪的煞車距離（px）：進入停輪後先維持快轉速度，剩最後這段距離才等減速到 0（停在衝過頭的最遠點）。
 * 越小停得越快越硬。200 px 時停輪約 (846 + 200) ÷ 1600 ≈ 0.65 秒（不含 0.2 秒回彈）。
 * 聽牌停輪不用這個值：從 slowSpeed 整段 846 px 等減速（慢慢停）。
 */
const STOP_BRAKE_DISTANCE = 200;
/**
 * 停輪回彈：衝過正確位置的距離（px）。必須小於一格，否則會多推一格圖。
 * 做法同共用底層的 breakAndBound：先煞車多滑一段，再拉回原位。
 */
const BOUNCE_OVERSHOOT = 36;
/** 停輪回彈：從衝過頭的位置拉回正確位置的秒數（對應底層 breakAndBoundTime）。 */
const BOUNCE_BACK_DURATION = 0.2;
/** 緩衝圖（SpinBuffer）位在第 0 列上方一格：243 + 162 = 405。 */
const BUFFER_Y = 243 + CELL_PITCH;
/** nudge 推輪：推過頭的距離（px），之後拉回定位，做出「頓一下」的手感。 */
const NUDGE_PUSH_OVERSHOOT = 18;
/** 消牌掉落：落地時往下沉的距離（px），之後彈回定位。 */
const DROP_SETTLE_DIP = 8;

/**
 * 聽牌參數（由 SlotGameController 的 @property 傳入，可在編輯器調整）。
 * - duration：聽牌多轉的秒數（從 startPrewin 開始算，到開始換結果圖為止）。
 * - holdRatio：前段維持一般轉速的比例；其餘時間用 smoothstep 煞到 slowSpeed。
 * - slowSpeed：煞完後的最低速度（px／秒）；時間到後從這個速度整段等減速換入結果圖並停住，再回彈。
 */
export interface PrewinSettings { duration: number; holdRatio: number; slowSpeed: number; }

/**
 * 單一輪的捲動演出（不決定結果，只負責「轉到指定的四格」）。
 *
 * 做法：沿用場景裡 4 個 Cell 的 Symbol Sprite，再於執行時多建一個 SpinBuffer 放在最上方，共 5 張圖循環使用。
 * - strip[0] 是緩衝圖（遮罩外、正要捲入），strip[1..4] 是可視的第 0～3 列。
 * - 捲動時只改每張圖的局部 Y（往下移 offset），CellFrame 外框固定不動。
 * - offset 每累積滿一格（162 px）就把 strip 往下推一格：最底的圖丟掉、頂端補新圖，offset 歸零重來，
 *   視覺上就是連續往下捲。
 * - 停輪：快轉時間到且剛好跨過格界時，改成減速階段，把目標四格反向排入佇列（最下面那列最先進場），
 *   捲完 5 格再多滑 BOUNCE_OVERSHOOT（一般：維持快轉速度、最後 STOP_BRAKE_DISTANCE 煞停；
 *   聽牌：從 slowSpeed 整段等減速；起始速度都等於進停輪前的速度，不會突然變快），
 *   接著用 sine in-out 拉回正確位置（回彈），
 *   最後 setSymbols(target) 對齊正式結果。
 */
export class SlotReelView {
    /** 4 個可視格的 Sprite（上→下），取自場景 Cell01～Cell04 的 Symbol 子節點。 */
    readonly sprites: Sprite[];
    /** 執行時建立的緩衝圖 Sprite，位於第 0 列上方。 */
    private buffer: Sprite;
    /** 目前 5 張圖對應的圖騰：[緩衝, 第0列, 第1列, 第2列, 第3列]。 */
    private strip: SymbolId[];
    /** 目前往下捲的位移（0～162 px）。 */
    private offset = 0;
    /** 本次 spin 已經過的秒數（快轉階段用來判斷何時開始停輪）。 */
    private elapsed = 0;
    /** 減速階段經過的秒數；−1 代表減速已走完、進入回彈。 */
    private stopElapsed = 0;
    /** 減速階段上一幀已走的距離，用來算這一幀跨過幾個格界。 */
    private stopDistance = 0;
    /**
     * 進入減速那一幀「跨過格界後多走的距離」（0～1 格）。減速曲線從這裡接續，
     * 不歸零，否則畫面會往回跳一小段（看起來像頓一下再衝）。
     */
    private stopStart = 0;
    /** 回彈（拉回）階段進度 0～1；只在減速階段走完後才開始累加。 */
    private bounceElapsed = 0;
    /** 減速階段依序要推入頂端的圖騰。 */
    private queued: SymbolId[] = [];
    private stopping = false;
    /** spin() 回傳的 Promise 的 resolve；null 表示目前沒有在轉。true＝正常停妥，false＝被取消。 */
    private done: ((success: boolean) => void) | null = null;
    /** 本次要停出的四格（上→下）。 */
    private target: SymbolId[] = [];
    /** 快轉最短秒數，時間到後在下一個格界開始減速。Infinity＝一直轉到 startPrewin() 指定停輪時間。 */
    private delay = 0;
    /** 聽牌設定；null＝一般停輪。 */
    private prewin: PrewinSettings | null = null;
    /** 聽牌開始時的 elapsed（秒）。 */
    private prewinStart = 0;
    /** nudge 玩法的單段動畫（推輪／消牌／掉落）；null＝沒有在播。 */
    private anim: { elapsed: number; duration: number; step: (t: number) => void; finish: () => void;
        resolve: (ok: boolean) => void } | null = null;

    constructor(root: Node, private frames: Record<SymbolId, SpriteFrame>) {
        // 依 children 現有順序取前 4 個 Cell*，Hierarchy 重排會改變列順序。
        this.sprites = root.children.filter(n => n.name.startsWith('Cell')).slice(0, 4)
            .map(n => n.getChildByName('Symbol')!.getComponent(Sprite)!);
        if (this.sprites.length !== 4) throw new Error('Reel requires four existing symbol cells');
        const bufferNode = new Node('SpinBuffer');
        bufferNode.layer = root.layer;
        root.addChild(bufferNode);
        bufferNode.addComponent(UITransform).setContentSize(SYMBOL_SIZE, SYMBOL_SIZE);
        this.buffer = bufferNode.addComponent(Sprite);
        // 場景格子的 Sprite 是 CUSTOM＋不裁切（trim=false）。新建 Sprite 預設 trim=true，
        // 裁切後的圖會被拉滿 150×150，轉動時看起來變大、停輪換回格子 Sprite 又縮回，必須一致。
        [this.buffer, ...this.sprites].forEach(sprite => {
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.trim = false;
            sprite.node.getComponent(UITransform)!.setContentSize(SYMBOL_SIZE, SYMBOL_SIZE);
        });
        // 由場景目前擺的圖反查圖騰 ID，讓開場盤面與編輯器看到的一致。
        this.strip = [randomSymbol(Math.random), ...this.sprites.map(sprite =>
            (Object.keys(frames) as SymbolId[]).find(key => frames[key] === sprite.spriteFrame) || 'Symbol01')];
        this.render();
    }

    /**
     * 開始轉動，最後停在 target（上→下四格）。
     * @param delay 快轉最短秒數；左到右各輪給遞增的值，達成依序停輪
     * @returns 停妥回傳 true；被 cancel() 或再次 spin() 中斷回傳 false
     */
    spin(target: SymbolId[], delay: number): Promise<boolean> {
        this.cancel();
        this.target = target.slice();
        this.delay = delay;
        this.elapsed = this.stopElapsed = this.stopDistance = this.stopStart = this.bounceElapsed = this.offset = 0;
        this.stopping = false;
        this.prewin = null;
        return new Promise(resolve => { this.done = resolve; });
    }

    /**
     * 進入聽牌：從現在起再轉 settings.duration 秒才開始換結果圖。
     * 速度曲線：前 holdRatio 維持一般轉速 → 後段 smoothstep（頭尾都緩，才有「由快變慢」的感覺）煞到 slowSpeed
     * → 時間到後在下一個格界開始，從 slowSpeed 整段等減速換入結果圖並停住 → 回彈。
     * 必須在快轉階段呼叫（通常 spin 時 delay 給 Infinity，等前一輪停妥再呼叫）；已經在停輪就忽略。
     */
    startPrewin(settings: PrewinSettings): void {
        if (!this.done || this.stopping) return;
        this.prewin = { ...settings, slowSpeed: Math.max(60, Math.min(SPIN_SPEED, settings.slowSpeed)) };
        this.prewinStart = this.elapsed;
        this.delay = this.elapsed + Math.max(0, settings.duration);
    }

    /** 是否正在聽牌（從 startPrewin 到停妥）。 */
    get prewinActive(): boolean { return !!this.done && !!this.prewin; }

    /** 依聽牌曲線算出目前速度。 */
    private prewinSpeed(): number {
        const prewin = this.prewin!;
        const t = prewin.duration > 0 ? Math.min(1, (this.elapsed - this.prewinStart) / prewin.duration) : 1;
        if (t <= prewin.holdRatio) return SPIN_SPEED;
        const x = (t - prewin.holdRatio) / Math.max(0.0001, 1 - prewin.holdRatio);
        const smooth = x * x * (3 - 2 * x);
        return SPIN_SPEED + (prewin.slowSpeed - SPIN_SPEED) * smooth;
    }

    /**
     * 停輪階段經過 time 秒時，從進入停輪那個格界起已捲的距離（含起點 stopStart）。回傳 finished＝已走到衝過頭的最遠點。
     * 統一成「先等速、再等減速到 0」，起始速度等於進入停輪前的速度，速度連續、不會突然加速：
     * - 一般：維持 SPIN_SPEED，剩最後 STOP_BRAKE_DISTANCE 才煞停（快停）。
     * - 聽牌：從 slowSpeed 起整段 810＋衝過頭等減速（慢慢停，時長 = 2 × 距離 ÷ slowSpeed）。
     * （舊版一般停輪用固定 0.9 秒的 ease-out cubic，起始速度約 2800 px/秒，比快轉快 70%，每輪停輪時會突然衝一下。）
     */
    private stopDistanceAt(time: number): { distance: number; finished: boolean } {
        const total = STOP_DISTANCE + BOUNCE_OVERSHOOT;
        const speed = this.prewin ? this.prewin.slowSpeed : SPIN_SPEED;
        const brakeDistance = this.prewin ? total : STOP_BRAKE_DISTANCE;
        const brakeStart = Math.max(this.stopStart, total - brakeDistance);
        const cruise = (brakeStart - this.stopStart) / speed;
        if (time <= cruise) return { distance: this.stopStart + speed * time, finished: false };
        // 等減速：初速 speed、在 brake 秒內停下，走的距離剛好是 total − brakeStart（brake = 2 × 距離 ÷ 初速）。
        const brake = 2 * (total - brakeStart) / speed;
        const tau = Math.min(brake, time - cruise);
        return { distance: brakeStart + speed * tau - speed * tau * tau / (2 * brake), finished: tau >= brake };
    }

    /** 由 SlotGameController.update() 每幀呼叫；dt 已乘上預覽測試速度。 */
    update(dt: number): void {
        if (this.anim) {
            const anim = this.anim;
            anim.elapsed += dt;
            const t = Math.min(1, anim.elapsed / anim.duration);
            anim.step(t);
            if (t >= 1) {
                this.anim = null;
                anim.finish();
                anim.resolve(true);
            }
            return;
        }
        if (!this.done) return;
        this.elapsed += dt;
        if (!this.stopping) {
            // 快轉階段：往下捲，頂端補隨機圖騰（純裝飾，不影響結果）。一般等速；聽牌時依曲線變慢。
            this.offset += dt * (this.prewin ? this.prewinSpeed() : SPIN_SPEED);
            while (this.offset >= CELL_PITCH) {
                this.offset -= CELL_PITCH;
                this.advance(randomSymbol(Math.random));
                if (this.elapsed >= this.delay) {
                    // 剛好在格界：切到減速階段。佇列反向放目標四格（第 3 列先進場），最後再補一張收尾圖
                    // 當作停輪後的緩衝圖。這一幀跨過格界後多走的距離保留成減速起點（不足一格；
                    // 預覽加速到一幀超過一格時壓在一格內），位置與速度都連續。
                    this.stopping = true;
                    this.offset = Math.min(this.offset, CELL_PITCH * 0.99);
                    this.stopStart = this.stopDistance = this.offset;
                    this.queued = [...this.target].reverse().concat(randomSymbol(Math.random));
                    break;
                }
            }
        } else if (this.stopElapsed >= 0) {
            // 減速階段：距離由 stopDistanceAt() 決定（一般維持快轉再短距離煞停；聽牌從低速整段等減速），
            // 每跨過一個格界就從佇列推入一張圖。走到 810 時還有一點速度，順勢多滑 BOUNCE_OVERSHOOT 才停
            // （衝過頭的距離小於一格，不會多推圖）。stopElapsed 為停輪階段經過的秒數，走完設成 −1 進入回彈。
            this.stopElapsed += dt;
            const { distance, finished } = this.stopDistanceAt(this.stopElapsed);
            if (finished) this.stopElapsed = -1;
            // 加極小值避免浮點誤差讓 810 被算成 809.9999 而少推一格。
            let crossed = Math.floor((distance + 0.00001) / CELL_PITCH) - Math.floor((this.stopDistance + 0.00001) / CELL_PITCH);
            while (crossed-- > 0) this.advance(this.queued.shift()!);
            this.stopDistance = distance;
            this.offset = distance - Math.floor((distance + 0.00001) / CELL_PITCH) * CELL_PITCH;
            if (this.offset < 0) this.offset = 0;
        } else {
            // 回彈階段：盤面已是目標四格，只把衝過頭的位移用 sine in-out 拉回 0，不再推圖。
            this.bounceElapsed = Math.min(1, this.bounceElapsed + dt / BOUNCE_BACK_DURATION);
            this.offset = BOUNCE_OVERSHOOT * (1 + Math.cos(Math.PI * this.bounceElapsed)) / 2;
            if (this.bounceElapsed >= 1) {
                // 以正式結果覆蓋，確保最終四格一定與 SpinResult 一致。
                this.setSymbols(this.target);
                const resolve = this.done!;
                this.done = null;
                resolve(true);
                return;
            }
        }
        this.render();
    }

    /** 直接把四格設成指定圖騰（停輪對齊、擊敗轉 Wild、取消時還原盤面都用它）。 */
    setSymbols(symbols: SymbolId[]): void {
        this.strip = [randomSymbol(Math.random), ...symbols];
        this.offset = 0;
        this.render();
        this.sprites.forEach(sprite => sprite.node.setScale(1, 1, 1));
    }

    /** 播一段 duration 秒的動畫，每幀以進度 t（0～1）呼叫 step，結束呼叫 finish。被 cancel() 中斷時回傳 false。 */
    private play(duration: number, step: (t: number) => void, finish: () => void): Promise<boolean> {
        this.cancel();
        step(0);
        return new Promise(resolve => {
            this.anim = { elapsed: 0, duration: Math.max(0.001, duration), step, finish, resolve };
        });
    }

    /**
     * nudge 推輪：整輪往下推 1 格，target 是推完後的四格（target[0] 是從上方推進來的新圖）。
     * 前 75% 以 ease-out 推到「1 格＋NUDGE_PUSH_OVERSHOOT」，後 25% 用 sine 拉回定位。
     * 推過 1 格的那一刻 strip 往下推一格（最下面的圖推出遮罩），之後的位移只剩推過頭的那一小段。
     */
    nudgeDown(target: SymbolId[], duration: number): Promise<boolean> {
        const total = CELL_PITCH + NUDGE_PUSH_OVERSHOOT;
        let advanced = false;
        return this.play(duration, t => {
            if (t === 0) { this.strip[0] = target[0]; advanced = false; }
            const distance = t < 0.75
                ? total * (1 - Math.pow(1 - t / 0.75, 2))
                : total - NUDGE_PUSH_OVERSHOOT * (1 - Math.cos(Math.PI * (t - 0.75) / 0.25)) / 2;
            if (!advanced && distance >= CELL_PITCH) { this.advance(randomSymbol(Math.random)); advanced = true; }
            this.offset = advanced ? distance - CELL_PITCH : distance;
            this.render();
        }, () => this.setSymbols(target));
    }

    /** 消牌：rows 這幾列的圖騰縮小消失（先微微放大再縮到 0）。結束時那幾格保持縮到 0，等 dropIn 補牌。 */
    vanish(rows: number[], duration: number): Promise<boolean> {
        return this.play(duration, t => {
            const scale = t < 0.25 ? 1 + 0.15 * (t / 0.25) : 1.15 * (1 - (t - 0.25) / 0.75);
            rows.forEach(row => this.sprites[row].node.setScale(scale, scale, 1));
        }, () => rows.forEach(row => this.sprites[row].node.setScale(0, 0, 1)));
    }

    /**
     * 消牌後掉落：removedRows 是這一輪被消掉的列，target 是掉落後的四格（上方是新補的圖，下方是留下來的圖）。
     * 留下來的圖從原本的列掉到新位置；新圖從遮罩上方掉進來（全部掉 removedRows.length 格）。
     * 前 85% 以重力加速（t²）落下，最後 15% 往下沉 DROP_SETTLE_DIP 再彈回。
     */
    dropIn(removedRows: number[], target: SymbolId[], duration: number): Promise<boolean> {
        const removed = new Set(removedRows);
        const gap = removed.size;
        const survivors = [0, 1, 2, 3].filter(row => !removed.has(row));
        // falls[最終列] = 要掉的格數：新圖都掉 gap 格；第 j 個留下的圖從 survivors[j] 掉到 gap + j。
        const falls = [0, 1, 2, 3].map(row => row < gap ? gap : gap + (row - gap) - survivors[row - gap]);
        return this.play(duration, t => {
            if (t === 0) {
                this.strip = [randomSymbol(Math.random), ...target];
                this.offset = 0;
                this.render();
                this.sprites.forEach(sprite => sprite.node.setScale(1, 1, 1));
            }
            this.sprites.forEach((sprite, row) => {
                if (!falls[row]) return;
                const y = t < 0.85
                    ? falls[row] * CELL_PITCH * (1 - Math.pow(t / 0.85, 2))
                    : -DROP_SETTLE_DIP * Math.sin(Math.PI * (t - 0.85) / 0.15);
                sprite.node.setPosition(0, y);
            });
        }, () => this.setSymbols(target));
    }

    /** 目前畫面上四格（上→下）的圖騰。 */
    getSymbols(): SymbolId[] { return this.strip.slice(1); }

    /** 中斷轉動與 nudge 動畫：位置與縮放歸零，等待中的 spin()／動畫以 false 結束。 */
    cancel(): void {
        const resolve = this.done;
        const anim = this.anim;
        this.done = null;
        this.anim = null;
        this.offset = 0;
        this.render();
        this.sprites.forEach(sprite => sprite.node.setScale(1, 1, 1));
        if (resolve) resolve(false);
        if (anim) anim.resolve(false);
    }

    /** 整條往下推一格：最底的圖丟掉，新圖從頂端（緩衝位置）進來。 */
    private advance(symbol: SymbolId): void { this.strip.pop(); this.strip.unshift(symbol); }
    /** 依 strip 與 offset 更新 5 張圖的貼圖與位置。可視格的 Symbol 是 Cell 的子節點，所以 Y 只需 −offset。 */
    private render(): void {
        this.buffer.spriteFrame = this.frames[this.strip[0]];
        this.buffer.node.setPosition(0, BUFFER_Y - this.offset);
        this.sprites.forEach((sprite, row) => {
            sprite.spriteFrame = this.frames[this.strip[row + 1]];
            sprite.node.setPosition(0, -this.offset);
        });
    }
}
