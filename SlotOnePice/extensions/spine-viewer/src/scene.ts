// Scene script - runs in scene worker, has access to cc engine
import { join } from "path";
module.paths.push(join(Editor.App.path, "node_modules"));

export function load() {}
export function unload() {}

export const methods = {
    /**
     * Query all sp.Skeleton components in the current scene.
     * Returns array of { nodePath, nodeName, nodeUuid, skeletonDataName, animations, skins, defaultAnimation, defaultSkin }
     */
    queryAllSpine() {
        const { director } = require("cc");
        const scene = director.getScene();
        if (!scene) return [];

        const results: any[] = [];

        function getNodePath(node: any): string {
            const parts: string[] = [];
            let cur = node;
            while (cur && cur !== scene) {
                parts.unshift(cur.name);
                cur = cur.parent;
            }
            return parts.join("/");
        }

        function traverse(node: any) {
            // Check for sp.Skeleton component
            const skeleton = node.getComponent("sp.Skeleton");
            if (skeleton) {
                const data = skeleton.skeletonData;
                let animations: string[] = [];
                let skins: string[] = [];
                let skeletonDataName = "(none)";

                if (data && data.skeletonJson) {
                    skeletonDataName = data.name || "(unnamed)";
                    try {
                        const json = data.skeletonJson;
                        if (json.animations) {
                            animations = Object.keys(json.animations);
                        }
                        if (json.skins) {
                            if (Array.isArray(json.skins)) {
                                skins = json.skins.map((s: any) => s.name || "default");
                            } else {
                                skins = Object.keys(json.skins);
                            }
                        }
                    } catch (e) {
                        // fallback: try getRuntimeData
                    }
                }

                // Fallback: try runtime data if json parse didn't work
                if (animations.length === 0 && skeleton.skeletonData) {
                    try {
                        const rd = skeleton.skeletonData.getRuntimeData();
                        if (rd && rd.animations) {
                            animations = rd.animations.map((a: any) => a.name);
                        }
                        if (rd && rd.skins) {
                            skins = rd.skins.map((s: any) => s.name);
                        }
                    } catch (e) { /* ignore */ }
                }

                results.push({
                    nodePath: getNodePath(node),
                    nodeName: node.name,
                    nodeUuid: node.uuid,
                    skeletonDataName,
                    animations,
                    skins,
                    defaultAnimation: skeleton.animation || "",
                    defaultSkin: skeleton.defaultSkin || "default",
                    loop: skeleton.loop || false,
                    timeScale: skeleton.timeScale || 1,
                });
            }

            for (const child of node.children) {
                traverse(child);
            }
        }

        traverse(scene);
        return results;
    },

    /**
     * Play a specific animation on a spine node
     */
    playAnimation(args: { nodeUuid: string; animation: string; loop: boolean }) {
        const { director } = require("cc");
        const scene = director.getScene();
        if (!scene) return false;

        const node = findNodeByUuid(scene, args.nodeUuid);
        if (!node) return false;

        const skeleton = node.getComponent("sp.Skeleton");
        if (!skeleton) return false;

        skeleton.animation = args.animation;
        skeleton.loop = args.loop;
        skeleton.setAnimation(0, args.animation, args.loop);
        return true;
    },

    /**
     * Set skin on a spine node
     */
    setSkin(args: { nodeUuid: string; skin: string }) {
        const { director } = require("cc");
        const scene = director.getScene();
        if (!scene) return false;

        const node = findNodeByUuid(scene, args.nodeUuid);
        if (!node) return false;

        const skeleton = node.getComponent("sp.Skeleton");
        if (!skeleton) return false;

        skeleton.setSkin(args.skin);
        return true;
    },

    /**
     * Set time scale on a spine node
     */
    setTimeScale(args: { nodeUuid: string; timeScale: number }) {
        const { director } = require("cc");
        const scene = director.getScene();
        if (!scene) return false;

        const node = findNodeByUuid(scene, args.nodeUuid);
        if (!node) return false;

        const skeleton = node.getComponent("sp.Skeleton");
        if (!skeleton) return false;

        skeleton.timeScale = args.timeScale;
        return true;
    },

    /**
     * Create a temporary preview node with sp.Skeleton, load the given skeleton data asset
     * Returns { nodeUuid } on success
     */
    createPreview(args: { skeletonDataUuid: string }) {
        const { director, Node, UITransform, assetManager } = require("cc");
        const sp = require("cc").sp;
        const scene = director.getScene();
        if (!scene) return { error: "no scene open" };

        // Clean up previous preview
        if (_previewNodeUuid) {
            const old = findNodeByUuid(scene, _previewNodeUuid);
            if (old) old.destroy();
            _previewNodeUuid = null;
        }

        return new Promise((resolve: any) => {
            assetManager.loadAny({ uuid: args.skeletonDataUuid }, (err: any, asset: any) => {
                if (err || !asset) {
                    resolve({ error: `Failed to load skeleton data: ${err?.message || "unknown"}` });
                    return;
                }

                const node = new Node("__SpineViewer_Preview__");
                scene.addChild(node);
                node.addComponent(UITransform);

                const skeleton = node.addComponent(sp.Skeleton);
                skeleton.skeletonData = asset;
                skeleton.premultipliedAlpha = false;

                _previewNodeUuid = node.uuid;

                // Get available animations and skins from runtime data
                let animations: string[] = [];
                let skins: string[] = [];
                try {
                    const rd = asset.getRuntimeData();
                    if (rd && rd.animations) animations = rd.animations.map((a: any) => a.name);
                    if (rd && rd.skins) skins = rd.skins.map((s: any) => s.name);
                } catch (e) { /* ignore */ }

                resolve({
                    nodeUuid: node.uuid,
                    animations,
                    skins,
                });
            });
        });
    },

    /**
     * Destroy the preview node
     */
    destroyPreview() {
        const { director } = require("cc");
        const scene = director.getScene();
        if (!scene || !_previewNodeUuid) return false;

        const node = findNodeByUuid(scene, _previewNodeUuid);
        if (node) node.destroy();
        _previewNodeUuid = null;
        return true;
    },
};

// Track preview node so we can clean it up
let _previewNodeUuid: string | null = null;

function findNodeByUuid(root: any, uuid: string): any {
    if (root.uuid === uuid) return root;
    for (const child of root.children) {
        const found = findNodeByUuid(child, uuid);
        if (found) return found;
    }
    return null;
}
