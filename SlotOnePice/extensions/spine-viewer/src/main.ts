// @ts-ignore
import packageJSON from '../package.json';

export const methods: { [key: string]: (...any: any) => any } = {
    openPanel() {
        Editor.Panel.open(packageJSON.name);
    },
    async querySpineInScene() {
        const result = await Editor.Message.request("scene", "execute-scene-script", {
            name: packageJSON.name,
            method: "queryAllSpine",
            args: [],
        });
        // Forward result to panel
        Editor.Message.send(packageJSON.name, "spine-data-ready", result);
    },
};

export function load() {}
export function unload() {}
