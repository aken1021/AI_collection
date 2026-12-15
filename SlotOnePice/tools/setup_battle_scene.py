"""Place the two looping Spine fighters through Cocos editor APIs."""
import json
from pathlib import Path
from cocos_mcp_client import call
from build_visual_scene import create, prop, persist, state, ROOT


def ensure_idle_controller():
    node = state['nodes']['battle']
    script = ROOT / 'assets/Game/Script/BattleIdleController.ts.meta'
    guid = json.loads(script.read_text(encoding='utf-8'))['uuid'].replace('-', '')
    alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    cid = guid[:5] + ''.join(alphabet[int(guid[i:i+3], 16) >> 6] +
                            alphabet[int(guid[i:i+3], 16) & 63]
                            for i in range(5, 32, 3))
    components = call('component_get_components', {'nodeUuid': node})['data']['components']
    if not any(component['type'] == cid for component in components):
        call('component_add_component', {'nodeUuid': node, 'componentType': cid})


def main():
    project = call('project_get_project_info')['data']
    assert Path(project['path']).resolve() == ROOT
    assert call('scene_get_current_scene')['data']['uuid'] == state['sceneUuid']
    for key, anchor, name, x in [
        ('symbol05Spine', 'player', 'Symbol05', -135),
        ('m1Spine', 'opponent', 'M1', 130),
    ]:
        call('node_set_node_transform', {
            'uuid': state['nodes'][anchor], 'position': {'x': x, 'y': -128, 'z': 0},
        })
        node = create(key, name + '_BattleSpine', state['nodes'][anchor],
                      ['sp.Skeleton'], (0, 0), (280, 280))
        asset = call('project_get_asset_details', {
            'assetPath': f'db://assets/Game/Spine/Battle/{name}/{name}.json',
        })['data']
        assert asset['type'] == 'sp.SkeletonData', asset
        prop(node, 'sp.Skeleton', 'skeletonData', 'asset', asset['uuid'])
        prop(node, 'sp.Skeleton', 'premultipliedAlpha', 'boolean', False)
        prop(node, 'sp.Skeleton', '_defaultSkinIndex', 'number', 0)
        prop(node, 'sp.Skeleton', 'loop', 'boolean', True)
        # Use the editor animation selector to start playback and persist the default.
        # Reimporting SkeletonData clears its previous animation selection.
        prop(node, 'sp.Skeleton', '_animationIndex', 'number', 1)
        prop(node, 'sp.Skeleton', 'timeScale', 'number', 1)
        print(f'{name}: {node}, battle_idle, loop=true', flush=True)
    ensure_idle_controller()
    call('scene_save_scene')
    state['battleComplete'] = True
    persist()
    print('Battle scene saved.', flush=True)


if __name__ == '__main__':
    main()
