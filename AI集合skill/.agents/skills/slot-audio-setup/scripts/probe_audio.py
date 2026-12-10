# -*- coding: utf-8 -*-
"""量音檔的實際長度與格式（mp3 / m4a / wav），不需要 ffmpeg。

用來回答「這支到底幾秒」——規格表的長度欄多半是粗估，
程式裡的等待要用這裡量到的數字（或完成回呼）。

用法：
    python probe_audio.py audio_data/1024_MG_SFX
    python probe_audio.py assets/GameAudio/Audio --json
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import audio_lib as L  # noqa: E402


def main():
    L.utf8_stdout()
    ap = argparse.ArgumentParser()
    ap.add_argument('target', help='音檔或資料夾')
    ap.add_argument('--json', action='store_true')
    args = ap.parse_args()

    t = Path(args.target)
    infos = L.scan_audio_dir(t) if t.is_dir() else [L.probe_audio(t)]
    if args.json:
        print(L.dump_json(infos))
        return

    print('%-46s %7s %8s %8s %8s  %s' % ('file', 'sec', 'KB', 'kbps', 'Hz', 'ch'))
    for i in infos:
        print('%-46s %7.2f %8d %8s %8s  %s'
              % (i['file'], i['dur'], i['size'] // 1024, i.get('bitrate') or '-',
                 i.get('samplerate') or '-', i.get('channels') or '-'))
        if i.get('note'):
            print('    ! %s' % i['note'])
    print('')
    print('共 %d 檔、總長 %.1f 秒、總容量 %.1f MB'
          % (len(infos), sum(i['dur'] for i in infos),
             sum(i['size'] for i in infos) / 1048576))


if __name__ == '__main__':
    main()
