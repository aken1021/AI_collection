/**
 * 下 bar WIN 欄（GameWinCtrl）的遊戲層控制入口（slot-downbar-win-balance skill 範本；把 G____ 換成遊戲前綴）。
 *
 * 不送 rollGameWin / eventShowWinAnimCount 事件，直接呼叫 GameWinCtrl 自己的處理函式
 * （rollGameWin / onSpin），closeWinTxtWithZero、useCert 等規則照舊；共用模組一行都不改。
 *
 * 為什麼會「一直跑分、跑不完」：
 * GameWinCtrl.onSpin 只做 NumberAnimation.setCurrentNumber(0)，沒有清掉上一手的目標分數與步幅。
 * 上一手的跑分還沒跑完（例如跑分要等前段演出才開始、大獎跑分秒數又長）
 * 就開下一手時，WIN 欄會從 0 繼續往上一手的分數跑；連續 spin（自動轉）時看起來永遠在跑。
 * 所以開轉歸零時另外用 setNumberToStop(0) 把目標一起歸零。
 *
 * ⚠️ GameWinCtrl 在 SlotDownBar bundle，Game bundle 不能靜態 import 它（打包後 Game bundle 會載入失敗），
 * 只用 `import type`，元件用 @ccclass 名稱字串 'GameWinCtrl' 取。
 */
import { director, Node } from "cc";
import { SlotGDK } from "db://assets/SlotModule/Define/SlotGDK";
import { NumberAnimation } from "db://assets/CommonModule/Script/UIComponent/NumberAnimation";
import type { GameWinCtrl } from "db://assets/SlotCommon/Components/SlotDownBar/Scripts/Controllers/GameWinCtrl";

/** GameWinCtrl 的 @ccclass 名稱（跨 bundle，不能用類別參照） */
const GAME_WIN_CTRL_CLASS = "GameWinCtrl";

/** GameWinCtrl 的 private 處理函式（TS 層看不到，執行期存在） */
interface GameWinCtrlInternals {
  rollGameWin?: (winNumber: number, duration?: number, showStopAnim?: boolean) => void;
  onSpin?: () => void;
}

export class G____DownBarWin {
  private static _ctrl: GameWinCtrl | null = null;
  private static _warned = false;

  /** WIN 欄滾到 winNumber（duration 秒；0 = 直接定值，NumberAnimation 會夾成最低 0.1 秒） */
  public static roll(winNumber: number, duration: number): void {
    const ctrl = this.getCtrl() as unknown as GameWinCtrlInternals;
    if (typeof ctrl?.rollGameWin === "function") {
      ctrl.rollGameWin(winNumber, duration);
      return;
    }
    const label = this.getLabel();
    if (label) {
      this.warnOnce("找不到 GameWinCtrl.rollGameWin，改直接操作 WIN 欄 NumberAnimation");
      label.setTargetNumberAnimationEx(winNumber, duration);
      return;
    }
    this.warnOnce("找不到下 bar WIN 欄（SlotGDK.bottomBarGameWinLabelNode 為空），WIN 欄不會更新");
  }

  /** 新的一手 spin：WIN 欄歸零，並清掉上一手還沒跑完的目標分數 */
  public static resetForSpin(): void {
    const ctrl = this.getCtrl() as unknown as GameWinCtrlInternals;
    if (typeof ctrl?.onSpin === "function") ctrl.onSpin();
    this.getLabel()?.setNumberToStop(0);
  }

  private static getLabel(): NumberAnimation | null {
    const node = SlotGDK.instance.bottomBarGameWinLabelNode;
    return node?.isValid ? node.getComponent(NumberAnimation) : null;
  }

  private static getCtrl(): GameWinCtrl | null {
    if (this._ctrl?.isValid) return this._ctrl;
    this._ctrl = null;
    // WIN 欄 label 節點往上找（GameWinCtrl 掛在 label 的祖先上）
    let node: Node | null = SlotGDK.instance.bottomBarGameWinLabelNode;
    while (node?.isValid && !this._ctrl) {
      this._ctrl = node.getComponent(GAME_WIN_CTRL_CLASS) as GameWinCtrl;
      node = node.parent;
    }
    // 保險：label 節點還沒存進來（下 bar 尚未 init）時從場景找
    if (!this._ctrl) {
      this._ctrl =
        (director.getScene()?.getComponentInChildren(GAME_WIN_CTRL_CLASS) as GameWinCtrl) ?? null;
    }
    return this._ctrl;
  }

  private static warnOnce(msg: string): void {
    if (this._warned) return;
    this._warned = true;
    console.error(`[G____DownBarWin] ${msg}`);
  }
}
