"""Attach gameplay and bind existing art using Cocos editor APIs only."""
import json
from pathlib import Path
from cocos_mcp_client import call
from build_visual_scene import ROOT, state, prop


def main():
    assert Path(call('project_get_project_info')['data']['path']).resolve() == ROOT
    assert call('scene_get_current_scene')['data']['uuid'] == state['sceneUuid']
    call('project_refresh_assets', {'folder': 'db://assets'})
    script = ROOT / 'assets/Game/Script/SlotGameController.ts.meta'
    guid = json.loads(script.read_text(encoding='utf-8'))['uuid'].replace('-', '')
    alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
    cid = guid[:5] + ''.join(alphabet[int(guid[i:i+3], 16) >> 6] +
                            alphabet[int(guid[i:i+3], 16) & 63] for i in range(5, 32, 3))
    node = state['nodes']['game']
    components = call('component_get_components', {'nodeUuid': node})['data']['components']
    if not any(component['type'] == cid for component in components):
        call('component_add_component', {'nodeUuid': node, 'componentType': cid})
    for field, key in [('battleRoot', 'battle'), ('playerHealthNode', 'playerHealthBar'),
                       ('opponentHealthNode', 'opponentHealthBar'), ('wheelEffectsRoot', 'wheelFx'),
                       ('foregroundEffectsRoot', 'foregroundFx'), ('gameBarRoot', 'gameBar')]:
        prop(node, cid, field, 'node', state['nodes'][key])
    for i in range(1, 4):
        prop(node, cid, f'reel{i}Root', 'node', state['nodes'][f'reel{i}'])
    for field, file in [('m1Frame', 'M1.png'), ('m2Frame', 'M2.png'), ('m3Frame', 'M3.png'),
                        ('symbol01Frame', 'Symbol01-slot.png'), ('symbol02Frame', 'Symbol02-slot.png'),
                        ('symbol03Frame', 'Symbol03-slot.png'), ('symbol04Frame', 'Symbol04-slot.png'),
                        ('symbol05Frame', 'Symbol05-slot.png'), ('wildFrame', 'Wild-symbol.png'),
                        ('scatterFrame', 'Scatter-symbol.png')]:
        asset = f'db://assets/Game/Texture/Symbol/{file}'
        prop(node, cid, field, 'spriteFrame', state['spriteFrames'][asset])
    call('scene_save_scene')
    print('SlotGameController attached: 3 reels, 6 node references, 10 SpriteFrames; scene saved.')


if __name__ == '__main__':
    main()
