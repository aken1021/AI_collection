# Cocos Spine Viewer

Cocos Creator **3.6.2** Editor Extension — 在面板中檢視當前 scene/prefab 的所有 Spine 動畫資源。

## 功能

- 掃描當前 scene 中所有 `sp.Skeleton` 節點
- 列出每個 Spine 的 animations 與 skins
- 點擊 animation tag 直接在 editor 中播放
- 點擊 skin tag 即時切換
- 播放速度調整 (0.1x ~ 3x)、Loop 開關

## 安裝（全域 extension，跨專案共用）

1. 建置：
   ```bash
   cd F:\AI\cocos-spine-viewer
   npm install
   npm run build
   ```

2. 建立 junction 到 Cocos 全域 extensions 目錄：
   ```powershell
   New-Item -ItemType Junction -Path "$env:USERPROFILE\.CocosCreator\extensions\spine-viewer" -Target "F:\AI\cocos-spine-viewer"
   ```

3. 開啟（或重啟）Cocos Creator 3.6.2，Extension 會自動載入。

## 使用

1. 選單 **Panel → Spine Viewer** 開啟面板
2. 開啟含有 Spine 的 scene 或 prefab
3. 點 **🔄 Refresh** 掃描當前 scene 中所有 `sp.Skeleton` 節點
4. 左側列表點選節點 → 右側顯示 animations / skins
5. 點擊 animation tag 播放、點擊 skin tag 切換

## 檔案結構

```
├── package.json         Extension manifest
├── tsconfig.json
├── src/
│   ├── editor.d.ts      Editor global type declarations
│   ├── main.ts          Extension entry (open panel, forward messages)
│   ├── scene.ts         Scene worker script (query/control Spine via cc API)
│   └── panels/default/
│       └── index.ts     Panel UI logic
├── static/
│   ├── template/default/index.html
│   └── style/default/index.css
└── dist/                Compiled output (git-ignored)
```

## 相容性

- Cocos Creator >= 3.6.2
- 需要專案中有使用 `sp.Skeleton` 組件的節點

## 疑難排解

- **面板空白**：確認已開啟含 Spine 的 scene，並點了 Refresh
- **Refresh 無反應**：Developer → Reload Extensions 重載後再試
- **看不到 animations**：skeleton data 可能尚未載入（prefab edit mode 下需先展開節點）
