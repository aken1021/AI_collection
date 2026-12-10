/**
 * G____ 報獎管理器（繼承共用 WinEffectManager）— MaxWin 在最後報獎取代 Big／Mega／Super Win
 *
 * 範本來源：slot-maxwin-replace-bigwin skill（Mayari2000 G1111 落地版）。
 * 專案已經有自己的 <G>_WinEffectManager 時，不要整支覆蓋：把「MaxWin」區塊、欄位、
 * onLoad／start／onDestroy／playEffect 裡標 [MaxWin] 的幾行合進去。
 *
 * - 不跳系統 MaxWin 文字彈窗：共用 flowShowAward 送 SlotGDK.eventCheckMaxWin 時，
 *   下 bar InputControllerBase.onCheckMaxWin 會跳彈窗。這裡在該事件物件上包一層 notify（執行期包裝，不改共用檔），
 *   每次送出前移除「處理函式就是 owner 自己的 onCheckMaxWin」的其他訂閱，改由本元件處理。
 * - 在最後報獎播、取代 Big／Mega／Super Win：報獎前中 hit_max_win 只記下來、立刻放行；
 *   playEffect 時改播 MaxWin 看板（滾本手贏分），玩家點掉後才走 stopEffect 收尾（送 finishEvent）。
 *   win_type 為 0（沒有報獎特效）時才在報獎前直接播。
 * - 接管放在報獎管理器、不放在 MaxWin 看板：報獎管理器一定在場景上、一定會跑；PreviewInEditor 曾經
 *   沿用舊場景快取、看板元件根本沒執行。看板優先用場景上的實例，沒有就從 Game bundle 載入
 *   Prefab/WinEffect/MaxWin 自己產生，放在報獎管理器同層的下一個位置。
 * - 不開 Take 鈕：看板的觸控範圍蓋滿畫面（含下 bar），點畫面就是關閉。
 */
import {_decorator, assetManager, instantiate, Prefab} from 'cc';
const {ccclass} = _decorator;

import {WinEffectManager} from '../../../SlotModule/Award/WinEffectManager';
import {AwardData, WinType} from '../../../SlotModule/Define/SlotGameData';
import {SlotGDK} from '../../../SlotModule/Define/SlotGDK';
import {G____MaxWin} from './G____MaxWin';

type MaxWinCallback = (() => void) | Function | null | undefined;

/** eventCheckMaxWin 的執行期欄位（Delegate 的私有清單＋本檔包上去的原始 notify） */
type CheckMaxWinDelegate = {
  notify: (...args: unknown[]) => void;
  insert: (callback: Function, self: unknown) => number;
  remove: (callback: Function, self: unknown) => void;
  _callbacks?: {func: Function; owner: unknown}[];
  __gameOrigNotify?: (...args: unknown[]) => void;
};

/** 看板 prefab 在 Game bundle 裡的路徑（assets/Game/Prefab/WinEffect/MaxWin.prefab） */
const MAX_WIN_BUNDLE = 'Game';
const MAX_WIN_PREFAB_PATH = 'Prefab/WinEffect/MaxWin';

@ccclass('G____WinEffectManager')
export class G____WinEffectManager extends WinEffectManager {
  /** 本手中了 MaxWin、等最後報獎時播 */
  private _maxWinPending = false;
  /** 執行期自己產生的看板（場景上沒有實例時） */
  private _maxWinBoard: G____MaxWin = null;
  private _maxWinLoading: Promise<G____MaxWin> = null;

  protected onLoad(): void {
    super.onLoad?.();
    // [MaxWin]
    SlotGDK.instance.eventSpin.insert(this.onSpinForMaxWin, this);
    this.installCheckMaxWinGuard();
    console.log('[G____WinEffectManager] 已接管 MaxWin 檢查（不跳系統彈窗，最後報獎播 MaxWin）');
  }

  protected start(): void {
    super.start?.();
    // [MaxWin] 先備好看板，避免中獎時才載入
    void this.getMaxWinBoard();
  }

  public onDestroy(): void {
    super.onDestroy();
    // [MaxWin]
    SlotGDK.instance.eventSpin.remove(this.onSpinForMaxWin, this);
    const delegate = SlotGDK.instance.eventCheckMaxWin as unknown as CheckMaxWinDelegate;
    delegate.remove(this.onCheckMaxWin, this);
    // 還原原本的 notify，之後就照共用流程（系統彈窗）走
    if (delegate.__gameOrigNotify) {
      delegate.notify = delegate.__gameOrigNotify;
      delete delegate.__gameOrigNotify;
    }
  }

  public playEffect(awardData: AwardData): void {
    // [MaxWin]
    if (this._maxWinPending && awardData.winType !== WinType.NoWin) {
      this._maxWinPending = false;
      console.log('[G____WinEffectManager] MaxWin 取代報獎特效, winType:', awardData.winType);
      this.isSpecailGame = awardData.isSpecialGame;
      this.winType = awardData.winType;
      void this.playMaxWinInsteadOfEffect(awardData);
      return;
    }
    this._maxWinPending = false;
    super.playEffect(awardData);
  }

  // ───────────────────────── MaxWin ─────────────────────────

  private async playMaxWinInsteadOfEffect(awardData: AwardData): Promise<void> {
    const board = await this.getMaxWinBoard();
    if (!board) {
      console.error('[G____WinEffectManager] 找不到 MaxWin 看板，改播原本的報獎特效');
      super.playEffect(awardData);
      return;
    }
    await board.play(awardData.thisWin, () => this.stopEffect());
  }

  /** 開轉：清掉上一手沒用掉的 pending，並確認 MaxWin 檢查仍由本元件接管 */
  private onSpinForMaxWin(): void {
    this._maxWinPending = false;
    this.installCheckMaxWinGuard();
  }

  /** 註冊本元件的 MaxWin 檢查，並在 eventCheckMaxWin 每次送出前擋掉系統彈窗；冪等 */
  private installCheckMaxWinGuard(): void {
    const delegate = SlotGDK.instance.eventCheckMaxWin as unknown as CheckMaxWinDelegate;
    if (!delegate.__gameOrigNotify) {
      const origNotify = delegate.notify;
      delegate.__gameOrigNotify = origNotify;
      delegate.notify = (...args: unknown[]) => {
        G____WinEffectManager.stripSystemMaxWin(delegate);
        origNotify.apply(delegate, args);
      };
    }
    // insert 遇到重複註冊會擋下（DEBUG_LOG 時印錯），所以先移除再加
    delegate.remove(this.onCheckMaxWin, this);
    delegate.insert(this.onCheckMaxWin, this);
    G____WinEffectManager.stripSystemMaxWin(delegate);
  }

  /**
   * 移除下 bar（InputControllerBase）的 onCheckMaxWin 訂閱，它會跳系統文字彈窗。
   * 以「處理函式就是 owner 自己的 onCheckMaxWin」辨識，不 import 下 bar 類別。
   * 清單裡沒有本元件時不移除，保底讓系統彈窗處理，否則 callback 沒人呼叫、報獎會卡住。
   */
  private static stripSystemMaxWin(delegate: CheckMaxWinDelegate): void {
    const list = delegate._callbacks;
    if (!Array.isArray(list)) return;
    if (!list.some(x => x.owner instanceof G____WinEffectManager)) return;
    const system = list.filter(x => {
      if (x.owner instanceof G____WinEffectManager) return false;
      const owner = x.owner as {onCheckMaxWin?: Function} | null;
      return typeof owner?.onCheckMaxWin === 'function' && x.func === owner.onCheckMaxWin;
    });
    for (const x of system) delegate.remove(x.func, x.owner);
    if (system.length > 0) console.log('[G____WinEffectManager] 移除系統 MaxWin 彈窗訂閱', system.length, '筆');
  }

  /**
   * 取代 InputControllerBase.onCheckMaxWin（報獎開始前）：
   * 中了贏分上限先記下來、讓報獎照常跑，最後報獎（playEffect）時改播看板；
   * win_type 為 0（不會有報獎特效）時才在這裡直接播、點掉才放行。沒中直接往下走。
   */
  private onCheckMaxWin(data: Record<string, unknown>, callback?: MaxWinCallback): void {
    this._maxWinPending = false;
    if (data?.['hit_max_win'] !== true) {
      callback?.();
      return;
    }
    const winType = Number(data['win_type']) || 0;
    console.log('[G____WinEffectManager] 中 MaxWin，win_type:', winType, '→', winType > 0 ? '最後報獎時播' : '報獎前直接播');
    if (winType > 0) {
      this._maxWinPending = true;
      callback?.();
      return;
    }
    const win = Number(data['total_win_amount']) || 0;
    void this.getMaxWinBoard().then(board => {
      if (board) void board.play(win, callback);
      else callback?.();
    });
  }

  /** 看板：優先用場景上的實例，沒有就從 Game bundle 載入並放在本節點同層的下一個位置 */
  private getMaxWinBoard(): Promise<G____MaxWin> {
    const scene = G____MaxWin.instance;
    if (scene?.isValid) return Promise.resolve(scene);
    if (this._maxWinBoard?.isValid) return Promise.resolve(this._maxWinBoard);
    if (this._maxWinLoading) return this._maxWinLoading;

    this._maxWinLoading = new Promise<G____MaxWin>(resolve => {
      const onBundle = (bundle: {load: Function} | null) => {
        if (!bundle) {
          console.error('[G____WinEffectManager] 載入 MaxWin 看板失敗：找不到 bundle', MAX_WIN_BUNDLE);
          resolve(null);
          return;
        }
        bundle.load(MAX_WIN_PREFAB_PATH, Prefab, (err: Error | null, prefab: Prefab) => {
          if (err || !prefab || !this.isValid) {
            console.error('[G____WinEffectManager] 載入 MaxWin 看板失敗', err);
            resolve(null);
            return;
          }
          // 等待期間場景上的實例可能已經起來了
          if (G____MaxWin.instance?.isValid) {
            resolve(G____MaxWin.instance);
            return;
          }
          const node = instantiate(prefab);
          const parent = this.node.parent ?? this.node;
          parent.addChild(node);
          if (parent === this.node.parent) node.setSiblingIndex(this.node.getSiblingIndex() + 1);
          this._maxWinBoard = node.getComponent(G____MaxWin);
          console.log('[G____WinEffectManager] 場景上沒有 MaxWin 看板，已從 Game bundle 產生');
          resolve(this._maxWinBoard);
        });
      };
      const loaded = assetManager.getBundle(MAX_WIN_BUNDLE);
      if (loaded) onBundle(loaded);
      else assetManager.loadBundle(MAX_WIN_BUNDLE, (err: Error | null, bundle) => onBundle(err ? null : bundle));
    }).then(board => {
      this._maxWinLoading = null;
      return board;
    });
    return this._maxWinLoading;
  }
}
