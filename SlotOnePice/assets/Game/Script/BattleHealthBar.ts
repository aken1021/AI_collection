import { _decorator, CCInteger, Color, Component, Graphics, UITransform } from 'cc';

const { ccclass, executeInEditMode, property, requireComponent } = _decorator;

/** Three health cells drawn in both the scene editor and the running game. */
@ccclass('BattleHealthBar')
@executeInEditMode
@requireComponent(Graphics)
export class BattleHealthBar extends Component {
    @property(Color)
    public fillColor = new Color(237, 51, 75, 255);

    @property({ type: CCInteger, min: 0, max: 3, step: 1 })
    public filledSegments = 3;

    onEnable(): void {
        this.refresh();
    }

    onValidate(): void {
        this.refresh();
    }

    public refresh(): void {
        const graphics = this.getComponent(Graphics);
        if (!graphics) return;
        this.getComponent(UITransform)?.setContentSize(214, 30);
        graphics.clear();
        graphics.fillColor = new Color(9, 25, 43, 245);
        graphics.roundRect(-107, -15, 214, 30, 7);
        graphics.fill();
        graphics.lineWidth = 2;
        graphics.strokeColor = new Color(241, 193, 82, 255);
        graphics.stroke();

        const count = Math.max(0, Math.min(3, Math.round(this.filledSegments)));
        for (let index = 0; index < 3; index++) {
            const x = -102 + index * 70;
            const filled = index < count;
            graphics.fillColor = filled ? this.fillColor : new Color(24, 45, 65, 255);
            graphics.roundRect(x, -9, 64, 18, 3);
            graphics.fill();
            if (filled) {
                graphics.fillColor = new Color(
                    Math.min(255, this.fillColor.r + 65),
                    Math.min(255, this.fillColor.g + 65),
                    Math.min(255, this.fillColor.b + 65),
                    230,
                );
                graphics.roundRect(x + 2, 4, 60, 3, 1.5);
                graphics.fill();
                graphics.fillColor = new Color(0, 0, 0, 45);
                graphics.roundRect(x + 2, -8, 60, 3, 1.5);
                graphics.fill();
            }
        }
    }
}
