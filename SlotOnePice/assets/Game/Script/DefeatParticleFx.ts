import { Color, Graphics, Vec3 } from 'cc';

/** 粒子配色：glow＝外暈與拖尾，core＝中心亮點。 */
export interface ParticlePalette { glow: Color; core: Color }
/** 左方角色（Symbol05）紅色、右方角色（M1）藍色。 */
export const PARTICLE_PALETTE: Record<'left' | 'right', ParticlePalette> = {
    left: { glow: new Color(255, 64, 52), core: new Color(255, 228, 214) },
    right: { glow: new Color(64, 150, 255), core: new Color(218, 238, 255) },
};

/** 同一批粒子依序射出的間隔（秒）；越晚射出飛得越快，全部同時抵達。 */
const LAUNCH_STAGGER = 0.05;
/** 拖尾保留的歷史位置數。 */
const TRAIL_LENGTH = 9;
/** 炸開的秒數、火花數與火花飛散距離。 */
const BURST_SECONDS = 0.45;
const BURST_SPARKS = 12;
const BURST_SPARK_DISTANCE = 92;
/** 射出瞬間在角色身上的小爆光秒數。 */
const MUZZLE_SECONDS = 0.25;

interface Flight {
    p0: Vec3; p1: Vec3; p2: Vec3; p3: Vec3;
    delay: number; duration: number; elapsed: number;
    palette: ParticlePalette;
    trail: Vec3[];
}
interface Burst {
    x: number; y: number; elapsed: number; duration: number; scale: number;
    palette: ParticlePalette;
    sparks: { dx: number; dy: number; size: number }[];
}

/**
 * 角色被擊敗時的「光球飛行 → 炸開」特效（純畫面，不決定結果）。
 *
 * 做法：一個 Graphics 每幀重畫所有光球（外暈＋中心亮點＋拖尾）與炸開（閃光＋擴散圓環＋火花）。
 * - launch()：從角色身上射出 targets.length 顆光球，沿三次貝茲曲線先往外上方拋，再俯衝到各目標格。
 *   每顆延遲 LAUNCH_STAGGER 射出、但飛行時間扣掉延遲，所以全部在 flightSeconds 同時抵達。
 * - explode()：所有光球在目標格同時炸開（呼叫端在同一刻換牌）。
 * - update(dt) 由控制器每幀呼叫（dt 已乘上預覽速度），clear() 用於取消這手。
 * 座標一律是 Graphics 所在節點的局部座標。
 */
export class DefeatParticleFx {
    private flights: Flight[] = [];
    private bursts: Burst[] = [];
    private readonly tint = new Color();

    constructor(private readonly graphics: Graphics) {}

    get active(): boolean { return this.flights.length > 0 || this.bursts.length > 0; }

    /**
     * 射出光球。side：-1 左方角色（曲線往左外側拋）、1 右方角色（往右外側拋）。
     * 回傳後須在 flightSeconds 之後呼叫 explode()。
     */
    launch(from: Vec3, targets: Vec3[], side: -1 | 1, palette: ParticlePalette, flightSeconds: number): void {
        const count = targets.length;
        targets.forEach((target, index) => {
            // 依序號把曲線分散成扇形，再加一點亂數，避免多顆光球疊在同一條路徑上。
            const spread = count > 1 ? index / (count - 1) : 0.5;
            const jitter = () => (Math.random() - 0.5) * 40;
            const p0 = from.clone();
            const p3 = target.clone();
            const p1 = new Vec3(p0.x + side * (70 + spread * 150) + jitter(), p0.y + 150 + (1 - spread) * 120 + jitter(), 0);
            const p2 = new Vec3(p3.x + side * (30 + spread * 70) + jitter(), p3.y + 210 + spread * 90 + jitter(), 0);
            const delay = Math.min(index * LAUNCH_STAGGER, flightSeconds * 0.4);
            this.flights.push({ p0, p1, p2, p3, delay, duration: flightSeconds - delay, elapsed: 0, palette, trail: [] });
        });
        this.bursts.push(this.makeBurst(from.x, from.y, palette, MUZZLE_SECONDS, 0.55));
        this.draw();
    }

    /** 所有飛行中的光球在各自的目標格炸開。 */
    explode(): void {
        this.flights.forEach(flight => this.bursts.push(this.makeBurst(flight.p3.x, flight.p3.y, flight.palette, BURST_SECONDS, 1)));
        this.flights = [];
        this.draw();
    }

    update(dt: number): void {
        if (!this.active) return;
        this.flights.forEach(flight => {
            flight.elapsed += dt;
            if (flight.elapsed < flight.delay) return;
            flight.trail.unshift(this.position(flight));
            if (flight.trail.length > TRAIL_LENGTH) flight.trail.length = TRAIL_LENGTH;
        });
        this.bursts = this.bursts.filter(burst => (burst.elapsed += dt) < burst.duration);
        this.draw();
    }

    clear(): void {
        this.flights = [];
        this.bursts = [];
        this.graphics.clear();
    }

    /** 光球目前位置：時間曲線先慢後快（俯衝撞擊感），最後停在終點等 explode()。 */
    private position(flight: Flight): Vec3 {
        const t = Math.min(1, Math.max(0, (flight.elapsed - flight.delay) / flight.duration));
        const u = 0.35 * t + 0.65 * t * t;
        const v = 1 - u;
        const a = v * v * v, b = 3 * v * v * u, c = 3 * v * u * u, d = u * u * u;
        return new Vec3(
            a * flight.p0.x + b * flight.p1.x + c * flight.p2.x + d * flight.p3.x,
            a * flight.p0.y + b * flight.p1.y + c * flight.p2.y + d * flight.p3.y, 0);
    }

    private makeBurst(x: number, y: number, palette: ParticlePalette, duration: number, scale: number): Burst {
        const sparks = Array.from({ length: BURST_SPARKS }, (_, i) => {
            const angle = (i / BURST_SPARKS) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
            const distance = BURST_SPARK_DISTANCE * scale * (0.7 + Math.random() * 0.5);
            return { dx: Math.cos(angle) * distance, dy: Math.sin(angle) * distance, size: (3 + Math.random() * 3) * scale };
        });
        return { x, y, elapsed: 0, duration, scale, palette, sparks };
    }

    private fill(color: Color, alpha: number, x: number, y: number, radius: number): void {
        if (alpha <= 0 || radius <= 0) return;
        this.tint.set(color.r, color.g, color.b, Math.min(255, Math.round(alpha)));
        this.graphics.fillColor = this.tint;
        this.graphics.circle(x, y, radius);
        this.graphics.fill();
    }

    private draw(): void {
        const g = this.graphics;
        g.clear();
        for (const flight of this.flights) {
            if (!flight.trail.length) continue;
            const { glow, core } = flight.palette;
            // 拖尾：越舊越小越淡。
            flight.trail.forEach((point, k) => {
                const fade = 1 - k / TRAIL_LENGTH;
                this.fill(glow, 150 * fade, point.x, point.y, 11 * fade);
            });
            const head = flight.trail[0];
            this.fill(glow, 55, head.x, head.y, 25);
            this.fill(glow, 150, head.x, head.y, 15);
            this.fill(core, 255, head.x, head.y, 7);
        }
        for (const burst of this.bursts) {
            const t = burst.elapsed / burst.duration;
            const out = 1 - (1 - t) * (1 - t);
            const { glow, core } = burst.palette;
            // 中心閃光：一開始最亮，快速縮小消失。
            this.fill(glow, 170 * (1 - t), burst.x, burst.y, (34 + 30 * out) * burst.scale);
            this.fill(core, 240 * (1 - t) * (1 - t), burst.x, burst.y, 26 * (1 - t) * burst.scale);
            // 擴散圓環。
            this.tint.set(glow.r, glow.g, glow.b, Math.round(255 * (1 - t)));
            g.strokeColor = this.tint;
            g.lineWidth = Math.max(0.5, 7 * (1 - t) * burst.scale);
            g.circle(burst.x, burst.y, (18 + 78 * out) * burst.scale);
            g.stroke();
            // 火花：往外減速飛散、邊飛邊縮小。
            burst.sparks.forEach(spark => {
                const x = burst.x + spark.dx * out, y = burst.y + spark.dy * out;
                this.fill(glow, 220 * (1 - t), x, y, spark.size * (1 - t) + 1);
                this.fill(core, 255 * (1 - t), x, y, spark.size * 0.45 * (1 - t));
            });
        }
    }
}
