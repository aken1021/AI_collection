import { _decorator, Component, EventTouch, Node, sp } from 'cc';

const { ccclass } = _decorator;

/** Start the duel idle after both Spine components finish loading their data. */
@ccclass('BattleIdleController')
export class BattleIdleController extends Component {
    public gameplayManaged = false;
    private started = false;
    private lastTapName = '';
    private lastTapTime = 0;

    start(): void {
        this.started = true;
        this.bindTouches();
        this.playIdle();
    }

    onEnable(): void {
        if (this.started) {
            this.bindTouches();
            this.playIdle();
        }
    }

    onDisable(): void {
        this.lastTapName = '';
        for (const skeleton of this.node.getComponentsInChildren(sp.Skeleton)) {
            skeleton.node.off(Node.EventType.TOUCH_END, this.onFighterTouch, this);
        }
    }

    /** Play a 3s defense on one fighter (node name), or on both when omitted. */
    public playDefend(fighterName = ''): void {
        this.playOneShot('defend_hit', fighterName);
    }

    /** Use the fighter's authored attack, then return to breathing. */
    public playAttack(fighterName = ''): void {
        this.playOneShot('attack_punch', fighterName);
    }

    /** Taking damage is separate from successfully guarding an attack. */
    public playHit(fighterName = ''): void {
        this.playOneShot('hit_react', fighterName);
    }

    public playReceiveAttack(fighterName: string, hit: boolean): void {
        if (hit) this.playHit(fighterName);
        else this.playDefend(fighterName);
    }

    private playOneShot(animationName: string, fighterName: string): void {
        for (const skeleton of this.node.getComponentsInChildren(sp.Skeleton)) {
            if (fighterName && skeleton.node.name !== fighterName) continue;
            const clip = animationName === 'attack_punch'
                ? ['attack_kick', 'attack_slash', 'attack_punch'].find(name => skeleton.findAnimation(name))!
                : animationName;
            if (!skeleton.findAnimation(clip)) continue;
            skeleton.paused = false;
            skeleton.timeScale = 1;
            skeleton.setAnimation(0, clip, false);
            // Switch at the authored endpoint, without a separate timer.
            skeleton.addAnimation(0, 'battle_idle', true, 0);
        }
    }

    private bindTouches(): void {
        for (const skeleton of this.node.getComponentsInChildren(sp.Skeleton)) {
            skeleton.node.off(Node.EventType.TOUCH_END, this.onFighterTouch, this);
            skeleton.node.on(Node.EventType.TOUCH_END, this.onFighterTouch, this);
        }
    }

    private onFighterTouch(event: EventTouch): void {
        if (this.gameplayManaged) return;
        const name = (event.currentTarget as Node).name;
        const now = Date.now();
        if (name === this.lastTapName && now - this.lastTapTime <= 350) {
            this.lastTapName = '';
            this.playAttack(name);
        } else {
            this.lastTapName = name;
            this.lastTapTime = now;
            this.playDefend(name);
        }
    }

    public playIdle(): void {
        for (const skeleton of this.node.getComponentsInChildren(sp.Skeleton)) {
            if (!skeleton.skeletonData || !skeleton.findAnimation('battle_idle')) continue;
            skeleton.loop = true;
            skeleton.paused = false;
            skeleton.timeScale = 1;
            skeleton.setAnimation(0, 'battle_idle', true);
        }
    }
}
