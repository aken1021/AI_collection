/**
 * <G####>_AwardController 要加的片段（slot-downbar-win-balance skill 範本）。
 * 不是完整檔案：把需要的 import、欄位、方法併進專案既有的 <G####>_AwardController。
 * G____ 換成遊戲前綴。
 */
import { _decorator } from "cc";
import { AwardController, State } from "db://assets/SlotModule/Award/AwardController";
import { GamePlayMode, WinType } from "db://assets/SlotModule/Define/SlotGameData";
import { SlotGDK } from "db://assets/SlotModule/Define/SlotGDK";
import { SlotGameMediator } from "db://assets/SlotModule/Define/SlotGameMediator";
import { DebugLogSetting } from "db://assets/SlotModule/Define/DebugLogSetting";
import { PlatformGDK } from "db://assets/CommonModule/Script/Platform/PlatformGDK";
import Functions from "db://assets/CommonModule/Script/Utility/Functions";
import { G____DownBarWin } from "./G____DownBarWin";

const { ccclass } = _decorator;

@ccclass("G____AwardController")
export class G____AwardController extends AwardController {
  /**
   * 跑分前要等的前段演出（沒有就保持 null）。
   * 例：Mayari 在 showWinEffect 裡設成「WinBoard → 中 JP 表演」的 Promise，下 bar 跑分跟 BigWin 一起開始。
   */
  private _beforeWinRoll: Promise<void> | null = null;

  /** 每手 spin 累加；延後的跑分用它判斷是否已過期（已開下一手就不送） */
  private _spinSeq = 0;

  protected start(): void {
    // 若專案已有 start()，把這行併進去（記得保留原本的 super／其他訂閱）
    SlotGDK.instance.eventSpin.insert(this.onSpinForDownBarWin, this);
  }

  protected onDestroy(): void {
    SlotGDK.instance.eventSpin.remove(this.onSpinForDownBarWin, this);
    super.onDestroy();
  }

  /** 開轉：WIN 欄歸零，並清掉上一手沒跑完的目標分數（否則會從 0 繼續跑向上一手的分數） */
  private onSpinForDownBarWin(): void {
    this._spinSeq++;
    G____DownBarWin.resetForSpin();
  }

  /**
   * 下 bar 贏分：
   * - 不呼叫 super（它送 eventShowWinAnimCount，跑馬燈會先跳 TOTAL；版本沒對齊時事件也可能失效）。
   * - BigWin 以上直接顯示最終分數（不跟大獎彈窗的滾分重疊）；以下照 HostSettingJson winLabel 秒數跑。
   * - 跑馬燈顯示本手贏分。
   */
  public showWinNumAni(): void {
    const award = this.awardData;
    if (!award || award.thisWin <= 0 || award.totalWin <= 0) return;
    const seq = this._spinSeq;
    const run = () => {
      if (seq !== this._spinSeq) return; // 等待期間已開下一手
      const isBigWinAbove = award.winType >= WinType.BigWin;
      G____DownBarWin.roll(award.totalWin, isBigWinAbove ? 0 : award.winLabelRollTime);
      if (SlotGDK.instance.eventShowThisWin.length > 0) {
        SlotGDK.instance.eventShowThisWin.notify(award.thisWin);
      }
      PlatformGDK.instance.showWinMessage.notify(award.thisWin);
    };
    if (this._beforeWinRoll) this._beforeWinRoll.then(run);
    else run();
  }

  /**
   * 有 FG 的遊戲才需要：觸發 FG 的那一手不要在報獎結束就入帳。
   * 共用層 State.End 一律送 eventShowAwardFinished → InputControllerBase.onShowAwardFinished
   * 在 MG 把下 bar 同步成 server 餘額（已含整段 FG），FG 還沒演資產就先跳了。
   * 這一手只有 SSSAPI（URL socialAPI=true）才送，其他環境等 FG 結束（Quit）一次入帳。
   * 其餘 State 照共用層。End 的內容要跟專案的 SlotModule/Award/AwardStateMachine.ts 對一下。
   */
  public updateState(): void {
    if (this.state !== State.End) {
      super.updateState();
      return;
    }
    if (DebugLogSetting.awardController) {
      console.log("[G____AwardController] [updateState] [State.End]");
    }
    this.removeEventRegister();
    if (
      SlotGDK.instance.eventShowAwardFinished.length > 0 &&
      (!this.isEnteringFGThisHand() || Functions.getURLParameterByName("socialAPI") === "true")
    ) {
      SlotGDK.instance.eventShowAwardFinished.notify();
    }
    if (AwardController.finishEvent.length > 0) {
      AwardController.finishEvent.notify();
    }
    this.scatterStopped = false;
  }

  /** MG 這一手報完獎後要進 FG（FG 期間 specialGameList 一直有 FG 本身，所以只在 Normal 判斷） */
  private isEnteringFGThisHand(): boolean {
    if (SlotGDK.instance.getPlayMode() !== GamePlayMode.Normal) return false;
    const agent = SlotGameMediator.instance?.specialGameAgent;
    return !!agent && agent.checkNextSpecialGame() > -1;
  }
}

/*
 * FG 端（放在 FG 每手報獎結束、與 FG 結束的狀態裡）：
 *
 * // FG 每手報獎結束：只有 SSSAPI 每手把本手 WIN 加進顯示餘額
 * if (Functions.getURLParameterByName("socialAPI") === "true" && thisWinAmount > 0) {
 *   PlatformGDK.instance.addPlayerBalance.notify(thisWinAmount);
 * }
 *
 * // FG 結束（TotalWin 面板播完；totalWin = 0 沒面板也要做）：對齊 server 餘額
 * PlatformGDK.instance.updatePlayerBalance.notify();
 */
