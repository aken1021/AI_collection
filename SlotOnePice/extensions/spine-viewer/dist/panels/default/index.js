"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const fs_1 = require("fs");
const path_1 = require("path");
// @ts-ignore
const package_json_1 = __importDefault(require("../../../package.json"));
// Load spine-webgl 3.8 IIFE - it uses `var spine` which attaches to global in this context
const _spineCode = (0, fs_1.readFileSync)((0, path_1.join)(__dirname, "../../../static/lib/spine-webgl.js"), "utf-8");
// Wrap in a function that returns the spine object
const _spineFactory = new Function(_spineCode + "\nreturn spine;");
const spine = _spineFactory();
module.exports = Editor.Panel.define({
    listeners: {
        show() { },
        hide() { },
    },
    template: (0, fs_1.readFileSync)((0, path_1.join)(__dirname, "../../../static/template/default/index.html"), "utf-8"),
    style: (0, fs_1.readFileSync)((0, path_1.join)(__dirname, "../../../static/style/default/index.css"), "utf-8"),
    $: {
        app: "#app",
        "btn-refresh": "#btn-refresh",
        status: "#status",
        "drop-zone": "#drop-zone",
        "spine-list": "#spine-list",
        "spine-detail": "#spine-detail",
        "spine-canvas": "#spine-canvas",
        "anim-tags": "#anim-tags",
        "skin-tags": "#skin-tags",
        "chk-loop": "#chk-loop",
        "rng-speed": "#rng-speed",
        "speed-val": "#speed-val",
        "track-info": "#track-info",
        "canvas-stats": "#canvas-stats",
    },
    methods: {
        // Scene scan result
        "spine-data-ready"(data) {
            const self = this;
            if (!data || data.length === 0) {
                self._setStatus("No sp.Skeleton found in scene");
                return;
            }
            // For scene-based spines, we still show them in list but can't render in canvas
            // (they use .skel binary). Show info only.
            for (const d of data) {
                self._entries.push({
                    name: d.nodeName,
                    jsonPath: "",
                    atlasPath: "",
                    _sceneData: d,
                });
            }
            self._renderList();
            self._setStatus(`Found ${self._entries.length} Spine(s)`);
        },
        _setStatus(msg) {
            const self = this;
            const el = self.$["status"];
            if (el)
                el.textContent = msg;
        },
        async _handleDrop(uuids) {
            var _a;
            const self = this;
            let added = 0;
            for (const uuid of uuids) {
                try {
                    const info = await Editor.Message.request("asset-db", "query-asset-info", uuid);
                    if (!info || !info.file)
                        continue;
                    const filePath = info.file;
                    const ext = ((_a = filePath.split(".").pop()) === null || _a === void 0 ? void 0 : _a.toLowerCase()) || "";
                    const dir = (0, path_1.dirname)(filePath);
                    const baseName = filePath.replace(/\.[^.]+$/, "");
                    if (ext === "json") {
                        // Check if it's a spine json
                        const raw = (0, fs_1.readFileSync)(filePath, "utf-8");
                        const json = JSON.parse(raw);
                        if (!json.skeleton && !json.animations)
                            continue;
                        // Find matching .atlas
                        let atlasPath = baseName + ".atlas";
                        if (!(0, fs_1.existsSync)(atlasPath)) {
                            // Try same directory
                            const files = require("fs").readdirSync(dir);
                            const atlasFile = files.find((f) => f.endsWith(".atlas"));
                            if (atlasFile)
                                atlasPath = (0, path_1.join)(dir, atlasFile);
                        }
                        if ((0, fs_1.existsSync)(atlasPath)) {
                            self._entries.push({
                                name: info.name || baseName.split(/[/\\]/).pop(),
                                jsonPath: filePath,
                                atlasPath,
                                assetUrl: info.url,
                            });
                            added++;
                        }
                        else {
                            self._setStatus(`Found spine JSON but no .atlas file nearby`);
                        }
                    }
                    else if (ext === "skel") {
                        // Binary spine - find atlas in same directory
                        const dir = (0, path_1.dirname)(filePath);
                        let atlasPath = baseName + ".atlas";
                        if (!(0, fs_1.existsSync)(atlasPath)) {
                            const files = require("fs").readdirSync(dir);
                            const atlasFile = files.find((f) => f.endsWith(".atlas"));
                            if (atlasFile)
                                atlasPath = (0, path_1.join)(dir, atlasFile);
                        }
                        if ((0, fs_1.existsSync)(atlasPath)) {
                            self._entries.push({
                                name: info.name || baseName.split(/[/\\]/).pop(),
                                jsonPath: filePath,
                                atlasPath,
                                assetUrl: info.url,
                            });
                            added++;
                        }
                        else {
                            self._setStatus(`Found .skel but no .atlas file nearby`);
                        }
                    }
                }
                catch (e) {
                    console.warn("[spine-viewer] drop error:", e);
                }
            }
            if (added > 0) {
                self._renderList();
                self._setStatus(`${self._entries.length} Spine(s) loaded`);
            }
        },
        _renderList() {
            const self = this;
            const list = self.$["spine-list"];
            if (!list)
                return;
            // Keep drop zone, clear rest
            const dropZone = self.$["drop-zone"];
            list.innerHTML = "";
            if (dropZone)
                list.appendChild(dropZone);
            for (let i = 0; i < self._entries.length; i++) {
                const entry = self._entries[i];
                const item = document.createElement("div");
                item.className = "spine-item";
                const icon = entry._isBinary ? "📦" : entry._sceneData ? "🎮" : "📄";
                item.innerHTML = `
                    <div class="node-name">${icon} ${entry.name}</div>
                    <div class="data-name">${entry.assetUrl || entry.jsonPath.split(/[/\\]/).slice(-2).join("/")}</div>
                `;
                item.addEventListener("click", (e) => {
                    e.stopPropagation();
                    list.querySelectorAll(".spine-item").forEach((el) => el.classList.remove("active"));
                    item.classList.add("active");
                    self._selectEntry(i);
                });
                item.addEventListener("contextmenu", (e) => {
                    e.preventDefault();
                    self._entries.splice(i, 1);
                    self._renderList();
                });
                list.appendChild(item);
            }
            // Click on list background (not on an item) = deselect
            if (!list._deselBound) {
                list.addEventListener("click", (e) => {
                    if (e.target.closest(".spine-item"))
                        return;
                    list.querySelectorAll(".spine-item").forEach((el) => el.classList.remove("active"));
                    self._stopRender();
                });
                list._deselBound = true;
            }
        },
        _stopRender() {
            const self = this;
            if (self._animFrameId) {
                cancelAnimationFrame(self._animFrameId);
                self._animFrameId = null;
            }
            self._currentState = null;
            self._currentSkeleton = null;
            // Clear canvas
            const gl = self._glCtx;
            if (gl) {
                gl.clearColor(0, 0, 0, 1);
                gl.clear(gl.COLOR_BUFFER_BIT);
            }
            // Clear detail panels
            const animTags = self.$["anim-tags"];
            const skinTags = self.$["skin-tags"];
            const trackInfo = self.$["track-info"];
            const statsEl = self.$["canvas-stats"];
            if (animTags)
                animTags.innerHTML = "";
            if (skinTags)
                skinTags.innerHTML = "";
            if (trackInfo)
                trackInfo.textContent = "";
            if (statsEl)
                statsEl.textContent = "";
            self._setStatus("No selection");
        },
        _selectEntry(index) {
            const self = this;
            const entry = self._entries[index];
            if (!entry)
                return;
            // If scene-based, show animations from scene data
            if (entry._sceneData) {
                self._showAnimList(entry._sceneData.animations || [], entry._sceneData.skins || []);
                self._setStatus(`Scene node: ${entry.name} (use Scan Scene for playback)`);
                return;
            }
            // Load and render (works for both .json and .skel)
            if (entry.atlasPath && (0, fs_1.existsSync)(entry.atlasPath)) {
                self._loadAndRender(entry);
            }
            else {
                self._setStatus(`No .atlas file found for ${entry.name}`);
            }
        },
        _loadBinaryInfo(entry) {
            const self = this;
            // Binary .skel can be rendered with SkeletonBinary
            self._loadAndRender(entry);
        },
        _showAnimList(animations, skins) {
            const self = this;
            const animTags = self.$["anim-tags"];
            const skinTags = self.$["skin-tags"];
            if (animTags) {
                animTags.innerHTML = animations.map((a) => `<span class="tag" data-anim="${a}">${a}</span>`).join("") || '<span style="color:#666">N/A</span>';
            }
            if (skinTags) {
                skinTags.innerHTML = skins.map((s) => `<span class="tag" data-skin="${s}">${s}</span>`).join("") || '<span style="color:#666">N/A</span>';
            }
        },
        _loadAndRender(entry) {
            const self = this;
            // Stop previous render loop
            if (self._animFrameId) {
                cancelAnimationFrame(self._animFrameId);
                self._animFrameId = null;
            }
            const canvas = self.$["spine-canvas"];
            if (!canvas)
                return;
            // Resize canvas to container
            const container = canvas.parentElement;
            canvas.width = container.clientWidth || 400;
            canvas.height = container.clientHeight || 350;
            // Replace canvas to get a fresh WebGL context (avoids context lost issues)
            const newCanvas = document.createElement("canvas");
            newCanvas.id = "spine-canvas";
            newCanvas.width = canvas.width;
            newCanvas.height = canvas.height;
            newCanvas.style.width = "100%";
            newCanvas.style.height = "100%";
            canvas.parentElement.replaceChild(newCanvas, canvas);
            self.$["spine-canvas"] = newCanvas;
            try {
                // Load spine data from files
                // Only load the primary atlas (same name as skel/json) — merging other atlases
                // in the same directory causes region name collisions and wrong UV/offset
                const atlasDir = (0, path_1.dirname)(entry.atlasPath);
                const atlasRaw = (0, fs_1.readFileSync)(entry.atlasPath, "utf-8");
                // We need a ManagedWebGLRenderingContext for GLTexture
                const mvpContext = new spine.webgl.ManagedWebGLRenderingContext(newCanvas);
                const glCtx = mvpContext.gl;
                self._glCtx = glCtx;
                // Pre-load all atlas page images synchronously as base64
                // Atlas format: page name appears after a blank line (or at start), followed by size: line
                const loadedImages = {};
                const atlasLines = atlasRaw.split(/\r?\n/);
                let expectPage = true;
                for (let i = 0; i < atlasLines.length; i++) {
                    const line = atlasLines[i].trim();
                    if (line.length === 0) {
                        expectPage = true;
                        continue;
                    }
                    if (expectPage && !line.includes(":")) {
                        // This is a page name (texture filename)
                        expectPage = false;
                        const imgPath = (0, path_1.join)(atlasDir, line);
                        if ((0, fs_1.existsSync)(imgPath)) {
                            const buf = (0, fs_1.readFileSync)(imgPath);
                            const ext2 = line.toLowerCase().endsWith(".png") ? "png" : "jpeg";
                            const dataUrl = `data:image/${ext2};base64,${buf.toString("base64")}`;
                            const img = new Image();
                            img.src = dataUrl;
                            loadedImages[line] = img;
                        }
                        else {
                            console.warn("[spine-viewer] atlas page not found:", imgPath);
                        }
                    }
                    else {
                        expectPage = false;
                    }
                }
                // Wait for images to decode then continue
                const imageNames = Object.keys(loadedImages);
                const waitForImages = imageNames.map(name => {
                    const img = loadedImages[name];
                    if (img.complete)
                        return Promise.resolve();
                    return new Promise(res => { img.onload = () => res(); img.onerror = () => res(); });
                });
                Promise.all(waitForImages).then(() => {
                    self._renderSpine(entry, atlasRaw, atlasDir, loadedImages, newCanvas, mvpContext, glCtx);
                });
            }
            catch (e) {
                console.error("[spine-viewer] render error:", e);
                self._setStatus(`Error: ${e.message || e}`);
            }
        },
        _renderSpine(entry, atlasRaw, atlasDir, loadedImages, canvas, mvpContext, glCtx) {
            const self = this;
            try {
                const atlas = new spine.TextureAtlas(atlasRaw, (path) => {
                    const img = loadedImages[path];
                    if (!img) {
                        console.warn("[spine-viewer] missing texture:", path);
                        // Return a dummy texture
                        return new spine.webgl.GLTexture(mvpContext, document.createElement("img"));
                    }
                    return new spine.webgl.GLTexture(mvpContext, img);
                });
                // Patch findRegion with fuzzy fallback
                // Problem: skel references like "Symbol_10/Add/FireSpark03" but atlas has "Symbol_10/Add/FireSpark_03"
                // Build a normalized lookup map for fuzzy matching
                const _regionMap = new Map(); // normalized -> region
                for (const region of atlas.regions) {
                    _regionMap.set(region.name, region);
                }
                // Normalized key: lowercase, underscores removed
                const _fuzzyMap = new Map();
                for (const region of atlas.regions) {
                    _fuzzyMap.set(region.name.toLowerCase().replace(/_/g, ""), region);
                }
                const _origFindRegion = atlas.findRegion.bind(atlas);
                atlas.findRegion = (name) => {
                    // 1. Exact match
                    let r = _regionMap.get(name);
                    if (r)
                        return r;
                    // 2. Fuzzy: ignore underscores + case
                    const key = name.toLowerCase().replace(/_/g, "");
                    r = _fuzzyMap.get(key);
                    if (r)
                        return r;
                    // 3. Basename only (strip path prefix)
                    const base = name.replace(/^.*[/\\]/, "");
                    r = _regionMap.get(base);
                    if (r)
                        return r;
                    // 4. Basename fuzzy
                    const baseKey = base.toLowerCase().replace(/_/g, "");
                    r = _fuzzyMap.get(baseKey);
                    return r || null;
                };
                const atlasLoader = new spine.AtlasAttachmentLoader(atlas);
                // Detect binary vs json
                const isBinary = entry.jsonPath.toLowerCase().endsWith(".skel");
                let skeletonData;
                try {
                    if (isBinary) {
                        const skelBinary = new spine.SkeletonBinary(atlasLoader);
                        const buffer = (0, fs_1.readFileSync)(entry.jsonPath);
                        skeletonData = skelBinary.readSkeletonData(new Uint8Array(buffer));
                    }
                    else {
                        const jsonRaw = (0, fs_1.readFileSync)(entry.jsonPath, "utf-8");
                        const skeletonJson = new spine.SkeletonJson(atlasLoader);
                        skeletonData = skeletonJson.readSkeletonData(JSON.parse(jsonRaw));
                    }
                }
                catch (loadErr) {
                    console.warn("[spine-viewer] cannot load skeleton (atlas mismatch):", loadErr.message);
                    self._setStatus(`⚠️ ${entry.name}: atlas/skel mismatch, cannot render`);
                    return;
                }
                // Show animations and skins
                const animations = skeletonData.animations.map((a) => a.name);
                const skins = skeletonData.skins.map((s) => s.name);
                self._showAnimList(animations, skins);
                // Create skeleton and animation state
                const skeleton = new spine.Skeleton(skeletonData);
                skeleton.setToSetupPose();
                const stateData = new spine.AnimationStateData(skeletonData);
                stateData.defaultMix = 0.2;
                const state = new spine.AnimationState(stateData);
                if (animations.length > 0) {
                    state.setAnimation(0, animations[0], true);
                }
                // Fit skeleton in viewport
                skeleton.updateWorldTransform();
                const offset = new spine.Vector2();
                const size = new spine.Vector2();
                skeleton.getBounds(offset, size, []);
                // Fallback if bounds are invalid
                if (size.x <= 0 || size.y <= 0 || !isFinite(size.x) || !isFinite(size.y)) {
                    // Try setup pose bounds
                    skeleton.setToSetupPose();
                    skeleton.updateWorldTransform();
                    skeleton.getBounds(offset, size, []);
                }
                if (size.x <= 0 || size.y <= 0 || !isFinite(size.x) || !isFinite(size.y)) {
                    // Use skeleton dimensions or a default
                    size.x = skeletonData.width || 500;
                    size.y = skeletonData.height || 500;
                    offset.x = -size.x / 2;
                    offset.y = -size.y / 2;
                }
                // Renderer
                const shader = spine.webgl.Shader.newTwoColoredTextured(glCtx);
                const batcher = new spine.webgl.PolygonBatcher(glCtx);
                const renderer = new spine.webgl.SkeletonRenderer(glCtx);
                const shapes = new spine.webgl.ShapeRenderer(glCtx);
                const mvp = new spine.webgl.Matrix4();
                // Store for controls
                self._currentState = state;
                self._currentSkeleton = skeleton;
                self._speed = 1;
                // Zoom/pan state
                const viewState = { zoom: 1, panX: 0, panY: 0, dragging: false, lastX: 0, lastY: 0 };
                // Base scale to fit skeleton
                const baseScaleX = size.x > 0 ? (canvas.width * 0.8) / size.x : 1;
                const baseScaleY = size.y > 0 ? (canvas.height * 0.8) / size.y : 1;
                const baseScale = Math.min(baseScaleX, baseScaleY);
                const baseCenterX = offset.x + size.x / 2;
                const baseCenterY = offset.y + size.y / 2;
                canvas.addEventListener("wheel", (e) => {
                    e.preventDefault();
                    const factor = e.deltaY > 0 ? 0.9 : 1.1;
                    viewState.zoom *= factor;
                    viewState.zoom = Math.max(0.1, Math.min(10, viewState.zoom));
                });
                canvas.addEventListener("mousedown", (e) => {
                    viewState.dragging = true;
                    viewState.lastX = e.clientX;
                    viewState.lastY = e.clientY;
                });
                canvas.addEventListener("mousemove", (e) => {
                    if (!viewState.dragging)
                        return;
                    const dx = e.clientX - viewState.lastX;
                    const dy = e.clientY - viewState.lastY;
                    // Convert pixel delta to world units
                    const curScale = baseScale * viewState.zoom;
                    viewState.panX -= dx / curScale;
                    viewState.panY += dy / curScale; // Y is flipped
                    viewState.lastX = e.clientX;
                    viewState.lastY = e.clientY;
                });
                canvas.addEventListener("mouseup", () => { viewState.dragging = false; });
                canvas.addEventListener("mouseleave", () => { viewState.dragging = false; });
                // Bind animation tag clicks
                // Left click = track 0 (replace), Ctrl+click = add to next track (layer)
                let _nextTrack = 0;
                const animTags = self.$["anim-tags"];
                if (animTags) {
                    animTags.querySelectorAll(".tag").forEach((tag) => {
                        tag.addEventListener("click", ((e) => {
                            var _a, _b;
                            const anim = tag.dataset.anim;
                            const loop = (_b = (_a = self.$["chk-loop"]) === null || _a === void 0 ? void 0 : _a.checked) !== null && _b !== void 0 ? _b : true;
                            if (e.ctrlKey || e.metaKey) {
                                // Add to next track
                                _nextTrack++;
                                state.setAnimation(_nextTrack, anim, loop);
                                tag.classList.add("active-tag");
                                tag.dataset.track = String(_nextTrack);
                            }
                            else {
                                // Clear all tracks, play on track 0
                                for (let t = _nextTrack; t >= 0; t--)
                                    state.clearTrack(t);
                                _nextTrack = 0;
                                skeleton.setToSetupPose();
                                state.setAnimation(0, anim, loop);
                                animTags.querySelectorAll(".tag").forEach((t) => {
                                    t.classList.remove("active-tag");
                                    delete t.dataset.track;
                                });
                                tag.classList.add("active-tag");
                            }
                        }));
                        // Right click to remove from its track
                        tag.addEventListener("contextmenu", ((e) => {
                            e.preventDefault();
                            const trackStr = tag.dataset.track;
                            if (trackStr != null) {
                                state.clearTrack(parseInt(trackStr));
                                tag.classList.remove("active-tag");
                                delete tag.dataset.track;
                            }
                        }));
                    });
                }
                // Bind skin tag clicks
                const skinTags = self.$["skin-tags"];
                if (skinTags) {
                    skinTags.querySelectorAll(".tag").forEach((tag) => {
                        tag.addEventListener("click", () => {
                            const skinName = tag.dataset.skin;
                            skeleton.setSkinByName(skinName);
                            skeleton.setSlotsToSetupPose();
                            skinTags.querySelectorAll(".tag").forEach((t) => t.classList.remove("active-tag"));
                            tag.classList.add("active-tag");
                        });
                    });
                }
                // Render loop
                let lastTime = Date.now();
                let _frameCount = 0;
                const _trackInfoEl = self.$["track-info"];
                const _statsEl = self.$["canvas-stats"];
                function render() {
                    var _a, _b, _c, _d, _f, _g, _h, _j, _k;
                    const now = Date.now();
                    const delta = (now - lastTime) / 1000 * self._speed;
                    lastTime = now;
                    state.update(delta);
                    state.apply(skeleton);
                    skeleton.updateWorldTransform();
                    // Update stats every 15 frames
                    if (++_frameCount % 15 === 0) {
                        let tris = 0, meshCount = 0, visibleSlots = 0;
                        for (const slot of skeleton.drawOrder) {
                            const att = slot.getAttachment();
                            if (!att)
                                continue;
                            visibleSlots++;
                            if (att.triangles) {
                                tris += att.triangles.length / 3;
                                meshCount++;
                            }
                            else if (att.region)
                                tris += 2;
                        }
                        const dc = batcher.drawCalls;
                        const cur = state.getCurrent(0);
                        const animName = ((_a = cur === null || cur === void 0 ? void 0 : cur.animation) === null || _a === void 0 ? void 0 : _a.name) || "(none)";
                        const constraints = (((_b = skeletonData.ikConstraints) === null || _b === void 0 ? void 0 : _b.length) || 0) + (((_c = skeletonData.transformConstraints) === null || _c === void 0 ? void 0 : _c.length) || 0) + (((_d = skeletonData.pathConstraints) === null || _d === void 0 ? void 0 : _d.length) || 0);
                        if (_statsEl)
                            _statsEl.textContent = `${animName}\n▲ ${tris}  DC: ${dc}  B: ${skeleton.bones.length}\nSlot: ${visibleSlots}/${skeleton.slots.length}  Mesh: ${meshCount}  C: ${constraints}`;
                        // Track info panel
                        if (_trackInfoEl) {
                            const lines = [];
                            for (let t = 0; t < 10; t++) {
                                const c = state.getCurrent(t);
                                if (!c)
                                    continue;
                                const name = c.animation ? c.animation.name : "?";
                                const time = (_g = (_f = c.trackTime) === null || _f === void 0 ? void 0 : _f.toFixed(1)) !== null && _g !== void 0 ? _g : "0";
                                const dur = (_k = (_j = (_h = c.animation) === null || _h === void 0 ? void 0 : _h.duration) === null || _j === void 0 ? void 0 : _j.toFixed(1)) !== null && _k !== void 0 ? _k : "?";
                                lines.push(`T${t}: ${name} [${time}/${dur}s]${c.loop ? " ↻" : ""}`);
                            }
                            _trackInfoEl.textContent = lines.length ? lines.join("\n") : "(none)";
                        }
                    }
                    // Setup viewport
                    const w = canvas.width;
                    const h = canvas.height;
                    (glCtx).viewport(0, 0, w, h);
                    (glCtx).clearColor(0.1, 0.1, 0.1, 1);
                    (glCtx).clear((glCtx).COLOR_BUFFER_BIT);
                    (glCtx).enable((glCtx).BLEND);
                    (glCtx).blendFunc((glCtx).SRC_ALPHA, (glCtx).ONE_MINUS_SRC_ALPHA);
                    // Compute MVP with zoom/pan
                    const centerX = baseCenterX + viewState.panX;
                    const centerY = baseCenterY + viewState.panY;
                    const scale = baseScale * viewState.zoom;
                    mvp.ortho2d(centerX - w / 2 / scale, centerY - h / 2 / scale, w / scale, h / scale);
                    shader.bind();
                    shader.setUniformi(spine.webgl.Shader.SAMPLER, 0);
                    shader.setUniform4x4f(spine.webgl.Shader.MVP_MATRIX, mvp.values);
                    batcher.begin(shader);
                    try {
                        renderer.draw(batcher, skeleton);
                    }
                    catch (_e) { /* skip frame */ }
                    batcher.end();
                    shader.unbind();
                    self._animFrameId = requestAnimationFrame(render);
                }
                // Delay first frame to let textures fully upload to GPU
                setTimeout(() => {
                    self._animFrameId = requestAnimationFrame(render);
                }, 500);
                self._setStatus(`Loaded: ${entry.name} (${animations.length} anims, ${skins.length} skins)`);
            }
            catch (e) {
                console.error("[spine-viewer] render error:", e);
                self._setStatus(`Error: ${e.message || e}`);
            }
        },
    },
    ready() {
        const self = this;
        self._entries = [];
        self._animFrameId = null;
        self._currentState = null;
        self._currentSkeleton = null;
        self._speed = 1;
        // Refresh button
        const btn = self.$["btn-refresh"];
        if (btn) {
            btn.addEventListener("click", () => {
                self._entries = [];
                self._renderList();
                self._setStatus("Scanning scene...");
                Editor.Message.send(package_json_1.default.name, "query-spine-in-scene");
            });
        }
        // Speed slider
        const rng = self.$["rng-speed"];
        const speedVal = self.$["speed-val"];
        if (rng) {
            rng.addEventListener("input", () => {
                self._speed = parseFloat(rng.value);
                if (speedVal)
                    speedVal.textContent = `${self._speed.toFixed(1)}x`;
            });
        }
        // Drop zone
        const dropZone = self.$["drop-zone"];
        if (dropZone) {
            dropZone.addEventListener("dragover", (e) => {
                e.preventDefault();
                e.stopPropagation();
                dropZone.classList.add("drag-over");
            });
            dropZone.addEventListener("dragleave", (e) => {
                e.preventDefault();
                dropZone.classList.remove("drag-over");
            });
            dropZone.addEventListener("drop", (e) => {
                var _a, _b;
                e.preventDefault();
                e.stopPropagation();
                dropZone.classList.remove("drag-over");
                const types = ((_a = e.dataTransfer) === null || _a === void 0 ? void 0 : _a.types) || [];
                console.log("[spine-viewer] drop types:", types);
                let uuids = [];
                for (const t of types) {
                    if (uuids.length > 0)
                        break;
                    const raw = ((_b = e.dataTransfer) === null || _b === void 0 ? void 0 : _b.getData(t)) || "";
                    if (!raw)
                        continue;
                    console.log("[spine-viewer] type:", t, "data:", raw.substring(0, 200));
                    try {
                        const parsed = JSON.parse(raw);
                        if (Array.isArray(parsed)) {
                            const extracted = parsed.map((item) => typeof item === "string" ? item : item.uuid || item.value || "").filter((s) => s.length > 8);
                            if (extracted.length > 0) {
                                uuids = extracted;
                                break;
                            }
                        }
                        else if (typeof parsed === "object" && parsed.uuid) {
                            uuids = [parsed.uuid];
                            break;
                        }
                    }
                    catch ( /* not JSON */_c) { /* not JSON */ }
                    if (raw.match(/^[0-9a-f-]{20,}$/i)) {
                        uuids = [raw];
                        break;
                    }
                }
                if (uuids.length > 0) {
                    self._handleDrop(uuids);
                }
                else {
                    self._setStatus("No UUID found in drop data. Check Console.");
                }
            });
        }
    },
    beforeClose() {
        const self = this;
        if (self._animFrameId) {
            cancelAnimationFrame(self._animFrameId);
        }
    },
    close() { },
});
