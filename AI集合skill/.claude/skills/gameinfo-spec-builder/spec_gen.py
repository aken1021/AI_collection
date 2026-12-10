# -*- coding: utf-8 -*-
"""spec_gen.py — 規格書 INFO 分頁 → GameInfo 產生器的 spec.json

用法:
    python spec_gen.py <info.csv> <config.json> <out.json>

info.csv  : 規格書 INFO 或 多國語系表 分頁的 CSV 匯出（兩者內容相同）
config.json: 規格書沒有的東西（符號表、賠付檔位、meta、logo、toggles…），見 example.config.json
out.json  : 輸出

格式規範見 RULES.md；工具位置與陷阱見 E:\\Igaming\\GAMEINFO_PLAYBOOK.md
"""
import csv, io, json, re, sys, collections

LANGS = ['cht', 'chs', 'en', 'th', 'vi', 'ms', 'es']
# 規格書 INFO 分頁的語系欄順序（zh-TW, zh-CN, en-US, th-TH, vi-VN, ms-MY, es-ES）
IDX = {'cht': 0, 'chs': 1, 'en': 2, 'th': 3, 'vi': 4, 'ms': 5, 'es': 6}

# 規格書 key -> commonTexts 欄位。RTP2 是「RTP（Extra Bet）」-> extraBetRtpLabel，不是 rtp2Label
COMMON_MAP = {
    'Payout':      'payoutInfoTitle',
    'max-payout':  'maxPayoutLabel',
    'max-winodds': 'maxWinOddsLabel',
    'min-bet':     'minBetLabel',
    'max-bet':     'maxBetLabel',
    'RTP':         'rtpLabel',
    'RTP1':        'rtp1Label',
    'RTP2':        'extraBetRtpLabel',
    'buttons':     'buttonsTitle',
    'spin-info':   'spinInfo',
    'auto-info':   'autoInfo',
    'bet-info':    'betInfo',
    'turbo-info':  'turboInfo',
    'option-info': 'optionInfo',
    'rule-info':   'ruleInfo',
    'sound-info':  'soundInfo',
}
COMMON_ALL = list(COMMON_MAP.values()) + ['rtp2Label', 'superTurboInfo']
# 這些只是「標籤前綴」，數值由平台執行期灌入 -> 規格書的 {TBD} 與尾隨 % 要清掉
LABEL_KEYS = {'max-payout', 'max-winodds', 'min-bet', 'max-bet', 'RTP', 'RTP1', 'RTP2'}

NUMBERED_RE = re.compile(r'^\d+\.\s*')

DEV_DEFAULTS = {
    'oddsInfo': {}, 'infoMaxPayout': 10000, 'infoMaxWinOdds': 1000,
    'infoMinBet': 50, 'infoMaxBet': 5000, 'currencySymbol': '$', 'infoMaxLines': 50,
    'rtp': '96.00', 'buyBonusDataList': [], 'logo': 'logo', 'lang': 'en',
    'extraInfo': {'bet_level': [], 'Rtp1': None}, 'Rtp1': '',
    'currencyRatio': 0.01, 'decimalPlaces': 2, 'isDaraEnv': False,
}


class Gen(object):
    def __init__(self, csv_path, cfg):
        self.cfg = cfg
        self.notes = []
        self.dropped = []
        self._n = 0
        self._load(csv_path)

    # ---------- 讀規格書 ----------
    def _load(self, path):
        rows = list(csv.reader(io.open(path, encoding='utf-8')))
        # 第 3 列是機器表頭(section/key/zh-TW…)、第 4 列是人看的表頭 -> 資料從第 5 列起
        head = -1
        for i, r in enumerate(rows[:8]):
            if len(r) > 1 and r[0].strip() == 'section' and r[1].strip() == 'key':
                head = i
                break
        if head < 0:
            sys.exit('讀不到表頭：INFO 分頁應該有一列是 section | key | zh-TW | …')

        self.name = None
        self.subtitles = {}
        self.rules = {}
        self.commons = collections.OrderedDict()
        for cells in rows[head + 2:]:
            cells = cells + [''] * 9
            section, key = cells[0].strip(), cells[1].strip()
            vals = [c.strip() for c in cells[2:9]]
            if section == '機台名' and not key:
                self.name = vals
            elif re.fullmatch(r'subtitle(\d+)', key or ''):
                self.subtitles[int(key[8:])] = vals
            elif re.fullmatch(r'rule\d+-\d+', key or ''):
                m = re.fullmatch(r'rule(\d+)-(\d+)', key)
                self.rules.setdefault(int(m.group(1)), []).append((int(m.group(2)), vals))
            elif key in COMMON_MAP:
                self.commons[key] = vals
        if not self.name:
            sys.exit('規格書裡找不到「機台名」那一列')
        if not self.subtitles:
            sys.exit('規格書裡找不到任何 subtitleN')

    def _id(self):
        self._n += 1
        return 'id-%s%04d' % (self.cfg.get('idPrefix', 'gi'), self._n)

    @staticmethod
    def _langs(vals, xform=None):
        return {L: (xform(vals[IDX[L]]) if xform else vals[IDX[L]]) for L in LANGS}

    @staticmethod
    def _strip_label(t):
        return re.sub(r'\s*%\s*$', '', t.replace('{TBD}', '')).rstrip()

    # ---------- 段落 ----------
    def sections(self):
        cfg = self.cfg
        bb_en = cfg.get('buyBonusSectionEn', 'buy bonus').lower()
        pt_cht = cfg.get('paytableSectionCht', '賠付表')
        pin = cfg.get('pinKeys', False)
        drop_tbd = cfg.get('dropTbdRules', True)
        out = []

        for n in sorted(self.subtitles):
            rs = []
            for m, v in sorted(self.rules.get(n, [])):
                if drop_tbd and '{TBD}' in v[IDX['cht']]:
                    # 「沒有資料」的規則不留：上線會把 {TBD} 直接印給玩家看
                    self.dropped.append('rule%d-%d  %s' % (n, m, v[IDX['cht']]))
                    continue
                rs.append((m, v))

            # 編號策略逐段判斷，同段不混用（RULES.md §5）
            numbered = bool(rs) and all(NUMBERED_RE.match(v[IDX['cht']]) for _, v in rs)
            xf = (lambda t: NUMBERED_RE.sub('', t)) if numbered else None
            if not numbered and rs:
                self.notes.append('subtitle%d「%s」規格書原文沒編號 -> numbering: none'
                                  % (n, self.subtitles[n][IDX['cht']]))

            title = self._langs(self.subtitles[n])
            rules = []
            for m, v in rs:
                t = self._langs(v, xf)
                if pin:
                    t['key'] = 'rule%d-%d' % (len(out) + 1, len(rules) + 1)
                rules.append({'text': t})
            if pin:
                title['key'] = 'subtitle%d' % (len(out) + 1)

            sec = {
                'id': self._id(),
                'kind': 'ruleList',
                'titleMode': 'header',
                'title': title,
                'boxStyle': cfg.get('boxStyle', 'no-border'),
                'numbering': 'sequential' if numbered else 'none',
                'rules': rules,
            }
            if self.subtitles[n][IDX['en']].strip().lower() == bb_en:
                sec['visibleWhen'] = 'hasBuyBonus'
            if self.subtitles[n][IDX['cht']].strip() == pt_cht:
                sec['appendPaytable'] = True   # ★ 不是 attachPaytable
            out.append(sec)

        if not any(s.get('appendPaytable') for s in out):
            self.notes.append('⚠ 沒有段落設 appendPaytable -> 賠付表不會出現。'
                              '請確認 config.paytableSectionCht 是否對到規格書的段落標題')
        out.append({'id': self._id(), 'kind': 'betInfo'})
        out.append({'id': self._id(), 'kind': 'buttons'})
        return out

    # ---------- 符號 / 賠付表 ----------
    def symbols(self):
        return [{
            'key': s['key'],
            'image': {'fileName': s.get('fileName') or (s['key'] + '.png'),
                      'hasRealFile': bool(s.get('hasRealFile', False)),
                      'subDir': s.get('subDir', 'Symbols')},
            'displayType': s.get('displayType', 'PLAIN'),
        } for s in self.cfg['symbols']]

    def paytable(self):
        entries = []
        for s in self.cfg['symbols']:
            if not s.get('paying', True):
                continue
            entries.append({'symbolKey': s['key'], 'oddsIndex': str(s.get('oddsIndex', ''))})
            if s.get('idPlaceholder'):
                self.notes.append('⚠ 符號 %s 的 oddsIndex=%s 是佔位值（規格書「圖騰設計」ID 欄空白）'
                                  ' -> 這決定對到後端哪一組賠率，猜錯會賠錯，務必問企劃'
                                  % (s['key'], s.get('oddsIndex')))
        return {'tiers': self.cfg['tiers'], 'entries': entries}

    def dev_preview(self):
        dev = json.loads(json.dumps(DEV_DEFAULTS))
        dev.update(self.cfg.get('devPreview', {}))
        # 賠付表的預覽數字：規格書的賠付值一律是 {TBD}，所以這裡必定是假數字。
        # 但 key 一定要涵蓋所有 entries[].oddsIndex，否則預覽的賠付表是空的。
        if not dev['oddsInfo']:
            slots = [t['oddsSlot'] for t in self.cfg['tiers']]
            size = max(slots) + 1 if slots else 6
            paying = [s for s in self.cfg['symbols'] if s.get('paying', True)]
            for rank, s in enumerate(paying):
                top = 200 // (rank + 1) + 20
                arr = [0] * size
                for i, sl in enumerate(sorted(slots)):
                    arr[sl] = max(1, top // (2 ** (len(slots) - 1 - i)))
                dev['oddsInfo'][str(s.get('oddsIndex', ''))] = arr
            self.notes.append('devPreview.oddsInfo 是自動產生的預覽假數字'
                              '（工具說明頁：預覽數值不會變成正式設定）')
        return dev

    # ---------- 組裝 ----------
    def build(self):
        cfg = self.cfg
        common = {}
        for k, vals in self.commons.items():
            common[COMMON_MAP[k]] = self._langs(
                vals, self._strip_label if k in LABEL_KEYS else None)
        # 規格書沒有的一律 null（不是空字串）——工具的 i18nKeys() 用 if(text) 判斷
        for f in COMMON_ALL:
            if f not in common:
                common[f] = None
        for f in cfg.get('commonTextsNull', []):
            common[f] = None
            self.notes.append('清掉 commonTexts.%s（規格書沒有這一項）' % f)
        missing = [f for f in COMMON_ALL if common.get(f) is None
                   and f not in cfg.get('commonTextsNull', [])
                   and f not in ('rtp2Label', 'superTurboInfo')]
        if missing:
            self.notes.append('⚠ commonTexts 缺：%s（規格書沒有對應的 key）' % ', '.join(missing))

        logo = cfg.get('logo') or {}
        def asset(a):
            if not a:
                return None
            return {'fileName': a.get('fileName', ''),
                    'hasRealFile': bool(a.get('hasRealFile', False)),
                    'subDir': a.get('subDir', '')}

        return {
            'schemaVersion': '1.0',
            'dictionary': {},
            'meta': {'id': str(cfg.get('meta', {}).get('id', '')),
                     'code': str(cfg.get('meta', {}).get('code', '')),
                     'name': self._langs(self.name)},
            'logo': {'default': asset(logo.get('default')) or
                                {'fileName': '', 'hasRealFile': False, 'subDir': ''},
                     'zh': asset(logo.get('zh')),
                     'vi': asset(logo.get('vi'))},
            'symbols': self.symbols(),
            'sections': self.sections(),
            'paytable': self.paytable(),
            'toggles': dict({'showBtnInfo': True, 'showBetInfo': True, 'showAutoBtn': True,
                             'showTurboBtn': True, 'useTurboPhase': False,
                             'hasBuyBonus': False}, **cfg.get('toggles', {})),
            'commonTexts': common,
            'devPreview': self.dev_preview(),
        }

    # ---------- 交付報告 ----------
    def report(self, spec):
        print('規格書 subtitle -> 段落對照')
        print('%-4s %-16s %-7s %-11s %s' % ('#', '標題(繁中)', '條數', '編號', '備註'))
        for i, sec in enumerate(spec['sections'], 1):
            if sec['kind'] != 'ruleList':
                print('%-4d %-16s %-7s %-11s %s' % (i, sec['kind'], '-', '-', '平台固定區'))
                continue
            extra = []
            if sec.get('appendPaytable'):
                extra.append('接賠付表')
            if sec.get('visibleWhen'):
                extra.append('條件顯示')
            print('%-4d %-16s %-7s %-11s %s' % (
                i, sec['title']['cht'], '%d 條' % len(sec['rules']),
                sec['numbering'], ' '.join(extra)))
        if self.dropped:
            print()
            print('刪掉「沒有資料」的規則（%d 條，內容還是 {TBD}）' % len(self.dropped))
            for x in self.dropped:
                print(' -', x)
        if self.notes:
            print()
            print('說明 / 待辦')
            for x in self.notes:
                print(' -', x)
        print()
        print('人工補：遊戲代號%s、LOGO 檔名%s、符號圖檔 %d 個' % (
            '(已填)' if spec['meta']['code'] else '(未填)',
            '(已填)' if spec['logo']['default']['fileName'] else '(未填)',
            len(spec['symbols'])))


def main():
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    csv_path, cfg_path, out_path = sys.argv[1:4]
    cfg = json.load(io.open(cfg_path, encoding='utf-8'))
    for req in ('symbols', 'tiers'):
        if req not in cfg:
            sys.exit('config.json 缺 "%s"' % req)
    g = Gen(csv_path, cfg)
    spec = g.build()
    with io.open(out_path, 'w', encoding='utf-8') as f:
        json.dump(spec, f, ensure_ascii=False, indent=2)
    print('wrote', out_path)
    print()
    g.report(spec)


if __name__ == '__main__':
    main()
