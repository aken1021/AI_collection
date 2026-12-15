"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.unload = exports.load = exports.methods = void 0;
// @ts-ignore
const package_json_1 = __importDefault(require("../package.json"));
exports.methods = {
    openPanel() {
        Editor.Panel.open(package_json_1.default.name);
    },
    async querySpineInScene() {
        const result = await Editor.Message.request("scene", "execute-scene-script", {
            name: package_json_1.default.name,
            method: "queryAllSpine",
            args: [],
        });
        // Forward result to panel
        Editor.Message.send(package_json_1.default.name, "spine-data-ready", result);
    },
};
function load() { }
exports.load = load;
function unload() { }
exports.unload = unload;
