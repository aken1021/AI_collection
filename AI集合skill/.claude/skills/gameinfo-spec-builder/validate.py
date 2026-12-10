# -*- coding: utf-8 -*-
"""validate.py — 驗 spec.json

用法:
    python validate.py <spec.json>

做兩件事:
  A. 欄位名 / 合法值白名單 —— 抓 attachPaytable 這類拼錯。
     工具對不認識的欄位「不報錯也不忽略警告，就是靜默不生效」，所以這關最重要。
  B. 模擬工具的匯出前檢查（validate()）—— 缺語系、缺圖、符號沒登記、oddsInfo 對不到…

離開碼: 0 = 只有提示；1 = 有 ERROR
"""
import io, json, re, sys, collections

LANGS = ['cht', 'chs', 'en', 'th', 'vi', 'ms', 'es']
LANG_NAME = {'cht': '繁中', 'chs': '簡中', 'en': '英文', 'th': '泰文',
             'vi': '越南', 'ms': '馬來', 'es': '西班牙'}

TOP = {'schemaVersion', 'dictionary', 'meta', 'logo', 'symbols', 'sections',
       'paytable', 'toggles', 'commonTexts', 'devPreview'}
SEC_COMMON = {'id', 'kind'}
SEC_RULELIST = SEC_COMMON | {'titleMode', 'title', 'boxStyle', 'numbering', 'rules',
                             'subLabel', 'topImages', 'topImagePlacement',
                             'appendPaytable', 'visibleWhen'}
SEC_CALLOUT = SEC_COMMON | {'titleMode', 'title', 'callouts',
                            'topImages', 'topImagePlacement', 'visibleWhen'}
I18N_EXTRA = {'key', 'socialApiOverride'}
COMMON_FIELDS = {
    'payoutInfoTitle', 'maxPayoutLabel', 'maxWinOddsLabel', 'minBetLabel', 'maxBetLabel',
    'rtpLabel', 'extraBetRtpLabel', 'rtp1Label', 'rtp2Label', 'buttonsTitle',
    'spinInfo', 'autoInfo', 'turboInfo', 'superTurboInfo', 'betInfo',
    'optionInfo', 'ruleInfo', 'soundInfo',
}
ENUMS = {
    'kind':              {'ruleList', 'symbolCallout', 'betInfo', 'buttons'},
    'titleMode':         {'header', 'inline', 'none'},
    'boxStyle':          {'bordered', 'no-border', 'plain'},
    'numbering':         {'sequential', 'none'},
    'displayType':      {'LG', 'NOR', 'PLAIN'},
    'topImagePlacement': {'inside', 'outside'},
    'visibleWhen':       {'hasBuyBonus'},
}
TOP_IMG_SIZE = {'LG', 'NOR', 'base', 'natural'}
# 曾經真的猜錯過的名字 -> 正確名字
TYPOS = {'attachPaytable': 'appendPaytable', 'attachedPaytable': 'appendPaytable',
         'showPaytable': 'appendPaytable', 'visibleIf': 'visibleWhen',
         'displayTypes': 'displayType', 'commonText': 'commonTexts'}

E, W = [], []
err = lambda m: E.append(m)
warn = lambda m: W.append(m)


def check_i18n(t, where, required=True):
    if t is None:
        return
    if not isinstance(t, dict):
        err('%s：應該是 I18nText 物件' % where)
        return
    for k in t:
        if k not in LANGS and k not in I18N_EXTRA:
            err('%s：不認識的語系/欄位 "%s"' % (where, k))
    if required:
        miss = [LANG_NAME[l] for l in LANGS if not str(t.get(l, '')).strip()]
        if miss:
            err('%s：缺 %s' % (where, '、'.join(miss)))
    for l in LANGS:
        if '{TBD}' in str(t.get(l, '')):
            warn('%s(%s)：還有 {TBD}，上線會直接印給玩家看' % (where, LANG_NAME[l]))


def check_asset(a, where):
    if a is None:
        return
    for k in a:
        if k not in ('fileName', 'hasRealFile', 'subDir'):
            err('%s：不認識的欄位 "%s"' % (where, k))
    if not a.get('fileName'):
        warn('%s：沒填檔名' % where)
    elif not a.get('hasRealFile'):
        warn('%s：尚無圖檔（工具會產代圖並在匯出時列清單）' % where)


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    spec = json.load(io.open(sys.argv[1], encoding='utf-8'))

    # ---------- A. 欄位名 / 合法值 ----------
    if spec.get('schemaVersion') != '1.0':
        err('schemaVersion 不是 "1.0"（工具會直接擋掉沒有 schemaVersion 的檔案）')
    for k in spec:
        if k in TYPOS:
            err('頂層欄位 "%s" 拼錯 -> 應該是 "%s"' % (k, TYPOS[k]))
        elif k not in TOP:
            err('頂層不認識的欄位 "%s"' % k)
    for k in TOP - set(spec):
        err('頂層缺欄位 "%s"' % k)

    declared = set()
    for i, s in enumerate(spec.get('symbols', []), 1):
        w = '符號第%d個' % i
        for k in s:
            if k not in ('key', 'image', 'displayType'):
                err('%s：不認識的欄位 "%s"' % (w, k))
        if not s.get('key'):
            err('%s：沒填 key' % w)
        elif not re.fullmatch(r'[A-Za-z0-9]+', s['key']):
            err('%s：key "%s" 只能英數' % (w, s['key']))
        else:
            declared.add(s['key'])
        if s.get('displayType') not in ENUMS['displayType']:
            err('%s(%s)：displayType "%s" 不合法（%s）'
                % (w, s.get('key'), s.get('displayType'), '/'.join(sorted(ENUMS['displayType']))))
        check_asset(s.get('image'), '%s(%s) 的圖' % (w, s.get('key')))

    used, pt_used = set(), False
    for i, sec in enumerate(spec.get('sections', []), 1):
        kind = sec.get('kind')
        w = '第%d段' % i
        if kind not in ENUMS['kind']:
            err('%s：kind "%s" 不合法' % (w, kind))
            continue
        allow = (SEC_RULELIST if kind == 'ruleList'
                 else SEC_CALLOUT if kind == 'symbolCallout' else SEC_COMMON)
        for k in sec:
            if k in TYPOS:
                err('%s：欄位 "%s" 拼錯 -> 應該是 "%s"（工具不認識就靜默不生效）'
                    % (w, k, TYPOS[k]))
            elif k not in allow:
                err('%s(%s)：不認識的欄位 "%s"' % (w, kind, k))
        for f in ('titleMode', 'boxStyle', 'numbering', 'topImagePlacement', 'visibleWhen'):
            if f in sec and sec[f] not in ENUMS[f]:
                err('%s：%s "%s" 不合法（%s）'
                    % (w, f, sec[f], '/'.join(sorted(ENUMS[f]))))
        if kind in ('betInfo', 'buttons'):
            continue

        title = sec.get('title')
        if sec.get('titleMode', 'none') != 'none':
            if title is None:
                err('%s：titleMode=%s 卻沒有 title' % (w, sec['titleMode']))
            else:
                check_i18n(title, '%s 標題' % w)
        label = (title or {}).get('cht') or kind
        w = '第%d段「%s」' % (i, label)
        if 'subLabel' in sec:
            check_i18n(sec['subLabel'], '%s 小標' % w)

        for ri, r in enumerate(sec.get('rules', []), 1):
            for k in r:
                if k not in ('text', 'afterImage'):
                    err('%s 第%d條：不認識的欄位 "%s"' % (w, ri, k))
            check_i18n(r.get('text'), '%s 第%d條' % (w, ri))
            # 自帶編號的檢查一條只報一次（否則 7 語系會噴 7 行講同一件事）
            self_numbered = []
            for l in LANGS:
                t = str((r.get('text') or {}).get(l, ''))
                used |= set(re.findall(r'@([A-Za-z0-9]+)', t))
                if re.match(r'^\s*\d+\s*[.、)]', t):
                    self_numbered.append(LANG_NAME[l])
            if self_numbered and sec.get('numbering') == 'sequential':
                err('%s 第%d條：文字自帶編號又設 numbering=sequential -> 畫面會變 1.1.'
                    '（%s；RULES.md §5）'
                    % (w, ri, '全語系' if len(self_numbered) == len(LANGS)
                       else '、'.join(self_numbered)))
            if r.get('afterImage'):
                check_asset((r['afterImage'] or {}).get('image'), '%s 第%d條的下接圖' % (w, ri))

        for ci, c in enumerate(sec.get('callouts', []), 1):
            if not c.get('symbolKeys'):
                err('%s 卡片%d：沒指定符號' % (w, ci))
            used |= set(c.get('symbolKeys') or [])
            check_i18n(c.get('text'), '%s 卡片%d' % (w, ci))

        for ti, im in enumerate(sec.get('topImages', []) or [], 1):
            if im.get('kind') == 'symbol':
                used.add(im.get('symbolKey'))
                if im.get('size') not in TOP_IMG_SIZE:
                    err('%s 頂圖%d：size "%s" 不合法（%s）'
                        % (w, ti, im.get('size'), '/'.join(sorted(TOP_IMG_SIZE))))
            elif im.get('kind') == 'custom':
                check_asset(((im.get('ref') or {}).get('image')), '%s 頂圖%d' % (w, ti))
            else:
                err('%s 頂圖%d：kind 只能 symbol / custom' % (w, ti))

        if sec.get('numbering') == 'none' and sec.get('rules'):
            if all(re.match(r'^\s*\d+\.\s', str(r['text']['cht'])) for r in sec['rules']):
                warn('%s：每條都自帶編號但 numbering=none，確認是刻意的' % w)
        if sec.get('appendPaytable'):
            pt_used = True

    for k in sorted(used - declared):
        if k:
            err('文案用到 @%s 但 symbols 沒登記' % k)
    if not pt_used:
        err('沒有任何段落設 appendPaytable -> 賠付表不會出現在頁面上')
    for kind in ('betInfo', 'buttons'):
        if not any(s.get('kind') == kind for s in spec.get('sections', [])):
            err('sections 裡沒有 %s 段' % kind)

    # ---------- commonTexts ----------
    ct = spec.get('commonTexts', {})
    for k in ct:
        if k in TYPOS:
            err('commonTexts.%s 拼錯 -> 應該是 "%s"' % (k, TYPOS[k]))
        elif k not in COMMON_FIELDS:
            err('commonTexts 不認識的欄位 "%s"' % k)
    for f in COMMON_FIELDS - set(ct):
        err('commonTexts 缺欄位 "%s"（沒有就明確設 null）' % f)
    for f, v in ct.items():
        if v is None:
            continue
        if isinstance(v, dict) and not any(str(v.get(l, '')).strip() for l in LANGS):
            err('commonTexts.%s 是空的 -> 該遊戲沒有就設 null，不要留空物件'
                '（工具的 i18nKeys() 用 if(text) 判斷，空物件會被寫進語系檔）' % f)
        else:
            check_i18n(v, 'commonTexts.%s' % f)

    # ---------- paytable ----------
    pt = spec.get('paytable', {})
    dev = spec.get('devPreview', {})
    odds = dev.get('oddsInfo', {}) or {}
    if not pt.get('tiers'):
        err('paytable：沒有檔位')
    if not pt.get('entries'):
        err('paytable：沒有符號列')
    slots = []
    for i, t in enumerate(pt.get('tiers', []), 1):
        for k in t:
            if k not in ('label', 'oddsSlot'):
                err('檔位%d：不認識的欄位 "%s"' % (i, k))
        if not str(t.get('label', '')).strip():
            err('檔位%d：沒填 label' % i)
        if not isinstance(t.get('oddsSlot'), int):
            err('檔位%d：oddsSlot 要是整數' % i)
        else:
            slots.append(t['oddsSlot'])
    for i, e in enumerate(pt.get('entries', []), 1):
        for k in e:
            if k not in ('symbolKey', 'oddsIndex'):
                err('賠付表第%d列：不認識的欄位 "%s"' % (i, k))
        if e.get('symbolKey') not in declared:
            err('賠付表第%d列：符號 "%s" 沒在 symbols 登記' % (i, e.get('symbolKey')))
        oi = str(e.get('oddsIndex', ''))
        if not oi:
            err('賠付表第%d列(%s)：oddsIndex 空白'
                ' -> 這是正式資料，會寫進 OddsInfoManager.tsx' % (i, e.get('symbolKey')))
        elif oi not in odds:
            err('賠付表第%d列(%s)：devPreview.oddsInfo 沒有 key "%s" -> 預覽的賠付表會是空的'
                % (i, e.get('symbolKey'), oi))
        elif slots:
            arr = odds[oi]
            if not isinstance(arr, list) or len(arr) <= max(slots):
                err('devPreview.oddsInfo["%s"] 長度 %s，但最大 oddsSlot=%d'
                    % (oi, len(arr) if isinstance(arr, list) else '?', max(slots)))

    # ---------- toggles / devPreview ----------
    tg = spec.get('toggles', {})
    for k in tg:
        if k not in ('showBtnInfo', 'showBetInfo', 'showAutoBtn', 'showTurboBtn',
                     'useTurboPhase', 'hasBuyBonus'):
            err('toggles 不認識的欄位 "%s"' % k)
    if any(s.get('visibleWhen') == 'hasBuyBonus' for s in spec.get('sections', [])) \
            and not tg.get('hasBuyBonus'):
        warn('有段落設 visibleWhen=hasBuyBonus，但 toggles.hasBuyBonus 是 false'
             ' -> 預覽看不到那一段')
    if tg.get('useTurboPhase') and ct.get('superTurboInfo') is None:
        err('useTurboPhase=true 但 commonTexts.superTurboInfo 是 null -> 超加速按鈕說明會空白')
    if not tg.get('useTurboPhase') and ct.get('superTurboInfo') is not None:
        warn('useTurboPhase=false 卻留著 superTurboInfo -> 規格書沒有就設 null')
    if not isinstance(dev.get('rtp'), str):
        warn('devPreview.rtp 應該是字串（新版 GameInfo type 是 string）')

    # ---------- i18n key 重複 ----------
    keys = []
    for i, sec in enumerate(spec.get('sections', []), 1):
        if sec.get('kind') in ('betInfo', 'buttons'):
            continue
        if sec.get('title'):
            keys.append(sec['title'].get('key') or 'subtitle%d' % i)
        if sec.get('subLabel'):
            keys.append(sec['subLabel'].get('key') or 'sublabel%d' % i)
        for ri, r in enumerate(sec.get('rules', []), 1):
            keys.append((r.get('text') or {}).get('key') or 'rule%d-%d' % (i, ri))
        for ci, c in enumerate(sec.get('callouts', []), 1):
            keys.append((c.get('text') or {}).get('key') or 'symtext%d-%d' % (i, ci))
    for k, n in collections.Counter(keys).items():
        if n > 1:
            err('i18n key "%s" 重複 %d 次 -> 語系檔會互相覆蓋' % (k, n))

    # ---------- meta / logo ----------
    check_i18n((spec.get('meta') or {}).get('name'), 'meta.name')
    if not str((spec.get('meta') or {}).get('id', '')).strip():
        warn('meta.id 沒填')
    if not str((spec.get('meta') or {}).get('code', '')).strip():
        warn('meta.code（遊戲代號）沒填 -> 要跟平台配號的人要，例 AR2')
    lg = spec.get('logo') or {}
    check_asset(lg.get('default'), 'logo.default')
    for k in ('zh', 'vi'):
        if lg.get(k):
            check_asset(lg[k], 'logo.%s' % k)

    # ---------- 報告 ----------
    print('=== ERROR（%d）===' % len(E))
    for x in E:
        print(' ✗', x)
    if not E:
        print(' （無）')
    print()
    print('=== 提示 / 待補（%d）===' % len(W))
    for x in W:
        print(' !', x)
    if not W:
        print(' （無）')
    print()
    print('段落 %d、規則 %d、符號 %d、i18n key %d'
          % (len(spec.get('sections', [])),
             sum(len(s.get('rules', [])) for s in spec.get('sections', [])),
             len(spec.get('symbols', [])), len(keys)))
    sys.exit(1 if E else 0)


if __name__ == '__main__':
    main()
