"""Author the static layout through Cocos MCP; never writes scene serialization."""
import json
from pathlib import Path
from cocos_mcp_client import call

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / 'tools/visual-scene-state.json'
SCENE_URL = 'db://assets/Game/Scene/Scene_Game_SlotOnePice.scene'
UI_LAYER = 33554432
state = json.loads(STATE.read_text(encoding='utf-8')) if STATE.exists() else {'nodes': {}}


def persist():
    STATE.write_text(json.dumps(state, indent=2) + '\n', encoding='utf-8')


def prop(node, component, name, kind, value):
    return call('component_set_component_property', {
        'nodeUuid': node, 'componentType': component,
        'property': name, 'propertyType': kind, 'value': value,
    })


def create(key, name, parent, components=None, position=None, size=None):
    if key in state['nodes']:
        return state['nodes'][key]
    result = call('node_create_node', {
        'name': name, 'parentUuid': parent,
        'components': components or ['cc.UITransform'],
    })
    data = result.get('data', {})
    node = data.get('uuid') or data.get('nodeUuid')
    if not node:
        raise RuntimeError(f'No node UUID: {result}')
    state['nodes'][key] = node
    persist()
    call('node_set_node_property', {'uuid': node, 'property': 'layer', 'value': UI_LAYER})
    if position is not None:
        call('node_set_node_transform', {'uuid': node, 'position': {
            'x': position[0], 'y': position[1], 'z': position[2] if len(position) > 2 else 0,
        }})
    if size is not None:
        prop(node, 'cc.UITransform', '_contentSize', 'size', {'width': size[0], 'height': size[1]})
    return node


def bootstrap():
    project = call('project_get_project_info')['data']
    assert Path(project['path']).resolve() == ROOT, project['path']
    if not state.get('sceneUuid'):
        target = ROOT / 'assets/Game/Scene/Scene_Game_SlotOnePice.scene'
        if target.exists():
            raise FileExistsError(target)
        assert not call('sceneAdvanced_query_scene_dirty')['data']['dirty']
        print(json.dumps(call('scene_create_scene', {
            'sceneName': 'Scene_Game_SlotOnePice', 'savePath': SCENE_URL,
        })), flush=True)
        call('scene_open_scene', {'scenePath': SCENE_URL})
        state['sceneUuid'] = call('scene_get_current_scene')['data']['uuid']
        persist()
    canvas = create('canvas', 'Canvas', state['sceneUuid'], ['cc.Canvas', 'cc.Widget'],
                    (360, 640), (720, 1280))
    for name, value in [('isAlignTop', True), ('isAlignBottom', True),
                        ('isAlignLeft', True), ('isAlignRight', True),
                        ('top', 0), ('bottom', 0), ('left', 0), ('right', 0), ('alignMode', 2)]:
        prop(canvas, 'cc.Widget', name, 'boolean' if isinstance(value, bool) else 'number', value)
    camera = create('camera', 'Camera', canvas, ['cc.Camera'], (0, 0, 1000))
    for name, value in [('projection', 0), ('orthoHeight', 640), ('near', 0),
                        ('far', 2000), ('visibility', UI_LAYER), ('clearFlags', 7)]:
        prop(camera, 'cc.Camera', name, 'number', value)
    prop(camera, 'cc.Camera', 'clearColor', 'color', {'r': 4, 'g': 22, 'b': 39, 'a': 255})
    prop(canvas, 'cc.Canvas', 'cameraComponent', 'component', camera)
    prop(canvas, 'cc.Canvas', 'alignCanvasWithScreen', 'boolean', True)
    call('scene_save_scene')
    state['bootstrapComplete'] = True
    persist()
    print('Canvas / Camera created and scene saved.', flush=True)


def sprite(key, name, parent, asset, size, position=(0, 0)):
    frames = state.setdefault('spriteFrames', {})
    if asset not in frames:
        details = call('project_get_asset_details', {'assetPath': asset})['data']
        frames[asset] = next(sub['uuid'] for sub in details['subAssets']
                             if sub['type'] == 'spriteFrame')
        persist()
    node = create(key, name, parent, ['cc.Sprite'], position)
    prop(node, 'cc.Sprite', 'spriteFrame', 'spriteFrame', frames[asset])
    prop(node, 'cc.Sprite', 'sizeMode', 'number', 0)
    prop(node, 'cc.Sprite', 'trim', 'boolean', False)
    prop(node, 'cc.UITransform', '_contentSize', 'size', {'width': size[0], 'height': size[1]})
    return node


def layout():
    assert state.get('bootstrapComplete')
    project = call('project_get_project_info')['data']
    assert Path(project['path']).resolve() == ROOT, project['path']
    assert call('scene_get_current_scene')['data']['uuid'] == state['sceneUuid']
    canvas = state['nodes']['canvas']
    root = create('root', 'root', canvas, size=(0, 0))
    game = create('game', 'Game', root, size=(720, 1280))
    sprite('background', 'SeaBackground', game,
           'db://assets/Game/Texture/Background/SeaBackground.png', (720, 1280))
    battle = create('battle', 'BattleRoot', game, position=(0, 395), size=(600, 270))
    create('player', 'PlayerAnchor', battle, position=(-165, -100), size=(240, 240))
    create('opponent', 'OpponentAnchor', battle, position=(165, -100), size=(240, 240))
    create('battleFx', 'BattleEffectsRoot', battle, size=(600, 270))
    print('Sea background and battle anchors created.', flush=True)

    wheel = create('wheel', 'WheelBlockRoot', game, position=(0, -132), size=(600, 760))
    sprite('reelBase', 'ReelBase', wheel,
           'db://assets/Game/Texture/Reel/ReelBase.png', (486, 648))
    mask = create('mask', 'ReelMask', wheel, ['cc.Mask'], size=(486, 648))
    prop(mask, 'cc.Mask', 'type', 'number', 0)
    columns = [
        ['M1.png', 'Symbol01-slot.png', 'Symbol03-slot.png', 'Wild-symbol.png'],
        ['M2.png', 'Symbol02-slot.png', 'Scatter-symbol.png', 'Symbol04-slot.png'],
        ['M3.png', 'Symbol05-slot.png', 'M1.png', 'M2.png'],
    ]
    for column, symbols in enumerate(columns, start=1):
        reel = create(f'reel{column}', f'Reel{column:02d}', mask,
                      position=((column - 2) * 162, 0), size=(162, 648))
        for row, asset in enumerate(symbols, start=1):
            key = f'cell{column}_{row}'
            cell = create(key, f'Cell{row:02d}', reel,
                          position=(0, 243 - (row - 1) * 162), size=(162, 162))
            sprite(key + '_symbol', 'Symbol', cell,
                   'db://assets/Game/Texture/Symbol/' + asset, (150, 150))
            sprite(key + '_frame', 'CellFrame', cell,
                   'db://assets/Game/Texture/Reel/ReelCellFrame.png', (162, 162))
        print(f'Reel {column}: 4 static symbol cells created.', flush=True)
    sprite('reelFrame', 'ReelFrame', wheel,
           'db://assets/Game/Texture/Reel/ReelFrame.png', (600, 760))
    create('wheelFx', 'WheelEffectsRoot', wheel, size=(600, 760))
    create('foregroundFx', 'ForegroundEffectsRoot', game, size=(720, 1280))
    create('gameBar', 'GameBarRoot', root, position=(0, -576), size=(720, 128))
    call('scene_save_scene')
    call('sceneView_focus_camera_on_nodes', {'uuids': [canvas]})
    state['layoutComplete'] = True
    persist()
    print('3 x 4 static layout saved; no game script components attached.', flush=True)


if __name__ == '__main__':
    import sys
    if len(sys.argv) > 1 and sys.argv[1] == 'layout':
        layout()
    else:
        bootstrap()
