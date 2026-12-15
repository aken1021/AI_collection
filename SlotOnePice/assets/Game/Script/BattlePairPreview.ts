import { _decorator, Button, Color, Component, Graphics, Label, Node, sp, UITransform } from 'cc';
import { BattleIdleController } from './BattleIdleController';

const { ccclass, property } = _decorator;
type PoseMode = 'idle' | 'defense' | 'attack' | 'hit';

/** Independent art preview; the playable slot scene keeps its existing pair. */
@ccclass('BattlePairPreview')
export class BattlePairPreview extends Component {
    @property(Node) battleRoot: Node = null!;
    @property(Node) controlsRoot: Node = null!;

    private battle!: BattleIdleController;
    private mode: PoseMode = 'idle';
    private frozen = false;
    private freezeLabel!: Label;
    private caption!: Label;

    start(): void {
        this.battle = this.battleRoot.getComponent(BattleIdleController)!;
        this.battle.gameplayManaged = true;
        const fighters = this.battleRoot.getComponentsInChildren(sp.Skeleton);
        const kicking = fighters.some(skeleton => !!skeleton.findAnimation('attack_kick'));
        this.text('PairTitle', this.node, fighters.map(skeleton => skeleton.node.name.replace('_BattleSpine', '')).join('  VS  '), 680, 42, 0, 600, 28);
        const buttons: [string, () => void][] = [
            ['戰鬥呼吸', () => this.show('idle')],
            ['防禦 3 秒', () => this.show('defense')],
            [kicking ? '踢擊／出拳' : '揮刀／出拳', () => this.show('attack')],
            ['被擊中', () => this.show('hit')],
            ['定格：關', () => { this.frozen = !this.frozen; this.show(this.mode); }],
        ];
        buttons.forEach(([title, action], index) => {
            const node = this.makeNode('PreviewAction' + index, this.controlsRoot, 126, 58, (index - 2) * 136, 15);
            const graphics = node.addComponent(Graphics);
            graphics.fillColor = new Color(10, 30, 50, 245);
            graphics.strokeColor = new Color(241, 193, 82);
            graphics.lineWidth = 2;
            graphics.roundRect(-63, -29, 126, 58, 9);
            graphics.fill(); graphics.stroke();
            const label = this.text('Caption', node, title, 120, 52, 0, 0, 19);
            if (index === 4) this.freezeLabel = label;
            node.addComponent(Button);
            node.on(Button.EventType.CLICK, action, this);
        });
        this.caption = this.text('PreviewHint', this.controlsRoot, '', 700, 28, 0, -40, 18);
        // All child Spine components have completed initialization on this tick.
        this.scheduleOnce(() => { this.verifyPlayback(); this.show('idle'); }, 0);
    }

    public show(mode: PoseMode): void {
        this.mode = mode;
        this.battle.playIdle();
        if (mode === 'defense') this.battle.playDefend();
        if (mode === 'attack') this.battle.playAttack();
        if (mode === 'hit') this.battle.playHit();
        if (this.frozen) {
            const time = { idle: .6, defense: .2, attack: .45, hit: .18 }[mode];
            for (const skeleton of this.battleRoot.getComponentsInChildren(sp.Skeleton)) {
                skeleton.updateAnimation(time);
                skeleton.paused = true;
            }
        }
        this.freezeLabel.string = this.frozen ? '定格：開' : '定格：關';
        this.caption.string = this.frozen ? '定格檢視｜可切換動作檢查備戰、防守與攻擊姿勢'
            : '動作結束回到呼吸｜開啟定格可檢查姿勢';
    }

    private verifyPlayback(): void {
        const report = [];
        for (const skeleton of this.battleRoot.getComponentsInChildren(sp.Skeleton)) {
            const attack = ['attack_kick', 'attack_slash', 'attack_punch'].find(clip => skeleton.findAnimation(clip))!;
            const rows = [];
            for (const [clip, time] of [['battle_idle', .6], ['defend_hit', .2], [attack, .45], ['hit_react', .18]] as [string, number][]) {
                const animation = skeleton.findAnimation(clip);
                if (!animation) throw new Error(skeleton.node.name + ' is missing ' + clip);
                skeleton.paused = false;
                skeleton.timeScale = 1;
                skeleton.setAnimation(0, clip, clip === 'battle_idle');
                if (clip !== 'battle_idle') skeleton.addAnimation(0, 'battle_idle', true, 0);
                skeleton.updateAnimation(time);
                const sword = skeleton.findBone('sword');
                const row = {clip, duration:animation.duration,
                    body:skeleton.findSlot('fighter')?.getAttachment()?.name,
                    weapon:skeleton.findSlot('katana')?.getAttachment()?.name,
                    weaponScale:sword ? [sword.scaleX, sword.scaleY] : undefined,
                    flameMotion:undefined as number | undefined,
                    returned:clip === 'battle_idle'};
                let sampledTime = time;
                const flames = [0, 1, 2].map(index => skeleton.findBone('flame_' + index)).filter(Boolean);
                if (flames.length) {
                    const before = flames.map(bone => [bone.x, bone.y]);
                    skeleton.updateAnimation(.06);
                    sampledTime += .06;
                    row.flameMotion = Math.max(...flames.map((bone, index) =>
                        Math.hypot(bone.x - before[index][0], bone.y - before[index][1])));
                    if (flames.length !== 3 || row.flameMotion < .1) {
                        throw new Error(clip + ' must keep the foot flames burning');
                    }
                }
                if (clip !== 'battle_idle') {
                    skeleton.updateAnimation(animation.duration - sampledTime + .1);
                    skeleton.updateAnimation(.02);
                    row.returned = skeleton.getCurrent(0)?.animation?.name === 'battle_idle';
                    if (!row.returned) throw new Error(clip + ' did not return to battle_idle');
                }
                if (sword && (row.weapon !== 'katana' || sword.scaleX !== 1 || sword.scaleY !== 1)) {
                    throw new Error('The shared katana must stay rigid and keep its orientation');
                }
                rows.push(row);
            }
            report.push({fighter:skeleton.node.name, rows});
        }
        console.info('[BattlePairPreview]', JSON.stringify(report));
    }

    private makeNode(name: string, parent: Node, width: number, height: number, x: number, y: number): Node {
        const node = new Node(name);
        node.layer = parent.layer;
        parent.addChild(node);
        node.setPosition(x, y);
        node.addComponent(UITransform).setContentSize(width, height);
        return node;
    }

    private text(name: string, parent: Node, value: string, width: number, height: number,
                 x: number, y: number, fontSize: number): Label {
        const label = this.makeNode(name, parent, width, height, x, y).addComponent(Label);
        label.string = value;
        label.fontSize = fontSize;
        label.lineHeight = fontSize + 5;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = Label.Overflow.SHRINK;
        label.color = new Color(255, 222, 135);
        return label;
    }
}
