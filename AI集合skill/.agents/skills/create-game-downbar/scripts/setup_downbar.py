#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""建立老虎機客製化下 bar 的 GameDownBar bundle 骨架（步驟 1~3）。

做的事：
  1. 決定 bundle 位置（有 assets/Bundle 就放它底下，否則放 assets 底下），
     建立 GameDownBar 資料夾並把它設成 Bundle（目錄 .meta 的 userData.isBundle）。
  2. 建立 Atlas / Prefab（有 spine 才建 Spine）子資料夾與目錄 .meta。
  3. 複製指定路徑的圖到 Atlas/，**連 .meta 一起產生**（type = sprite-frame），
     並建立 AutoAtlas（auto-atlas.pac，cc.SpriteAtlas）。
  4. 複製 spine 三件套到 Spine/（**保留原檔名**），一併產生三份 .meta
     （骨架的 userData.atlasUuid 直接指到 .atlas，省掉編輯器裡手動掛 Atlas），
     並印出步驟 7 要用的 skeletonPath = Spine/<skeleton 檔名>。
  5. --check / --fix-type：事後驗收用，檢查（或修正）圖的 userData.type。

**預設乾跑，不寫檔**；確認報告後再加 --apply。

.meta 為什麼可以自己產生（以前是留給 Cocos 匯入時生）：
  * uuid 自己配 uuid4 就好 —— 這本來就是 Cocos 的做法，撞號機率可忽略。
  * 圖片的 sub-asset id 是**固定常數**（texture = 6c48a、spriteFrame = f9941），
    所以 `<uuid>@f9941` 在匯入前就算得出來，步驟 6 換圖不必等 Cocos。
  * trim / vertices 寫「不裁切」的自洽值，meta 標 imported=false，
    Cocos 開啟專案時會自己重算。
"""

import argparse
import json
import re
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import downbar_lib as lib  # noqa: E402

IMAGE_EXT = lib.IMAGE_EXT
SKEL_EXT = {'.skel', '.json'}


def dir_meta(is_bundle: bool):
    return lib.dir_meta(is_bundle)


PAC_CONTENT = '{\n    "__type__": "cc.SpriteAtlas"\n}\n'

# 沿用已驗證過的 AutoAtlas 設定（參考 Slot_Client_BrawlRooster/assets/Bundle/GameDownBar）。
# 刻意不寫 compressSettings —— 壓縮交給 set-texture-compress skill（步驟 4）。
PAC_USERDATA = {
    'maxWidth': 1024,
    'maxHeight': 1024,
    'padding': 2,
    'allowRotation': True,
    'forceSquared': False,
    'powerOfTwo': False,
    'algorithm': 'MaxRects',
    'format': 'png',
    'quality': 80,
    'contourBleed': True,
    'paddingBleed': True,
    'filterUnused': True,
    'removeTextureInBundle': True,
    'removeImageInBundle': True,
    'removeSpriteAtlasInBundle': True,
    'textureSetting': {
        'wrapModeS': 'repeat',
        'wrapModeT': 'repeat',
        'minfilter': 'linear',
        'magfilter': 'linear',
        'mipfilter': 'none',
        'anisotropy': 0,
    },
}


class Log:
    def __init__(self):
        self.lines = []
        self.warns = []
        self.errors = []

    def do(self, msg):
        self.lines.append(msg)

    def warn(self, msg):
        self.warns.append(msg)

    def error(self, msg):
        self.errors.append(msg)


def write_json(path: Path, data, apply: bool):
    if not apply:
        return
    path.write_text(
        json.dumps(data, indent=2, ensure_ascii=False) + '\n', encoding='utf-8'
    )


def ensure_dir(path: Path, log: Log, apply: bool, is_bundle=False):
    """建資料夾 + 目錄 .meta。已存在就只確認 isBundle。"""
    meta = path.with_name(path.name + '.meta')
    rel = path.name
    if path.is_dir():
        log.do(f'資料夾已存在，沿用：{rel}/')
    else:
        log.do(f'建立資料夾：{rel}/')
        if apply:
            path.mkdir(parents=True, exist_ok=True)

    if meta.is_file():
        try:
            data = json.loads(meta.read_text(encoding='utf-8'))
        except Exception as e:  # noqa: BLE001
            log.error(f'{rel}.meta 不是合法 JSON：{e}')
            return
        ud = data.setdefault('userData', {})
        if is_bundle and ud.get('isBundle') is not True:
            log.do(f'{rel}.meta：設定 userData.isBundle = true')
            ud['isBundle'] = True
            write_json(meta, data, apply)
        elif is_bundle:
            log.do(f'{rel}.meta：已經是 Bundle，不動')
    else:
        data = dir_meta(is_bundle)
        log.do(f'建立 {rel}.meta（uuid={data["uuid"]}'
               + ('，isBundle=true）' if is_bundle else '）'))
        write_json(meta, data, apply)


def collect_images(src: Path, log: Log):
    if src.is_file():
        return [src] if src.suffix.lower() in IMAGE_EXT else []
    files = sorted(
        p for p in src.rglob('*')
        if p.is_file() and p.suffix.lower() in IMAGE_EXT and p.name != 'auto-atlas.pac'
    )
    seen = {}
    out = []
    for f in files:
        if f.name in seen:
            log.error(f'來源有同名圖（Atlas 要攤平，不能重名）：{f} 與 {seen[f.name]}')
            continue
        seen[f.name] = f
        out.append(f)
    return out


def ensure_image_meta(img: Path, log: Log, apply: bool, size_src: Path = None):
    """產生（或補齊）圖片的 .meta。

    已存在的 .meta 一律**沿用它的 uuid**，只確保 userData.type 是 sprite-frame ——
    uuid 換掉會讓已經指過來的 prefab 全部斷鏈。
    """
    meta = img.with_name(img.name + '.meta')
    if meta.is_file():
        try:
            data = json.loads(meta.read_text(encoding='utf-8'))
        except Exception as e:  # noqa: BLE001
            log.error(f'{meta.name} 不是合法 JSON：{e}')
            return None
        ud = data.setdefault('userData', {})
        if ud.get('type') != 'sprite-frame':
            log.do(f'{meta.name}：type {ud.get("type")!r} -> sprite-frame')
            ud['type'] = 'sprite-frame'
            write_json(meta, data, apply)
        else:
            log.do(f'{meta.name} 已存在且 type 正確，沿用（uuid={data.get("uuid", "?")[:8]}…）')
        return data.get('uuid')

    # 乾跑時目的檔還不存在，尺寸就從來源檔讀
    probe = size_src if (size_src and not img.is_file()) else img
    data = lib.image_meta(probe)
    w, h, _ = lib.image_size(probe)
    log.do(f'建立 {meta.name}（uuid={data["uuid"][:8]}…，{w}x{h}，'
           f'spriteFrame = …@{lib.SUB_SPRITE_FRAME}）')
    write_json(meta, data, apply)
    return data['uuid']


def ensure_meta(target: Path, factory, log: Log, apply: bool, extra=''):
    """通用：目標檔沒有 .meta 就用 factory() 產一份。回傳 uuid。"""
    meta = target.with_name(target.name + '.meta')
    if meta.is_file():
        try:
            u = json.loads(meta.read_text(encoding='utf-8')).get('uuid')
        except Exception as e:  # noqa: BLE001
            log.error(f'{meta.name} 不是合法 JSON：{e}')
            return None
        log.do(f'{meta.name} 已存在，沿用（uuid={str(u)[:8]}…）')
        return u
    data = factory()
    log.do(f'建立 {meta.name}（uuid={data["uuid"][:8]}…{"，" + extra if extra else ""}）')
    write_json(meta, data, apply)
    return data['uuid']


def copy_images(images, atlas_dir: Path, log: Log, apply: bool):
    """**先寫 .meta 再放圖檔**：編輯器開著時，asset-db 一看到新的 .png 就會匯入，
    此時 .meta 已經在旁邊，它就會沿用我們配的 uuid，不會自己另配一個
    （uuid 被換掉的話，步驟 6 寫進 prefab 的引用會全部對不上）。"""
    for f in images:
        dst = atlas_dir / f.name
        ensure_image_meta(dst, log, apply, size_src=f)
        if dst.is_file():
            same = dst.stat().st_size == f.stat().st_size
            log.do(f'複製圖（覆蓋{"，大小相同" if same else "，大小不同"}）：{f.name}')
        else:
            log.do(f'複製圖：{f.name}')
        if apply:
            shutil.copy2(f, dst)


def create_autoatlas(atlas_dir: Path, log: Log, apply: bool, max_size: int):
    """同樣先寫 .meta 再寫 .pac（編輯器開著時才不會被它另配 uuid）。"""
    pac = atlas_dir / 'auto-atlas.pac'
    meta = atlas_dir / 'auto-atlas.pac.meta'

    def write_pac():
        if pac.is_file():
            log.do('AutoAtlas 已存在，不動：Atlas/auto-atlas.pac')
            return
        log.do('建立 AutoAtlas：Atlas/auto-atlas.pac（cc.SpriteAtlas）')
        if apply:
            pac.write_text(PAC_CONTENT, encoding='utf-8')

    if meta.is_file():
        log.do('AutoAtlas .meta 已存在，不動')
        write_pac()
        return
    ud = json.loads(json.dumps(PAC_USERDATA))
    ud['maxWidth'] = max_size
    ud['maxHeight'] = max_size
    data = {
        'ver': '1.0.8',
        'importer': 'auto-atlas',
        'imported': True,
        'uuid': lib.new_uuid(),
        'files': ['.json'],
        'subMetas': {},
        'userData': ud,
    }
    log.do(f'建立 Atlas/auto-atlas.pac.meta（uuid={data["uuid"]}，'
           f'maxSize={max_size}，未設 compressSettings → 交給步驟 4）')
    write_json(meta, data, apply)
    write_pac()


def resolve_spine(inputs, log: Log):
    """從使用者給的路徑（資料夾或多個檔）挑出 skeleton / atlas / png。"""
    files = []
    for raw in inputs:
        p = Path(raw)
        if p.is_dir():
            files += [f for f in sorted(p.rglob('*')) if f.is_file()]
        elif p.is_file():
            files.append(p)
        else:
            log.error(f'spine 路徑不存在：{raw}')
    files = [f for f in files if f.suffix.lower() != '.meta']

    atlases = [f for f in files if f.name.lower().endswith(('.atlas', '.atlas.txt'))]
    pngs = [f for f in files if f.suffix.lower() == '.png']
    skels = [f for f in files if f.suffix.lower() == '.skel']
    if not skels:
        # spine 也可能輸出 .json，但要排除 atlas 旁邊的雜 json
        skels = [f for f in files if f.suffix.lower() == '.json'
                 and '"bones"' in f.read_text(encoding='utf-8', errors='ignore')[:4000]]

    for name, group in (('skeleton(.skel/.json)', skels), ('atlas', atlases), ('png', pngs)):
        if not group:
            log.error(f'spine 缺少 {name} 檔')
        elif len(group) > 1:
            log.warn(f'spine 找到多個 {name}，取第一個：{[f.name for f in group]}')
    if not (skels and atlases and pngs):
        return None
    return {'skel': skels[0], 'atlas': atlases[0], 'png': pngs[0]}


def copy_spine(trio, spine_dir: Path, log: Log, apply: bool):
    """原檔名照搬，不改名（改名要連 .atlas 內的圖名一起改寫，容易出錯）。
    skeletonPath 因此是 'Spine/<skeleton 檔名>'，由 skeleton 檔名決定。"""
    skel, atlas, png = trio['skel'], trio['atlas'], trio['png']
    dst = {key: spine_dir / f.name
           for key, f in (('skel', skel), ('atlas', atlas), ('png', png))}

    text = atlas.read_text(encoding='utf-8', errors='ignore')
    if not re.search(r'(?m)^\s*' + re.escape(png.name) + r'\s*$', text):
        log.warn(f'.atlas 內找不到圖名 "{png.name}" 這一行，spine 可能對不到圖，請人工確認')

    # 三份 .meta 自己寫（**先寫 meta 再放檔**，理由同 copy_images）：
    # 骨架的 userData.atlasUuid 直接指到 .atlas，
    # 所以「skeleton 與 atlas 主檔名不同」不再需要人工到編輯器掛 Atlas 欄位。
    ensure_image_meta(dst['png'], log, apply, size_src=png)
    atlas_uuid = ensure_meta(dst['atlas'], lib.spine_atlas_meta, log, apply)
    skel_uuid = ensure_meta(
        dst['skel'], lambda: lib.spine_skel_meta(atlas_uuid), log, apply,
        extra=f'atlasUuid -> {atlas_uuid[:8]}…' if atlas_uuid else '')
    if skel_uuid is None:
        log.warn('骨架 .meta 沒能建立，spine 可能載不到')

    for key, f in (('skel', skel), ('atlas', atlas), ('png', png)):
        d = dst[key]
        log.do(f'複製 spine{"（覆蓋）" if d.is_file() else ""}：{f.name} -> Spine/{f.name}')
        if apply:
            shutil.copy2(f, d)

    atlas_stem = re.sub(r'\.atlas(\.txt)?$', '', atlas.name, flags=re.I)
    if atlas_stem != skel.stem:
        log.do(f'skeleton（{skel.name}）與 atlas（{atlas.name}）主檔名不同，'
               '已直接寫進骨架 .meta 的 atlasUuid，不必到編輯器手動掛')

    skeleton_path = f'Spine/{skel.stem}'
    log.do(f'步驟 7 要用的 skeletonPath = {skeleton_path}')
    return dst, skeleton_path


def check_names(images, root: Path, log: Log):
    """步驟 6 的 replace-atlas-sprites 是**靠檔名**對應新舊圖，
    所以這裡先比對：客製圖在 SlotCommon 下 bar 的原圖裡有沒有同名的。
    沒有同名 → 那張圖到時候不會被換上去（除非它本來就是全新資產）。"""
    tex = root / 'assets/SlotCommon/Components/SlotDownBar/Texture'
    if not tex.is_dir():
        log.warn(f'找不到 SlotCommon 下 bar 原圖資料夾，跳過檔名比對：{tex}')
        return
    origin = {p.name for p in tex.rglob('*') if p.suffix.lower() in IMAGE_EXT}
    miss = [f.name for f in images if f.name not in origin]
    hit = len(images) - len(miss)
    log.do(f'檔名比對：{hit}/{len(images)} 張在 SlotCommon 原圖找到同名')
    for n in miss:
        log.warn(f'原圖沒有同名的：{n}　→ 步驟 6 不會換到它'
                 '（多半是新增的客製資產，正常；除非檔名打錯）')


def check_types(dirs, log: Log, apply: bool, fix: bool):
    """檢查圖的 .meta userData.type 是否 sprite-frame。"""
    todo = []
    for d in dirs:
        if not d.is_dir():
            continue
        for img in sorted(d.rglob('*')):
            if not img.is_file() or img.suffix.lower() not in IMAGE_EXT:
                continue
            meta = img.with_name(img.name + '.meta')
            if not meta.is_file():
                log.warn(f'還沒有 .meta（Cocos 尚未匯入）：{img.name}'
                         '　→ 先讓 Cocos 匯入，再跑 --check')
                continue
            try:
                data = json.loads(meta.read_text(encoding='utf-8'))
            except Exception as e:  # noqa: BLE001
                log.error(f'{meta.name} 不是合法 JSON：{e}')
                continue
            t = data.get('userData', {}).get('type')
            if t == 'sprite-frame':
                continue
            todo.append((img.name, t))
            if fix:
                data.setdefault('userData', {})['type'] = 'sprite-frame'
                log.do(f'修正 type：{img.name}（{t} -> sprite-frame）')
                write_json(meta, data, apply)
            else:
                log.warn(f'type 不是 sprite-frame：{img.name}（現在是 {t}）')
    if todo and not fix:
        log.warn(f'共 {len(todo)} 張圖的 type 需要修正 → 確認後加 --fix-type 重跑')
    return todo


def main():
    ap = argparse.ArgumentParser(description='建立 GameDownBar bundle 骨架（步驟 1~3）')
    ap.add_argument('--images', help='要複製進 Atlas/ 的來源圖片資料夾或單檔')
    ap.add_argument('--spine', nargs='*', default=[],
                    help='客製動態 spin 按鈕的 spine（資料夾，或 .skel/.atlas/.png 三個檔）')
    ap.add_argument('--atlas-max', type=int, default=1024, help='AutoAtlas 最大邊長（預設 1024）')
    ap.add_argument('--project-root', help='Cocos 專案根（預設從 cwd 往上找）')
    ap.add_argument('--check', action='store_true',
                    help='只檢查現況（資料夾/Bundle/圖的 type），不做建立與複製')
    ap.add_argument('--fix-type', action='store_true', help='把 type 不是 sprite-frame 的圖改掉')
    ap.add_argument('--apply', action='store_true', help='實際寫入。不加就是乾跑')
    args = ap.parse_args()

    root = Path(args.project_root).resolve() if args.project_root \
        else lib.find_project_root(Path.cwd().resolve())
    base = root / 'assets' / 'Bundle'
    if base.is_dir():
        where = 'assets/Bundle（專案有 Bundle 資料夾）'
    else:
        base = root / 'assets'
        where = 'assets（專案沒有 Bundle 資料夾）'
    bundle = base / 'GameDownBar'
    atlas_dir = bundle / 'Atlas'
    spine_dir = bundle / 'Spine'
    prefab_dir = bundle / 'Prefab'

    log = Log()
    print(f'專案根：{root}')
    print(f'Bundle 放在：{where}')
    print(f'GameDownBar：{bundle.relative_to(root).as_posix()}')
    print()

    if args.check:
        for d, label in ((bundle, 'GameDownBar'), (atlas_dir, 'Atlas'),
                         (prefab_dir, 'Prefab'), (spine_dir, 'Spine')):
            state = '存在' if d.is_dir() else '不存在'
            log.do(f'{label}/：{state}')
        bmeta = bundle.with_name('GameDownBar.meta')
        if bmeta.is_file():
            ud = json.loads(bmeta.read_text(encoding='utf-8')).get('userData', {})
            log.do(f'GameDownBar.meta isBundle = {ud.get("isBundle")}')
        else:
            log.warn('GameDownBar.meta 不存在')
        pac = atlas_dir / 'auto-atlas.pac'
        log.do(f'AutoAtlas：{"存在" if pac.is_file() else "不存在"}')
        check_types([atlas_dir, spine_dir], log, args.apply, args.fix_type)
    else:
        if not args.images:
            raise SystemExit('請用 --images 指定要複製的圖片來源（或用 --check 只做檢查）')
        src = Path(args.images).resolve()
        if not src.exists():
            raise SystemExit(f'圖片來源不存在：{src}')

        ensure_dir(bundle, log, args.apply, is_bundle=True)
        ensure_dir(atlas_dir, log, args.apply)
        ensure_dir(prefab_dir, log, args.apply)

        images = collect_images(src, log)
        if not images:
            log.error(f'來源找不到任何圖（{"/".join(sorted(IMAGE_EXT))}）：{src}')
        else:
            log.do(f'來源共 {len(images)} 張圖：{src}')
            check_names(images, root, log)
            copy_images(images, atlas_dir, log, args.apply)
        create_autoatlas(atlas_dir, log, args.apply, args.atlas_max)

        if args.spine:
            trio = resolve_spine(args.spine, log)
            if trio:
                ensure_dir(spine_dir, log, args.apply)
                copy_spine(trio, spine_dir, log, args.apply)
        else:
            log.do('沒有指定 --spine → 不做動態 spin 按鈕（步驟 3、7 跳過）')

        if args.fix_type:
            check_types([atlas_dir, spine_dir], log, args.apply, True)

    print('== 動作 ==' if args.apply else '== 動作（乾跑，未寫入）==')
    for m in log.lines:
        print('  ' + m)
    if log.warns:
        print('== 提醒 ==')
        for m in log.warns:
            print('  ! ' + m)
    if log.errors:
        print('== 錯誤 ==')
        for m in log.errors:
            print('  X ' + m)

    if not args.apply and not args.check:
        print('\n（乾跑）確認以上沒問題後，指令尾端加 --apply 實際執行。')
    if args.apply and not args.check:
        print('\n下一步（都不需要開編輯器）：')
        print('  步驟 5：python make_nested_prefab.py --apply   ← 建 Prefab/SlotUI.prefab')
        print('  步驟 4：set-texture-compress skill')
        print('  步驟 6：replace-atlas-sprites skill')
        print('  步驟 7：python set_spin_button.py …（有客製 spine 才做）')
        print('  最後才開 Cocos Editor 驗收（它會自己匯入並重算 trim）。')
    return 1 if log.errors else 0


if __name__ == '__main__':
    sys.exit(main())
