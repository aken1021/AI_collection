// 程式特效範本（slot-code-fx）——Cocos Creator 3.8
// 用法：複製到 assets/Game/Script/Fx/G<編號>_CodeFx.ts，把檔內所有 G0000 換成遊戲編號。
// 方法來源：pixelfx（https://github.com/patch-gg/pixelfx，MIT）與 Hugo Duprez 的「程式是黏土、相信眼睛、餵參考」。
//
// 合約（細節見 skill 的 SKILL.md）：
// - 兩層：color 層（一般混合：煙、實體碎片）與 light 層（加色：光暈、火花、星光）。亮靠 light 層，不靠大片飽和色。
// - 固定步長 1/120 秒模擬：30 fps 手機與 60 fps 桌機看起來一樣。
// - 可重現：只用 FxRng（有種子），不准 Math.random；同種子同畫面。
// - 不每幀配置：sprite 池＋粒子物件池，所有程式貼圖在同一張圖、light 層共用一個材質（可合批）。
// - 編排用特效自己的時間（at），才吃得到 timeScale 與 freeze（停格）。
// - 一次性特效結束時畫面必須清空（alive() 變 false、全部 sprite 隱藏）。

import {
  _decorator, Component, Node, Sprite, SpriteFrame, Texture2D, ImageAsset, Material,
  builtinResMgr, gfx, Color, Vec3, Vec2, Rect, Size, UITransform,
} from "cc";

const { ccclass, property } = _decorator;

// ───────────────────────── 基本工具 ─────────────────────────

const TAU = Math.PI * 2;
const STEP = 1 / 120;

export const ease = {
  outExpo: (u: number) => (u >= 1 ? 1 : 1 - Math.pow(2, -10 * u)),
  outQuad: (u: number) => 1 - (1 - u) * (1 - u),
  inQuad: (u: number) => u * u,
  outBack: (u: number) => 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2),
};

/** 有種子的亂數（mulberry32）：同種子同序列 */
export class FxRng {
  private s: number;
  constructor(seed = 1) { this.s = seed >>> 0 || 1; }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number { return a + (b - a) * this.next(); }
  sign(): number { return this.next() < 0.5 ? -1 : 1; }
  angle(): number { return this.next() * TAU; }
}

/** 色盤：亮→暗（第 0 階是最亮的芯）。加色層變暗＝變淡，所以淡出靠往暗端走。 */
export const FX_PALETTES: Record<string, string[]> = {
  gold: ["#ffffff", "#fff8dc", "#ffe28a", "#f4b73c", "#b8761c", "#3e2406"],
  fire: ["#ffffff", "#fff1c8", "#ffcf6a", "#ff9a2e", "#c8501a", "#4a1606"],
  moon: ["#ffffff", "#f7eeff", "#e6c8ff", "#daaefe", "#8f5fe0", "#24124a"],
  ice: ["#ffffff", "#eafcff", "#a8ecff", "#5cc8ff", "#2a78d8", "#0c1e48"],
  jade: ["#ffffff", "#eafff2", "#a8f5c8", "#4fd890", "#1e8a52", "#06301a"],
  ruby: ["#ffffff", "#ffe8ec", "#ff9fb2", "#ff4d6d", "#b0123a", "#3a0412"],
  smoke: ["#d8d2cc", "#a8a09a", "#7a726c", "#504a46", "#302c2a", "#181614"],
};

const PALETTE_CACHE = new Map<string, Color[]>();
/** 取色盤（名稱或 hex 陣列），重新取樣成 n 階 */
export function fitPalette(p: string | string[] | undefined, n = 6): Color[] {
  const key = (Array.isArray(p) ? p.join(",") : p ?? "gold") + "/" + n;
  const hit = PALETTE_CACHE.get(key);
  if (hit) return hit;
  const hex = Array.isArray(p) ? p : FX_PALETTES[p ?? "gold"] ?? FX_PALETTES.gold;
  const src = hex.map((h) => new Color().fromHEX(h));
  const out: Color[] = [];
  for (let i = 0; i < n; i++) {
    const f = n === 1 ? 0 : (i / (n - 1)) * (src.length - 1);
    const a = src[Math.floor(f)], b = src[Math.min(src.length - 1, Math.floor(f) + 1)], k = f - Math.floor(f);
    out.push(new Color(a.r + (b.r - a.r) * k, a.g + (b.g - a.g) * k, a.b + (b.b - a.b) * k, 255));
  }
  PALETTE_CACHE.set(key, out);
  return out;
}

// ───────────────────────── 程式貼圖（同一張圖，light 層才能合批） ─────────────────────────

type FrameName = "dot" | "star" | "line" | "ring";
const ATLAS_W = 128, ATLAS_H = 104;
/** 區塊之間留 4 像素空白，線性濾波才不會互相滲色 */
const REGIONS: Record<FrameName, [number, number, number, number]> = {
  dot: [0, 0, 32, 32],
  star: [36, 0, 32, 32],
  line: [72, 0, 32, 8],
  ring: [0, 36, 64, 64],
};
let FX_FRAMES: Record<FrameName, SpriteFrame> | null = null;
let FX_ADD_MATERIAL: Material | null = null;

function alphaOf(name: FrameName, x: number, y: number, w: number, h: number): number {
  const cx = w / 2, cy = h / 2;
  switch (name) {
    case "dot": { // 柔光點：中心亮、往外淡
      const d = Math.hypot(x - cx, y - cy) / cx;
      return Math.pow(Math.max(0, 1 - d), 1.6);
    }
    case "star": { // 十字星芒＋小芯
      const dx = Math.abs(x - cx) / cx, dy = Math.abs(y - cy) / cy;
      const hor = Math.max(0, 1 - Math.abs(y - cy) / 1.6) * Math.pow(Math.max(0, 1 - dx), 1.5);
      const ver = Math.max(0, 1 - Math.abs(x - cx) / 1.6) * Math.pow(Math.max(0, 1 - dy), 1.5);
      const core = Math.pow(Math.max(0, 1 - Math.hypot(dx, dy) * 2.2), 2);
      return Math.min(1, Math.max(hor, ver) + core);
    }
    case "line": { // 膠囊線：兩端圓頭、邊緣柔化
      const r = h / 2, px = Math.min(w - r, Math.max(r, x));
      return Math.min(1, (1 - Math.hypot(x - px, y - r) / r) * 2.2);
    }
    case "ring": { // 細環＋淡淡的內外暈
      const d = Math.hypot(x - cx, y - cy) / cx;
      const band = Math.pow(Math.max(0, 1 - Math.abs(d - 0.8) / 0.1), 1.5);
      const halo = 0.18 * Math.max(0, 1 - Math.abs(d - 0.8) / 0.3);
      return Math.min(1, band + halo);
    }
  }
  return 0;
}

function fxFrames(): Record<FrameName, SpriteFrame> {
  if (FX_FRAMES) return FX_FRAMES;
  const data = new Uint8Array(ATLAS_W * ATLAS_H * 4);
  for (const name of Object.keys(REGIONS) as FrameName[]) {
    const [rx, ry, rw, rh] = REGIONS[name];
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const i = ((ry + y) * ATLAS_W + rx + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = 255;
        data[i + 3] = Math.round(255 * Math.min(1, Math.max(0, alphaOf(name, x + 0.5, y + 0.5, rw, rh))));
      }
    }
  }
  const image = new ImageAsset({ _data: data, _compressed: false, width: ATLAS_W, height: ATLAS_H, format: Texture2D.PixelFormat.RGBA8888 });
  const tex = new Texture2D();
  tex.image = image;
  tex.setFilters(Texture2D.Filter.LINEAR, Texture2D.Filter.LINEAR);
  const frames = {} as Record<FrameName, SpriteFrame>;
  for (const name of Object.keys(REGIONS) as FrameName[]) {
    const [rx, ry, rw, rh] = REGIONS[name];
    const sf = new SpriteFrame();
    sf.reset({ texture: tex, rect: new Rect(rx, ry, rw, rh), originalSize: new Size(rw, rh), offset: new Vec2(0, 0), isRotate: false });
    // 記憶體產生的貼圖不能進動態合圖（DynamicAtlas 只收圖片來源，會報 copyExternalImageToTexture）
    sf.packable = false;
    frames[name] = sf;
  }
  FX_FRAMES = frames;
  return frames;
}

/** 加色混合：rgb × 透明度加到畫面上 */
function fxAddMaterial(): Material | null {
  if (FX_ADD_MATERIAL) return FX_ADD_MATERIAL;
  const base = builtinResMgr.get<Material>("ui-sprite-material");
  if (!base) return null;
  const mat = new Material();
  mat.copy(base, {
    states: {
      blendState: {
        targets: [{
          blend: true,
          blendSrc: gfx.BlendFactor.SRC_ALPHA,
          blendDst: gfx.BlendFactor.ONE,
          blendSrcAlpha: gfx.BlendFactor.ZERO,
          blendDstAlpha: gfx.BlendFactor.ONE,
        }],
      },
    },
  });
  FX_ADD_MATERIAL = mat;
  return mat;
}

// ───────────────────────── 粒子 ─────────────────────────

/** 粒子種類（用一般物件不用 const enum：Cocos 的 babel 編譯對跨檔 const enum 不可靠） */
export const FxKind = {
  /** 依速度拉長的火花線，受重力與阻力 */
  SPARK: 0,
  /** 柔光暈：size → size1 擴張並淡出（fadeIn 時改為漸亮，用在蓄力） */
  GLOW: 1,
  /** 十字星：閃爍、慢轉，用在停留期的亮點 */
  STAR: 2,
  /** 餘燼：小光點往上飄、左右晃、冷卻變暗 */
  MOTE: 3,
  /** 衝擊波環：size → size1 擴張並變淡 */
  RING: 4,
  /** 煙／霧：一般混合，膨脹、變淡（color 層） */
  SMOKE: 5,
  /** 收束線：從起點加速飛向目標（蓄力期，光往中心收） */
  STREAK: 6,
} as const;

export interface FxSpawn {
  size?: number;
  /** 結束尺寸（GLOW／RING／SMOKE） */
  size1?: number;
  delay?: number;
  /** 阻力（每秒）：大＝快噴快停 */
  drag?: number;
  /** 重力（像素／秒²，往下為正；負值往上飄） */
  g?: number;
  /** 色盤（亮→暗） */
  pal?: Color[];
  /** 起始色階（0＝最亮）；生命中會往暗端走 */
  heat?: number;
  /** 透明度倍率 */
  a?: number;
  rot?: number;
  vrot?: number;
  /** SPARK：拉長量（秒，速度 × shutter＝線長） */
  shutter?: number;
  /** STREAK：目標點（本地座標） */
  tx?: number;
  ty?: number;
  /** GLOW：漸亮（蓄力） */
  fadeIn?: boolean;
  /** 強制畫在哪一層 */
  layer?: "color" | "light";
}

export interface Particle {
  kind: number; x: number; y: number; vx: number; vy: number;
  x0: number; y0: number; tx: number; ty: number;
  age: number; delay: number; life: number; drag: number; g: number;
  size: number; size1: number; rot: number; vrot: number; shutter: number;
  pal: Color[]; heat: number; a: number; phase: number; fadeIn: boolean; light: boolean;
}

interface FxEvent { t: number; fn: () => void; }
interface FxStreamState {
  pos: FxPos; last: Vec3; prev: Vec3; rate: number; acc: number; age: number; duration: number;
  power: number | (() => number); emit: (x: number, y: number, dx: number, dy: number, power: number) => void; done: boolean;
}
interface Reaction {
  node: Node; kind: "shake" | "punch"; age: number; dur: number; amp: number;
  ox: number; oy: number; base: Vec3 | null; seed: FxRng;
}

/** 位置：節點（取世界座標）、世界座標，或每幀回傳世界座標的函式（跟著移動的物件走） */
export type FxPos = Node | Readonly<Vec3> | (() => Readonly<Vec3> | null);

export interface FxStream { stop(): void; }

export interface BurstOptions {
  /** 強度：0.4 小、1 標準、1.6 全場最大的一下 */
  power?: number;
  palette?: string | string[];
  seed?: number;
  /** 大小倍率（乘在元件的 scale 上） */
  scale?: number;
  /** 蓄力秒數（光往中心收）；0＝不蓄力直接爆 */
  charge?: number;
  /** 撞的瞬間停格秒數（0.03～0.2，越重越長） */
  freeze?: number;
  /** 被打中的節點：震動＋彈一下 */
  target?: Node | null;
  /** 收尾加煙 */
  smoke?: boolean;
}

// ───────────────────────── 元件 ─────────────────────────

@ccclass("G0000_CodeFx")
export class G0000_CodeFx extends Component {
  // 注意：場景裡存的值會蓋過這裡的預設值；調數值先查場景／prefab 有沒有存。
  @property({ tooltip: "大小倍率（尺寸與速度都乘這個）" })
  scale = 1;

  @property({ tooltip: "光暈強度 0～1：盤面偏亮或怕蓋住數字時調低" })
  glow = 0.85;

  @property({ tooltip: "播放速度（1＝正常；0.25＝慢動作檢查用）" })
  timeScale = 1;

  @property({ tooltip: "粒子上限，超過時不再產生" })
  maxParticles = 700;

  @property({ tooltip: "開場預先建立的 sprite 數（避免演出中第一次用到才建節點）" })
  prewarm = 160;

  @property({ tooltip: "種子：clear() 後重頭用這個種子，同樣的呼叫順序得到同樣畫面" })
  seed = 1;

  private particles: Particle[] = [];
  private pool: Particle[] = [];
  private events: FxEvent[] = [];
  private streams: FxStreamState[] = [];
  private reactions: Reaction[] = [];
  private idleWaiters: (() => void)[] = [];

  private colorLayer: Node | null = null;
  private lightLayer: Node | null = null;
  private colorSprites: Sprite[] = [];
  private lightSprites: Sprite[] = [];
  private colorUsed = 0;
  private lightUsed = 0;

  /** 特效時間（停格時不走） */
  private time = 0;
  private acc = 0;
  private freezeLeft = 0;
  private seedCounter = 0;

  private tmpColor = new Color();
  private tmpVec = new Vec3();

  /** 在 parent 底下取用（沒有就建立）特效圖層，並移到最上面 */
  static ensure(parent: Node | null, name = "G0000_CodeFx"): G0000_CodeFx | null {
    if (!parent || !parent.isValid) return null;
    let node = parent.getChildByName(name);
    if (!node) {
      node = new Node(name);
      node.layer = parent.layer;
      node.addComponent(UITransform);
      parent.addChild(node);
    }
    node.setSiblingIndex(parent.children.length - 1);
    return node.getComponent(G0000_CodeFx) || node.addComponent(G0000_CodeFx);
  }

  onLoad() {
    this.buildLayers();
    for (let i = 0; i < this.prewarm; i++) this.spriteAt(true, i).node.active = false;
    for (let i = 0; i < Math.round(this.prewarm / 4); i++) this.spriteAt(false, i).node.active = false;
  }

  onDisable() { this.clear(); }

  // ───────── 公開：狀態 ─────────

  alive(): boolean {
    return this.particles.length + this.events.length + this.streams.length + this.reactions.length > 0;
  }

  /** 全部演完（畫面清空）時 resolve */
  whenIdle(): Promise<void> {
    if (!this.alive()) return Promise.resolve();
    return new Promise((r) => this.idleWaiters.push(r));
  }

  /** 立刻清空：粒子收回、排程取消、被震動的節點復位 */
  clear() {
    for (const p of this.particles) this.pool.push(p);
    this.particles.length = 0;
    this.events.length = 0;
    this.streams.length = 0;
    for (const r of this.reactions) this.restore(r);
    this.reactions.length = 0;
    this.freezeLeft = 0;
    this.acc = 0;
    this.seedCounter = 0;
    this.hideFrom(this.colorSprites, 0, this.colorUsed);
    this.hideFrom(this.lightSprites, 0, this.lightUsed);
    this.colorUsed = this.lightUsed = 0;
    this.flushIdle();
  }

  /** 下一個自動種子（clear 後從 seed 重頭） */
  autoSeed(): number { return (this.seed * 7919 + ++this.seedCounter * 104729) >>> 0; }

  // ───────── 公開：基本操作 ─────────

  /** t 秒後（特效時間）執行；編排一律用這個，不用 setTimeout／scheduleOnce */
  at(t: number, fn: () => void) {
    const ev = { t: this.time + Math.max(0, t), fn };
    let i = this.events.length;
    while (i > 0 && this.events[i - 1].t > ev.t) i--;
    this.events.splice(i, 0, ev);
  }

  /** 停格：特效時間停 sec 秒（震動照跑）。撞擊 0.03～0.2 秒，越重越長，超過 0.3 秒像卡住 */
  freeze(sec: number) { this.freezeLeft = Math.max(this.freezeLeft, sec); }

  /** 讓節點震動 amp 像素、dur 秒（以位移量疊加，不怕同時有 tween 在動它） */
  shake(node: Node | null, amp = 6, dur = 0.25) {
    if (!node || !node.isValid) return;
    this.reactions.push({ node, kind: "shake", age: 0, dur, amp, ox: 0, oy: 0, base: null, seed: new FxRng(this.autoSeed()) });
  }

  /** 讓節點彈一下（放大 amp 後回彈）：被打到的東西要有反應 */
  punch(node: Node | null, amp = 0.12, dur = 0.22) {
    if (!node || !node.isValid) return;
    this.reactions.push({ node, kind: "punch", age: 0, dur, amp, ox: 0, oy: 0, base: node.scale.clone(), seed: new FxRng(1) });
  }

  /** 產生一顆粒子（本地座標）；回傳 null 表示到上限 */
  spawn(kind: number, x: number, y: number, vx: number, vy: number, life: number, o: FxSpawn = {}): Particle | null {
    if (this.particles.length >= this.maxParticles) return null;
    const p = this.pool.pop() ?? ({} as Particle);
    p.kind = kind; p.x = p.x0 = x; p.y = p.y0 = y; p.vx = vx; p.vy = vy;
    p.tx = o.tx ?? x; p.ty = o.ty ?? y;
    p.age = 0; p.delay = o.delay ?? 0; p.life = Math.max(0.016, life);
    p.drag = o.drag ?? 0; p.g = o.g ?? 0;
    p.size = o.size ?? 8; p.size1 = o.size1 ?? p.size;
    p.rot = o.rot ?? 0; p.vrot = o.vrot ?? 0; p.shutter = o.shutter ?? 0.03;
    p.pal = o.pal ?? fitPalette("gold"); p.heat = o.heat ?? 0; p.a = o.a ?? 1;
    p.phase = (x * 12.9898 + y * 78.233) % TAU; p.fadeIn = !!o.fadeIn;
    p.light = o.layer ? o.layer === "light" : kind !== FxKind.SMOKE;
    this.particles.push(p);
    return p;
  }

  /** 連續發射（跟著移動的物件）：emit 每顆被呼叫一次，給本地座標與移動方向 */
  stream(pos: FxPos, rate: number, emit: FxStreamState["emit"], o: { duration?: number; power?: number | (() => number) } = {}): FxStream {
    const p = this.toLocal(pos);
    const st: FxStreamState = {
      pos, last: p ? p.clone() : new Vec3(), prev: p ? p.clone() : new Vec3(), rate, acc: 0, age: 0,
      duration: o.duration ?? Infinity, power: o.power ?? 1, emit, done: false,
    };
    this.streams.push(st);
    return { stop: () => { st.done = true; } };
  }

  // ───────── 公開：現成演出（示範五段式編排，照需求改或新增） ─────────

  /**
   * 爆發（五段式）：蓄力（光往中心收）→ 釋放（1～2 幀全白＋停格＋衝擊波）→ 擴散（火花快噴慢停）
   * → 停留（星光閃）→ 消散（餘燼上飄、煙散）。
   */
  burst(pos: FxPos, o: BurstOptions = {}) {
    const c = this.toLocal(pos);
    if (!c) return;
    const x = c.x, y = c.y;
    const R = new FxRng(o.seed ?? this.autoSeed());
    const P = o.power ?? 1, s = this.scale * (o.scale ?? 1);
    const pal = fitPalette(o.palette, 6);
    const charge = o.charge ?? 0.25;

    // 1. 蓄力：線往中心加速收束＋中心漸亮
    if (charge > 0) {
      // 蓄力要「讀得到」：線夠粗、夠多，第 1 輪實測 1.5～3 像素在 720 寬盤面上幾乎看不到
      const n = Math.round(20 * P);
      for (let i = 0; i < n; i++) {
        const a = R.angle(), r = R.range(100, 190) * s, life = charge * R.range(0.65, 1);
        this.spawn(FxKind.STREAK, x + Math.cos(a) * r, y + Math.sin(a) * r, 0, 0, life, {
          tx: x, ty: y, size: R.range(3, 5) * s, pal, heat: R.range(0.3, 1.5), delay: charge - life,
        });
      }
      this.spawn(FxKind.GLOW, x, y, 0, 0, charge, { size: 10 * s, size1: 70 * s * P, pal, heat: 1, a: 0.7, fadeIn: true });
    }

    // 2～5. 釋放之後
    this.at(charge, () => {
      // 釋放：英雄幀（極短全白大光）＋大片柔光＋衝擊波
      this.spawn(FxKind.GLOW, x, y, 0, 0, 0.09, { size: 80 * s, size1: 300 * s * P, pal, heat: 0, a: 1 });
      this.spawn(FxKind.GLOW, x, y, 0, 0, 0.7, { size: 140 * s, size1: 280 * s * P, pal, heat: 2, a: 0.4 });
      this.spawn(FxKind.RING, x, y, 0, 0, 0.45, { size: 30 * s, size1: 300 * s * P, pal, heat: 1, a: 0.9 });
      // 停留期的光池：特效還在時，周圍要一直有一點光（光要無所不在）
      this.spawn(FxKind.GLOW, x, y, 0, 0, 1.3, { size: 180 * s * P, size1: 220 * s * P, pal, heat: 2.5, a: 0.22 });
      // 擴散：多數慢、少數非常快（最快的拖最長的線），四分之一稍晚一點出來＝持續噴濺感
      const n = Math.round(64 * P);
      for (let i = 0; i < n; i++) {
        const a = R.angle(), k = Math.pow(R.next(), 1.8), sp = (240 + 1500 * k) * s;
        this.spawn(FxKind.SPARK, x, y, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.35, 0.85), {
          size: R.range(3, 6) * s, drag: R.range(2.5, 4), g: 520 * s, pal, heat: R.range(0, 1.5),
          delay: R.next() < 0.25 ? R.range(0, 0.1) : 0, shutter: 0.04,
        });
      }
      this.freeze(o.freeze ?? Math.min(0.2, 0.05 + 0.05 * P));
      this.shake(o.target ?? null, 6 * P * s, 0.28);
      this.punch(o.target ?? null, 0.1 * P, 0.24);
      // 停留：星光在 0.05～0.6 秒間陸續閃
      const stars = Math.round(13 * P);
      for (let i = 0; i < stars; i++) {
        const a = R.angle(), r = R.range(20, 130) * s * P;
        this.spawn(FxKind.STAR, x + Math.cos(a) * r, y + Math.sin(a) * r, 0, 0, R.range(0.35, 0.7), {
          size: R.range(18, 38) * s, pal, heat: R.range(0, 1), delay: R.range(0.05, 0.7), vrot: R.range(-2, 2),
        });
      }
      // 消散：餘燼上飄、冷卻
      const motes = Math.round(16 * P);
      for (let i = 0; i < motes; i++) {
        const a = R.angle(), r = R.range(15, 110) * s * P; // 分散開，擠成一團會像雜點
        this.spawn(FxKind.MOTE, x + Math.cos(a) * r, y + Math.sin(a) * r, R.range(-30, 30) * s, R.range(40, 130) * s, R.range(0.9, 1.8), {
          size: R.range(4, 8) * s, g: -25 * s, drag: 0.8, pal, heat: R.range(0.6, 1.8), delay: R.range(0.05, 0.4),
        });
      }
      if (o.smoke) {
        // 暖色淡煙、透明度低：灰煙蓋在數字上會髒（第 1 輪實測）
        const smoke = fitPalette(["#f0e0c8", "#c8b090", "#987c60", "#685040", "#3c2c20", "#1c140c"], 6);
        for (let i = 0; i < 6; i++) {
          const a = R.angle(), r = R.range(5, 40) * s;
          this.spawn(FxKind.SMOKE, x + Math.cos(a) * r, y + Math.sin(a) * r, R.range(-20, 20) * s, R.range(20, 55) * s, R.range(1.2, 1.9), {
            size: R.range(30, 50) * s, size1: R.range(90, 140) * s, pal: smoke, heat: R.range(0.5, 1.5), a: 0.22, drag: 1.2, delay: R.range(0.05, 0.2),
          });
        }
      }
    });
  }

  /** 小閃光（符號亮起、得分點、按鈕回饋） */
  twinkle(pos: FxPos, o: { power?: number; palette?: string | string[]; seed?: number; scale?: number } = {}) {
    const c = this.toLocal(pos);
    if (!c) return;
    const R = new FxRng(o.seed ?? this.autoSeed());
    const P = o.power ?? 1, s = this.scale * (o.scale ?? 1), pal = fitPalette(o.palette, 6);
    // 星芒 30 像素在 720 寬盤面上幾乎看不到（實測），小閃光也要有 60 像素以上的存在感
    this.spawn(FxKind.STAR, c.x, c.y, 0, 0, 0.55, { size: 64 * s * P, pal, heat: 0, vrot: R.range(-3, 3) });
    this.spawn(FxKind.GLOW, c.x, c.y, 0, 0, 0.4, { size: 20 * s, size1: 90 * s * P, pal, heat: 1, a: 0.7 });
    for (let i = 0; i < Math.round(7 * P); i++) {
      const a = R.angle(), sp = R.range(120, 360) * s;
      this.spawn(FxKind.SPARK, c.x, c.y, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.2, 0.4), {
        size: R.range(2.5, 4) * s, drag: 4, pal, heat: R.range(0, 1),
      });
    }
  }

  /** 拖尾（飛行物、移動中的球）：沿路掉餘燼與往後噴的小火花；回傳 stop() */
  trail(pos: FxPos, o: { rate?: number; power?: number | (() => number); palette?: string | string[]; seed?: number; scale?: number; duration?: number } = {}): FxStream {
    const R = new FxRng(o.seed ?? this.autoSeed());
    const s = this.scale * (o.scale ?? 1), pal = fitPalette(o.palette, 6);
    let n = 0;
    return this.stream(pos, o.rate ?? 50, (x, y, dx, dy, pw) => {
      const back = Math.atan2(-dy, -dx);
      this.spawn(FxKind.MOTE, x + R.range(-3, 3) * s, y + R.range(-3, 3) * s, R.range(-20, 20) * s, R.range(-10, 30) * s, R.range(0.3, 0.6), {
        size: R.range(3, 6) * s * pw, drag: 2, pal, heat: R.range(0.3, 1.5),
      });
      if (++n % 3 === 0) {
        const a = back + R.range(-0.5, 0.5), sp = R.range(150, 420) * s * pw;
        this.spawn(FxKind.SPARK, x, y, Math.cos(a) * sp, Math.sin(a) * sp, R.range(0.2, 0.4), {
          size: R.range(1.5, 3) * s, drag: 3, g: 300 * s, pal, heat: R.range(0, 1),
        });
      }
    }, { duration: o.duration, power: o.power });
  }

  // ───────── 推進 ─────────

  update(dtIn: number) {
    if (!this.alive()) {
      if (this.colorUsed + this.lightUsed > 0) this.draw();
      return;
    }
    const real = Math.min(dtIn, 0.1) * this.timeScale;
    this.updateReactions(real);
    let dt = real;
    if (this.freezeLeft > 0) {
      const f = Math.min(dt, this.freezeLeft);
      this.freezeLeft -= f;
      dt -= f;
    }
    this.acc += dt;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      this.step(STEP);
    }
    this.draw();
    if (!this.alive()) this.flushIdle();
  }

  private step(dt: number) {
    this.time += dt;
    while (this.events.length && this.events[0].t <= this.time) this.events.shift()!.fn();

    for (let i = this.streams.length - 1; i >= 0; i--) {
      const st = this.streams[i];
      st.age += dt;
      if (st.done || st.age >= st.duration) { this.streams.splice(i, 1); continue; }
      const p = this.toLocal(st.pos);
      st.prev.set(st.last);
      if (p) st.last.set(p);
      const pw = Math.max(0, typeof st.power === "function" ? st.power() : st.power);
      st.acc += st.rate * pw * dt;
      while (st.acc >= 1) {
        st.acc -= 1;
        st.emit(st.last.x, st.last.y, st.last.x - st.prev.x, st.last.y - st.prev.y, pw);
      }
    }

    const ps = this.particles;
    for (let i = ps.length - 1; i >= 0; i--) {
      const p = ps[i];
      if (p.delay > 0) { p.delay -= dt; continue; }
      p.age += dt;
      if (p.age >= p.life) {
        ps[i] = ps[ps.length - 1];
        ps.pop();
        this.pool.push(p);
        continue;
      }
      if (p.kind === FxKind.STREAK) continue; // 位置由生命進度決定
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy = p.vy * k - p.g * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
      if (p.kind === FxKind.MOTE) p.x += Math.sin(p.age * 5 + p.phase) * 14 * dt;
    }
  }

  private updateReactions(dt: number) {
    for (let i = this.reactions.length - 1; i >= 0; i--) {
      const r = this.reactions[i];
      if (!r.node.isValid) { this.reactions.splice(i, 1); continue; }
      r.age += dt;
      const u = Math.min(1, r.age / r.dur);
      if (r.kind === "shake") {
        const amp = r.amp * (1 - u) * (1 - u);
        const nx = u >= 1 ? 0 : r.seed.range(-1, 1) * amp, ny = u >= 1 ? 0 : r.seed.range(-1, 1) * amp;
        const pos = r.node.position;
        r.node.setPosition(pos.x - r.ox + nx, pos.y - r.oy + ny, pos.z);
        r.ox = nx; r.oy = ny;
      } else if (r.base) {
        const k = 1 + r.amp * Math.sin(u * Math.PI) * (1 - 0.5 * u);
        r.node.setScale(r.base.x * k, r.base.y * k, r.base.z);
      }
      if (u >= 1) { this.restore(r); this.reactions.splice(i, 1); }
    }
  }

  private restore(r: Reaction) {
    if (!r.node.isValid) return;
    if (r.kind === "shake") {
      const pos = r.node.position;
      r.node.setPosition(pos.x - r.ox, pos.y - r.oy, pos.z);
      r.ox = r.oy = 0;
    } else if (r.base) r.node.setScale(r.base);
  }

  // ───────── 繪製 ─────────

  private draw() {
    const frames = fxFrames();
    let ci = 0, li = 0;
    const n = 6;
    for (const p of this.particles) {
      if (p.delay > 0) continue;
      const u = Math.min(1, p.age / p.life);
      let frame: SpriteFrame, x = p.x, y = p.y, sx = 1, sy = 1, ang = 0, alpha = p.a, heat = p.heat + u * (n - 1 - p.heat);
      switch (p.kind) {
        case FxKind.SPARK: {
          const sp = Math.hypot(p.vx, p.vy), len = Math.max(p.size * 1.2, sp * p.shutter);
          frame = frames.line; sx = len / 32; sy = p.size / 8; ang = Math.atan2(p.vy, p.vx);
          alpha *= u < 0.7 ? 1 : (1 - u) / 0.3;
          break;
        }
        case FxKind.GLOW: {
          const d = p.size + (p.size1 - p.size) * (p.fadeIn ? ease.inQuad(u) : ease.outExpo(u));
          frame = frames.dot; sx = sy = d / 32;
          alpha *= (p.fadeIn ? u : (1 - u) * (1 - u)) * this.glow;
          if (p.fadeIn) heat = p.heat;
          break;
        }
        case FxKind.STAR: {
          const d = p.size * (0.6 + 0.4 * Math.sin(Math.PI * u));
          frame = frames.star; sx = sy = d / 32; ang = p.rot;
          alpha *= Math.sin(Math.PI * u) * (0.65 + 0.35 * Math.sin(p.age * 18 + p.phase));
          break;
        }
        case FxKind.MOTE: {
          frame = frames.dot; sx = sy = (p.size * (1 - 0.5 * u)) / 32 * 2;
          alpha *= Math.min(1, (1 - u) / 0.4);
          break;
        }
        case FxKind.RING: {
          const d = p.size + (p.size1 - p.size) * ease.outExpo(u);
          frame = frames.ring; sx = sy = d / 64;
          alpha *= Math.pow(1 - u, 1.5) * this.glow;
          break;
        }
        case FxKind.SMOKE: {
          const d = p.size + (p.size1 - p.size) * ease.outQuad(u);
          frame = frames.dot; sx = sy = d / 32;
          alpha *= Math.min(1, u / 0.15) * Math.pow(1 - u, 1.2);
          heat = p.heat;
          break;
        }
        case FxKind.STREAK: {
          const e = ease.inQuad(u), e0 = ease.inQuad(Math.max(0, u - 0.12));
          const ax = p.x0 + (p.tx - p.x0) * e0, ay = p.y0 + (p.ty - p.y0) * e0;
          x = p.x0 + (p.tx - p.x0) * e; y = p.y0 + (p.ty - p.y0) * e;
          const len = Math.max(p.size * 1.2, Math.hypot(x - ax, y - ay));
          frame = frames.line; sx = len / 32; sy = p.size / 8; ang = Math.atan2(y - ay, x - ax);
          x = (x + ax) / 2; y = (y + ay) / 2;
          alpha *= Math.min(1, u / 0.2);
          heat = p.heat * (1 - u);
          break;
        }
        default:
          continue;
      }
      if (alpha <= 0.004) continue;
      const sprite = p.light ? this.spriteAt(true, li++) : this.spriteAt(false, ci++);
      if (sprite.spriteFrame !== frame) sprite.spriteFrame = frame;
      const node = sprite.node;
      if (!node.active) node.active = true;
      node.setPosition(x, y, 0);
      node.setScale(sx, sy, 1);
      node.angle = (ang * 180) / Math.PI;
      this.rampColor(p.pal, heat, Math.min(1, alpha));
      sprite.color = this.tmpColor;
    }
    this.hideFrom(this.lightSprites, li, this.lightUsed);
    this.hideFrom(this.colorSprites, ci, this.colorUsed);
    this.lightUsed = li;
    this.colorUsed = ci;
  }

  private rampColor(pal: Color[], h: number, alpha: number) {
    const f = Math.min(pal.length - 1, Math.max(0, h));
    const i = Math.floor(f), k = f - i;
    const a = pal[i], b = pal[Math.min(pal.length - 1, i + 1)];
    this.tmpColor.set(a.r + (b.r - a.r) * k, a.g + (b.g - a.g) * k, a.b + (b.b - a.b) * k, Math.round(255 * alpha));
  }

  private buildLayers() {
    const make = (name: string) => {
      let n = this.node.getChildByName(name);
      if (!n) {
        n = new Node(name);
        n.layer = this.node.layer;
        n.addComponent(UITransform);
        this.node.addChild(n);
      }
      return n;
    };
    this.colorLayer = make("FxColor"); // 先畫：煙、實體
    this.lightLayer = make("FxLight"); // 後畫：光（加色）
  }

  private spriteAt(light: boolean, i: number): Sprite {
    if (!this.lightLayer) this.buildLayers();
    const list = light ? this.lightSprites : this.colorSprites;
    while (list.length <= i) {
      const n = new Node(light ? "L" : "C");
      n.layer = this.node.layer;
      n.addComponent(UITransform);
      const sp = n.addComponent(Sprite);
      sp.sizeMode = Sprite.SizeMode.RAW;
      sp.trim = false;
      if (light) {
        const m = fxAddMaterial();
        if (m) sp.customMaterial = m;
      }
      sp.spriteFrame = fxFrames().dot;
      n.active = false;
      (light ? this.lightLayer! : this.colorLayer!).addChild(n);
      list.push(sp);
    }
    return list[i];
  }

  private hideFrom(list: Sprite[], from: number, to: number) {
    for (let i = from; i < to && i < list.length; i++) list[i].node.active = false;
  }

  private flushIdle() {
    if (!this.idleWaiters.length) return;
    const w = this.idleWaiters;
    this.idleWaiters = [];
    for (const r of w) r();
  }

  /** 世界座標 → 本元件節點的本地座標（共用暫存向量，呼叫端要馬上取值） */
  private toLocal(pos: FxPos): Vec3 | null {
    let world: Readonly<Vec3> | null;
    if (pos instanceof Node) world = pos.isValid ? pos.worldPosition : null;
    else if (typeof pos === "function") world = pos();
    else world = pos;
    if (!world) return null;
    const ut = this.node.getComponent(UITransform);
    if (!ut) return null;
    return ut.convertToNodeSpaceAR(world as Vec3, this.tmpVec);
  }
}
