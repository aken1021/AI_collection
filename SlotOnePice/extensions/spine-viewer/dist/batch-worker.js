"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
/**
 * Batch scan worker — 由 main.ts fork 執行，不阻塞 Cocos 主進程。
 * 透過 process.send 回傳進度和結果。
 */
const fs_1 = require("fs");
const path_1 = require("path");
// Load spine runtime
const _spineCode = (0, fs_1.readFileSync)((0, path_1.join)(__dirname, "../static/lib/spine-webgl.js"), "utf-8");
const _spineFactory = new Function(_spineCode + "\nreturn spine;");
const spine = _spineFactory();
function run(scanDir, outputPath) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    // 遞迴找所有 spine
    const spineFiles = [];
    function walk(dir) {
        var _a;
        let entries;
        try {
            entries = (0, fs_1.readdirSync)(dir);
        }
        catch (_b) {
            return;
        }
        for (const e of entries) {
            const full = (0, path_1.join)(dir, e);
            let st;
            try {
                st = (0, fs_1.statSync)(full);
            }
            catch (_c) {
                continue;
            }
            if (st.isDirectory()) {
                walk(full);
                continue;
            }
            const ext = (_a = e.split(".").pop()) === null || _a === void 0 ? void 0 : _a.toLowerCase();
            if (ext !== "json" && ext !== "skel")
                continue;
            if (ext === "json") {
                try {
                    const raw = (0, fs_1.readFileSync)(full, "utf-8");
                    const json = JSON.parse(raw);
                    if (!json.skeleton && !json.animations)
                        continue;
                }
                catch (_d) {
                    continue;
                }
            }
            const base = full.replace(/\.[^.]+$/, "");
            let atlasPath = base + ".atlas";
            if (!(0, fs_1.existsSync)(atlasPath)) {
                const siblings = (0, fs_1.readdirSync)((0, path_1.dirname)(full));
                const af = siblings.find((f) => f.endsWith(".atlas"));
                if (af)
                    atlasPath = (0, path_1.join)((0, path_1.dirname)(full), af);
                else
                    continue;
            }
            spineFiles.push({ name: (0, path_1.basename)(full, "." + ext), jsonPath: full, atlasPath });
        }
    }
    walk(scanDir);
    const total = spineFiles.length;
    if (total === 0) {
        process.send({ type: "done", rows: [], total: 0 });
        return;
    }
    const rows = [];
    for (let i = 0; i < total; i++) {
        const sf = spineFiles[i];
        process.send({ type: "progress", current: i + 1, total, name: sf.name });
        try {
            const atlasRaw = (0, fs_1.readFileSync)(sf.atlasPath, "utf-8");
            const atlas = new spine.TextureAtlas(atlasRaw, (_pageName) => {
                // 每次呼叫回傳新物件，確保不同 page 的 texture identity 不同
                return { setFilters() { }, setWraps() { }, dispose() { }, getImage() { return { width: 1, height: 1 }; } };
            });
            const atlasLoader = new spine.AtlasAttachmentLoader(atlas);
            const isBinary = sf.jsonPath.toLowerCase().endsWith(".skel");
            let skeletonData;
            if (isBinary) {
                const skelBinary = new spine.SkeletonBinary(atlasLoader);
                skeletonData = skelBinary.readSkeletonData(new Uint8Array((0, fs_1.readFileSync)(sf.jsonPath)));
            }
            else {
                const skeletonJson = new spine.SkeletonJson(atlasLoader);
                skeletonData = skeletonJson.readSkeletonData(JSON.parse((0, fs_1.readFileSync)(sf.jsonPath, "utf-8")));
            }
            const skeleton = new spine.Skeleton(skeletonData);
            const stateData = new spine.AnimationStateData(skeletonData);
            const state = new spine.AnimationState(stateData);
            for (const skin of skeletonData.skins) {
                for (const anim of skeletonData.animations) {
                    skeleton.setSkin(null);
                    skeleton.setSkinByName(skin.name);
                    skeleton.setToSetupPose();
                    state.setAnimation(0, anim.name, false);
                    const dur = anim.duration || 0;
                    const timeSet = new Set([0]);
                    if (dur > 0)
                        timeSet.add(dur);
                    for (const tl of (anim.timelines || [])) {
                        const frames = tl.frames;
                        if (!frames)
                            continue;
                        const count = (_b = (_a = tl.getFrameCount) === null || _a === void 0 ? void 0 : _a.call(tl)) !== null && _b !== void 0 ? _b : frames.length;
                        for (let fi = 0; fi < count; fi++) {
                            const time = typeof tl.getFrameTime === "function"
                                ? tl.getFrameTime(fi)
                                : (_c = frames[fi * (tl.frameSize || 1)]) !== null && _c !== void 0 ? _c : frames[fi];
                            if (typeof time === "number" && isFinite(time))
                                timeSet.add(time);
                        }
                    }
                    const steps = Array.from(timeSet).sort((a, b) => a - b);
                    let maxTri = 0, maxDC = 0;
                    for (const t of steps) {
                        skeleton.setToSetupPose();
                        state.setAnimation(0, anim.name, false);
                        state.update(t);
                        state.apply(skeleton);
                        skeleton.updateWorldTransform();
                        let tris = 0;
                        // 精確 DC：模擬 SkeletonRenderer 的斷批規則
                        let dc = 0, lastTexture = null, lastBlendMode = null;
                        for (const slot of skeleton.drawOrder) {
                            if (!slot.bone.active)
                                continue;
                            const att = slot.getAttachment();
                            if (!att)
                                continue;
                            // ClippingAttachment 不產生 draw call，跳過
                            if (att.constructor && att.constructor.name === "ClippingAttachment")
                                continue;
                            // Triangle 計算
                            if (att.triangles)
                                tris += att.triangles.length / 3;
                            else if (att.region)
                                tris += 2;
                            // 取 texture（page object identity）
                            const texture = ((_e = (_d = att.region) === null || _d === void 0 ? void 0 : _d.renderObject) === null || _e === void 0 ? void 0 : _e.texture)
                                || ((_g = (_f = att.region) === null || _f === void 0 ? void 0 : _f.page) === null || _g === void 0 ? void 0 : _g.texture)
                                || ((_h = att.region) === null || _h === void 0 ? void 0 : _h.page)
                                || null;
                            if (!texture)
                                continue;
                            // blend mode 斷批
                            const blendMode = slot.data.blendMode;
                            if (blendMode !== lastBlendMode) {
                                // blend mode 切換 → flush（如果已有內容）
                                if (lastTexture !== null)
                                    dc++;
                                lastBlendMode = blendMode;
                                lastTexture = texture;
                            }
                            else if (texture !== lastTexture) {
                                // texture 切換 → flush
                                dc++;
                                lastTexture = texture;
                            }
                        }
                        // 最後一批
                        if (lastTexture !== null)
                            dc++;
                        if (tris > maxTri)
                            maxTri = tris;
                        if (dc > maxDC)
                            maxDC = dc;
                    }
                    rows.push({ spineName: sf.name, skin: skin.name, animation: anim.name, triangles: maxTri, drawCalls: maxDC });
                }
            }
        }
        catch (e) {
            rows.push({ spineName: sf.name, skin: "ERROR", animation: e.message || "unknown", triangles: 0, drawCalls: 0 });
        }
    }
    // 寫 Excel
    const ExcelJS = require("exceljs");
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("SpineLog");
    sheet.columns = [
        { header: "Spine檔名", key: "spineName", width: 30 },
        { header: "Skin", key: "skin", width: 20 },
        { header: "Animation", key: "animation", width: 30 },
        { header: "Triangle數(最大)", key: "triangles", width: 18 },
        { header: "DrawCall", key: "drawCalls", width: 12 },
    ];
    for (const r of rows)
        sheet.addRow(r);
    sheet.getRow(1).font = { bold: true };
    workbook.xlsx.writeFile(outputPath).then(() => {
        process.send({ type: "done", rows: rows.length, total, outputPath });
    }).catch((e) => {
        process.send({ type: "error", message: e.message });
    });
}
// 接收啟動參數
process.on("message", (msg) => {
    if (msg.type === "start") {
        run(msg.scanDir, msg.outputPath);
    }
});
