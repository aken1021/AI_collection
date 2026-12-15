import { Color, Graphics, Node, UITransform, Vec3 } from 'cc';
import { ParticlePalette } from './DefeatParticleFx';

/** 登場特效總長（秒，遊戲時間）。 */
export const ENTRANCE_SECONDS = 0.9;
/** 角色彈出（0.6 → 1.08 → 1 倍）的秒數。 */
const POP_SECONDS = 0.45;
/** 彈出起始倍率與衝過頭倍率。 */
const POP_FROM = 0.6;
const POP_PEAK = 1.08;
/** 光柱：最寬寬度、高度（相對角色高度）、垂直分段數（越上面越淡）。 */
const PILLAR_WIDTH = 120;
const PILLAR_HEIGHT_RATIO = 1.2;
const PILLAR_SEGMENTS = 6;
/** 腳下擴散光環：最大半徑與扁平比例（y／x）；第二圈延遲秒數。 */
const RING_RADIUS = 150;
const RING_FLATTEN = 0.28;
const RING_DELAY = 0.12;
/** 往上飄的火花數。 */
const SPARK_COUNT = 16;
/** 胸口閃光秒數。 */
const FLASH_SECONDS = 0.3;

interface Spark { x: number; vy: number; sway: number; phase: number; delay: number; life: number; size: number; }
interface Entry {
    body: Node;
    baseScale: Vec3;
    /** 腳底位置（特效節點的局部座標）與角色高度。 */
    x: number; y: number; height: number;
    elapsed: number;
    palette: ParticlePalette;
    sparks: Spark[];
}

/**
 * 新角色登場特效（純畫面，不影響結果）：
 * - 後層（角色後面）：由腳底往上的光柱（先變寬再收窄淡出、越上面越淡）＋兩圈腳下扁平擴散光環。
 * - 前層（角色前面）：胸口一下閃光＋從腳底往上飄散的火花。
 * - 角色本身：以腳底為中心 0.6 → 1.08 → 1 倍彈出（透明度淡入由控制器負責）。
 *
 * 兩個 Graphics 節點都是 BattleRoot 的直接子節點、位置為 0，所以共用 space（BattleRoot 的 UITransform）的局部座標。
 * update(dt) 由控制器每幀呼叫（dt 已乘上預覽速度）；clear() 立即結束並把角色縮放還原。
 */
export class FighterEntranceFx {
    private entries: Entry[] = [];
    private readonly tint = new Color();

    constructor(private readonly back: Graphics, private readonly front: Graphics, private readonly space: UITransform) {}

    get active(): boolean { return this.entries.length > 0; }

    /** 在 body（角色 Spine 節點，錨點在腳底）身上播放登場特效。同一個角色重複播放時沿用原本的基準縮放。 */
    play(body: Node, palette: ParticlePalette): void {
        const previous = this.entries.find(entry => entry.body === body);
        const baseScale = previous ? previous.baseScale : body.scale.clone();
        this.entries = this.entries.filter(entry => entry.body !== body);
        const feet = this.space.convertToNodeSpaceAR(body.worldPosition);
        const height = body.getComponent(UITransform)?.height ?? 280;
        const sparks = Array.from({ length: SPARK_COUNT }, (_, i) => ({
            x: (i / (SPARK_COUNT - 1) - 0.5) * 100 + (Math.random() - 0.5) * 20,
            vy: 220 + Math.random() * 180,
            sway: 8 + Math.random() * 14,
            phase: Math.random() * Math.PI * 2,
            delay: Math.random() * 0.25,
            life: 0.45 + Math.random() * 0.2,
            size: 3 + Math.random() * 3,
        }));
        this.entries.push({ body, baseScale, x: feet.x, y: feet.y, height, elapsed: 0, palette, sparks });
        this.applyScale(this.entries[this.entries.length - 1]);
        this.draw();
    }

    update(dt: number): void {
        if (!this.active) return;
        this.entries = this.entries.filter(entry => {
            entry.elapsed += dt;
            this.applyScale(entry);
            return entry.elapsed < ENTRANCE_SECONDS;
        });
        this.draw();
    }

    clear(): void {
        this.entries.forEach(entry => {
            if (entry.body.isValid) entry.body.setScale(entry.baseScale);
        });
        this.entries = [];
        this.back.clear();
        this.front.clear();
    }

    /** 角色彈出：前 60% easeOut 衝到 POP_PEAK，後 40% sine 回到 1；之後固定基準縮放。 */
    private applyScale(entry: Entry): void {
        if (!entry.body.isValid) return;
        const t = Math.min(1, entry.elapsed / POP_SECONDS);
        const popAt = 0.6;
        const scale = t < popAt
            ? POP_FROM + (POP_PEAK - POP_FROM) * (1 - Math.pow(1 - t / popAt, 2))
            : POP_PEAK + (1 - POP_PEAK) * (1 - Math.cos(Math.PI * (t - popAt) / (1 - popAt))) / 2;
        const base = entry.baseScale;
        entry.body.setScale(base.x * scale, base.y * scale, base.z);
    }

    private fill(g: Graphics, color: Color, alpha: number): void {
        this.tint.set(color.r, color.g, color.b, Math.max(0, Math.min(255, Math.round(alpha))));
        g.fillColor = this.tint;
    }

    private draw(): void {
        const back = this.back, front = this.front;
        back.clear();
        front.clear();
        for (const entry of this.entries) {
            const t = Math.min(1, entry.elapsed / ENTRANCE_SECONDS);
            const { glow, core } = entry.palette;
            // 光柱：0.15 前快速展開，之後慢慢收窄並淡出；分段畫，越上面越淡。
            const grow = Math.min(1, t / 0.15);
            const fade = t < 0.15 ? grow : 1 - (t - 0.15) / 0.85;
            const width = PILLAR_WIDTH * grow * (1 - 0.5 * Math.max(0, t - 0.15));
            const pillarHeight = entry.height * PILLAR_HEIGHT_RATIO;
            const segment = pillarHeight / PILLAR_SEGMENTS;
            for (let i = 0; i < PILLAR_SEGMENTS; i++) {
                const upper = 1 - i / PILLAR_SEGMENTS;
                const y = entry.y - 10 + i * segment;
                this.fill(back, glow, 70 * fade * upper);
                back.rect(entry.x - width * 0.8, y, width * 1.6, segment);
                back.fill();
                this.fill(back, glow, 120 * fade * upper);
                back.rect(entry.x - width / 2, y, width, segment);
                back.fill();
                this.fill(back, core, 200 * fade * upper);
                back.rect(entry.x - width * 0.15, y, width * 0.3, segment);
                back.fill();
            }
            // 腳下兩圈扁平擴散光環。
            for (const delay of [0, RING_DELAY]) {
                const local = (entry.elapsed - delay) / (ENTRANCE_SECONDS - delay);
                if (local <= 0 || local >= 1) continue;
                const out = 1 - (1 - local) * (1 - local);
                const radius = 30 + RING_RADIUS * out;
                this.tint.set(glow.r, glow.g, glow.b, Math.round(230 * (1 - local)));
                back.strokeColor = this.tint;
                back.lineWidth = Math.max(0.5, 7 * (1 - local));
                back.ellipse(entry.x, entry.y, radius, radius * RING_FLATTEN);
                back.stroke();
            }
            // 胸口閃光：一開始最亮，往外擴大並快速消失。
            if (entry.elapsed < FLASH_SECONDS) {
                const f = entry.elapsed / FLASH_SECONDS;
                const chestY = entry.y + entry.height * 0.5;
                this.fill(front, glow, 150 * (1 - f));
                front.circle(entry.x, chestY, 40 + 70 * f);
                front.fill();
                this.fill(front, core, 230 * (1 - f) * (1 - f));
                front.circle(entry.x, chestY, 30 * (1 - f) + 4);
                front.fill();
            }
            // 火花：從腳底往上飄（越飄越慢）、左右輕微擺動、邊飄邊縮小淡出。
            for (const spark of entry.sparks) {
                const age = entry.elapsed - spark.delay;
                if (age <= 0 || age >= spark.life) continue;
                const k = age / spark.life;
                const x = entry.x + spark.x + Math.sin(spark.phase + age * 9) * spark.sway;
                const y = entry.y + spark.vy * age * (1 - k / 2);
                this.fill(front, glow, 220 * (1 - k));
                front.circle(x, y, spark.size * (1 - k) + 1);
                front.fill();
                this.fill(front, core, 255 * (1 - k));
                front.circle(x, y, spark.size * 0.45 * (1 - k));
                front.fill();
            }
        }
    }
}
