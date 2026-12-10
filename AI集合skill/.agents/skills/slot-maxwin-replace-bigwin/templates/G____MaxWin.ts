/**
 * G____ 客製 MaxWin 看板（只負責演出：In → Loop → 點掉 → Out＋滾分）
 *
 * 範本來源：slot-maxwin-replace-bigwin skill（Mayari2000 G1111 落地版）。
 * 用於 assets/Game/Prefab/WinEffect/MaxWin.prefab。場景上有實例就用它，
 * 沒有（或場景快取沒帶到）時由 G____WinEffectManager 從 Game bundle 載入產生。
 *
 * 什麼時候播、怎麼擋掉系統 MaxWin 彈窗，都在 G____WinEffectManager（接管不放在這裡）：
 * 中了贏分上限 → 最後報獎取代 Big／Mega／Super Win → 呼叫本元件 play()，點掉後才收尾。
 *
 * 其他地方直接送 SlotGDK.eventShowCustomMaxWin(maxOdds, callback) 時也會立刻播這個看板。
 */
import {_decorator, CCFloat, Component, Node, sp, Tween, tween, UIOpacity} from 'cc';
const {ccclass, property} = _decorator;

import {NumberAnimation} from '../../../CommonModule/Script/UIComponent/NumberAnimation';
import {PlatformData} from '../../../CommonModule/Script/Define/PlatformData';
import {waitForSeconds} from '../../../CommonModule/Script/ExtraType';
import {SlotGDK} from '../../../SlotModule/Define/SlotGDK';
import {SlotGameMediator} from '../../../SlotModule/Define/SlotGameMediator';

type MaxWinCallback = (() => void) | Function | null | undefined;

@ccclass('G____MaxWin')
export class G____MaxWin extends Component {
  @property({type: sp.Skeleton, displayName: '看板 Spine', tooltip: 'MAX_WIN.skel'})
  public spine: sp.Skeleton = null;

  @property({type: NumberAnimation, displayName: '贏分數字', tooltip: '滾到這一手的總贏分'})
  public winLabel: NumberAnimation = null;

  @property({type: Node, displayName: '數字容器', tooltip: '數字的上層節點；顯示／隱藏與退場淡出都作用在這裡，留空＝用贏分數字本身的節點'})
  public numberRoot: Node = null;

  @property({type: Node, displayName: '黑幕', tooltip: '全螢幕黑底（帶 UIOpacity）；留空＝不壓暗'})
  public blackNode: Node = null;

  @property({
    type: Node,
    displayName: '點畫面關閉的觸控範圍',
    tooltip: '蓋滿畫面的透明節點（只要 UITransform），放在 prefab 最上層；Loop 開始後點擊＝關閉看板，進場中點擊＝數字直接跳到底',
  })
  public touchBtn: Node = null;

  @property({displayName: '[動畫] 進場', tooltip: 'MAX_WIN.skel 的進場動畫名稱'})
  public animIn = 'In';

  @property({displayName: '[動畫] 循環', tooltip: 'MAX_WIN.skel 的循環動畫名稱'})
  public animLoop = 'Loop';

  @property({displayName: '[動畫] 離場', tooltip: 'MAX_WIN.skel 的離場動畫名稱'})
  public animOut = 'Out';

  @property({type: CCFloat, displayName: '[數字] 滾分時間(秒)', tooltip: '從 0 滾到總贏分要多久；0＝跟進場動畫一樣長', min: 0})
  public countTime = 0;

  @property({type: CCFloat, displayName: '[數字] 退場淡出(秒)', tooltip: '離場動畫開始時數字淡出要多久', min: 0})
  public labelFadeOutTime = 0.3;

  @property({type: CCFloat, displayName: '[黑幕] 淡入淡出(秒)', min: 0})
  public blackFadeTime = 0.2;

  @property({
    type: CCFloat,
    displayName: '自動關閉(秒)',
    tooltip: 'Loop 開始後幾秒沒點就自動關閉；0＝一定要點才關（跟系統 MaxWin 彈窗一樣會停住 autospin）',
    min: 0,
  })
  public autoCloseTime = 0;

  @property({displayName: '[音效] 進場', tooltip: 'AudioMixer 的 clip key；留空＝不播'})
  public audioIn = 'MG_MIX_Bigwin';

  @property({displayName: '[音效] 循環', tooltip: 'Loop 期間循環播放的 clip key（Mixer 要設 loop）；留空＝不播'})
  public audioLoop = '';

  @property({displayName: '[音效] 離場', tooltip: 'AudioMixer 的 clip key；留空＝不播'})
  public audioOut = 'MG_MIX_Out_Big';

  /** 目前的看板實例（場景上的，或 G____WinEffectManager 執行期產生的） */
  public static instance: G____MaxWin = null;

  private _callback: MaxWinCallback = null;
  private _playing = false;
  private _clickable = false;
  private _closing = false;
  private _loopAudioId: number = undefined;
  private _blackOpacity = 255;

  protected onLoad(): void {
    G____MaxWin.instance = this;
    const black = this.blackNode?.getComponent(UIOpacity);
    if (black) this._blackOpacity = black.opacity;

    SlotGDK.instance.eventShowCustomMaxWin.insert(this.onShowCustomMaxWin, this);
    this.touchBtn?.on(Node.EventType.TOUCH_END, this.onClick, this);
    this.hideAll();
    console.log('[G____MaxWin] 看板就緒', this.node.name);
  }

  protected onDestroy(): void {
    if (G____MaxWin.instance === this) G____MaxWin.instance = null;
    SlotGDK.instance.eventShowCustomMaxWin.remove(this.onShowCustomMaxWin, this);
    // 整個看板一起銷毀時子節點已先被銷毀（事件處理器已清空），這時不能再 off
    if (this.touchBtn?.isValid) this.touchBtn.off(Node.EventType.TOUCH_END, this.onClick, this);
    this.unscheduleAllCallbacks();
  }

  /** 相容 SlotGDK.eventShowCustomMaxWin(maxOdds, callback) */
  private onShowCustomMaxWin(maxOdds: number, callback?: MaxWinCallback): void {
    const win = (Number(maxOdds) || 0) * (PlatformData.instance.currentTotalBet || 0);
    void this.play(win, callback);
  }

  /** 播放 MaxWin 看板；玩家點掉（或自動關閉）後呼叫 callback */
  public async play(winAmount: number, callback?: MaxWinCallback): Promise<void> {
    if (this._playing) {
      // 不該重入；保險起見把前一個 callback 放行，避免流程卡死
      console.warn('[G____MaxWin] 看板播放中又被叫一次，前一個流程直接放行');
      const prev = this._callback;
      this._callback = null;
      prev?.();
    }
    console.log('[G____MaxWin] play, win:', winAmount);
    this._playing = true;
    this._closing = false;
    this._clickable = false;
    this._callback = callback;
    this.unscheduleAllCallbacks();

    this.showBlack();
    const numRoot = this.getNumberRoot();
    if (numRoot) {
      numRoot.active = true;
      const op = numRoot.getComponent(UIOpacity);
      if (op) {
        Tween.stopAllByTarget(op);
        op.opacity = 255;
      }
    }
    if (this.touchBtn) this.touchBtn.active = true;

    const inDur = this.animDuration(this.animIn);
    if (this.spine) {
      this.spine.node.active = true;
      this.spine.setAnimation(0, this.animIn, false);
    }
    this.playAudio(this.audioIn);

    if (this.winLabel) {
      this.winLabel.reset();
      this.winLabel.setTargetNumberAnimationEx(winAmount, this.countTime > 0 ? this.countTime : inDur);
    }

    await waitForSeconds(inDur);
    if (!this._playing || this._closing) return;

    this.spine?.setAnimation(0, this.animLoop, true);
    if (this.audioLoop) this._loopAudioId = this.playAudio(this.audioLoop);
    this._clickable = true;
    if (this.autoCloseTime > 0) this.scheduleOnce(this.close, this.autoCloseTime);
  }

  private onClick(): void {
    if (!this._playing || this._closing) return;
    if (!this._clickable) {
      // 進場中點擊：數字直接跳到底，看板等進場播完才能關
      this.winLabel?.setNumberToStop();
      return;
    }
    void this.close();
  }

  /** 離場：播 Out、數字淡出、黑幕淡出，播完才放行 callback */
  public async close(): Promise<void> {
    if (!this._playing || this._closing) return;
    this._closing = true;
    this._clickable = false;
    this.unscheduleAllCallbacks();

    this.winLabel?.setNumberToStop();
    this.stopLoopAudio();
    this.playAudio(this.audioOut);

    const outDur = this.animDuration(this.animOut);
    this.spine?.setAnimation(0, this.animOut, false);
    this.fadeOut(this.getNumberRoot(), this.labelFadeOutTime);
    this.fadeOut(this.blackNode, Math.min(this.blackFadeTime, outDur));

    await waitForSeconds(outDur);

    this.hideAll();
    this._playing = false;
    this._closing = false;
    const cb = this._callback;
    this._callback = null;
    cb?.();
  }

  private hideAll(): void {
    this._clickable = false;
    this.stopLoopAudio();
    if (this.spine) {
      this.spine.clearTracks();
      this.spine.node.active = false;
    }
    const numRoot = this.getNumberRoot();
    if (numRoot) numRoot.active = false;
    if (this.blackNode) this.blackNode.active = false;
    if (this.touchBtn) this.touchBtn.active = false;
  }

  private showBlack(): void {
    if (!this.blackNode) return;
    this.blackNode.active = true;
    const op = this.blackNode.getComponent(UIOpacity);
    if (!op) return;
    Tween.stopAllByTarget(op);
    op.opacity = 0;
    tween(op).to(this.blackFadeTime, {opacity: this._blackOpacity}).start();
  }

  private fadeOut(node: Node, duration: number): void {
    const op = node?.getComponent(UIOpacity);
    if (!op) return;
    Tween.stopAllByTarget(op);
    tween(op).to(duration, {opacity: 0}).start();
  }

  private getNumberRoot(): Node {
    return this.numberRoot ?? this.winLabel?.node ?? null;
  }

  private animDuration(name: string): number {
    return this.spine?.findAnimation(name)?.duration ?? 0;
  }

  private playAudio(key: string): number {
    if (!key) return undefined;
    return SlotGameMediator.instance.audioManager?.play(key);
  }

  private stopLoopAudio(): void {
    if (this._loopAudioId === undefined) return;
    SlotGameMediator.instance.audioManager?.stop(this._loopAudioId);
    this._loopAudioId = undefined;
  }
}
