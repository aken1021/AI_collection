"""Validate authored Spine geometry, loop seams and saved scene references."""
import json
import math
from pathlib import Path
from build_battle_spine import FIGHTER_DIRECTIONS, attack_pose

ROOT = Path(__file__).resolve().parents[1]


def sample(keys, time, field, default):
    for a, b in zip(keys, keys[1:]):
        if a['time'] <= time <= b['time']:
            t = (time - a['time']) / (b['time'] - a['time'])
            return a.get(field, default) * (1 - t) + b.get(field, default) * t
    return keys[-1].get(field, default) if keys else default


def validate(name, animation_name='battle_idle', duration=2.4):
    folder = ROOT / 'assets/Game/Spine/Battle' / name
    data = json.loads((folder / f'{name}.json').read_text(encoding='utf-8'))
    assert data['skeleton']['spine'].startswith('3.8.')
    attachments = data['skins'][0]['attachments']['fighter']
    mesh = attachments['fighter']
    animation = data['animations'][animation_name]['bones']
    if animation_name == 'defend_hit':
        assert data['animations'][animation_name]['slots']['fighter']['attachment'] == [
            {'time': 0, 'name': 'defense'}, {'time': 3, 'name': 'fighter'}]
        assert data['skins'][0]['attachments']['fighter']['defense']['path'] == 'defense'
        assert (folder / f'{name}-defense.png').exists()
    if animation_name in ('attack_punch', 'attack_slash', 'attack_kick'):
        attack_attachment = animation_name.removeprefix('attack_')
        assert data['animations'][animation_name]['slots']['fighter']['attachment'] == [
            {'time': 0, 'name': 'fighter'}, {'time': .18, 'name': attack_attachment},
            {'time': .72, 'name': 'fighter'}, {'time': 1.2, 'name': 'fighter'}]
        assert (folder / f'{name}-{attack_attachment}.png').exists()
        assert data['skins'][0]['attachments']['fighter'][attack_attachment]['path'] == attack_attachment
        direction = FIGHTER_DIRECTIONS[name]
        assert max(k['x'] * direction for k in animation['root']['translate']) >= 26
    if animation_name == 'hit_react':
        assert data['animations'][animation_name]['slots']['fighter']['attachment'] == [
            {'time': 0, 'name': 'hit'}, {'time': .76, 'name': 'fighter'}, {'time': 1.2, 'name': 'fighter'}]
        assert (folder / f'{name}-hit.png').exists()
        assert data['skins'][0]['attachments']['fighter']['hit']['path'] == 'hit'
        direction = FIGHTER_DIRECTIONS[name]
        assert min(k['x'] * direction for k in animation['root']['translate']) <= -18
    bones = data['bones']
    for bone_name, tracks in animation.items():
        assert 'scale' not in tracks and 'shear' not in tracks, 'Keep the original size'
        for keys in tracks.values():
            assert keys[0]['time'] == 0 and keys[-1]['time'] == duration
            if bone_name != 'sword' or animation_name == 'battle_idle':
                assert {k: v for k, v in keys[0].items() if k != 'time'} == {
                    k: v for k, v in keys[-1].items() if k != 'time'}
    by_pose = {}
    for pose, attachment in attachments.items():
        influences = []
        it = iter(attachment['vertices'])
        while True:
            count = next(it, None)
            if count is None:
                break
            vertex = [tuple(next(it) for _ in range(4)) for _ in range(count)]
            assert abs(sum(w for _, _, _, w in vertex) - 1) < 1e-6
            assert all(0 <= b < len(bones) and w > 0 for b, _, _, w in vertex)
            influences.append(vertex)
        assert len(influences) == len(attachment['uvs']) // 2
        assert all(0 <= i < len(influences) for i in attachment['triangles'])
        by_pose[pose] = influences
    if name == 'M2':
        weapon = data['skins'][0]['attachments']['katana']['katana']
        assert weapon['type'] == 'mesh' and weapon['path'] == 'katana'
        assert len(weapon['vertices']) == len(weapon['uvs']), 'The whole katana uses one rigid bone'
        assert all('deform' not in clip for clip in data['animations'].values()), 'Never bend the sword during playback'
        assert len([slot for slot in data['slots'] if slot['name'] == 'katana']) == 1
        assert all(bone.get('scaleX', 1) == bone.get('scaleY', 1) == 1 for bone in bones)
    max_motion = 0
    max_fire_motion = 0
    fire_indexes = {i for i, bone in enumerate(bones) if bone['name'].startswith('flame_')}
    if name == 'M3':
        assert len(fire_indexes) == 3
        for pose, influences in by_pose.items():
            assert sum(any(b in fire_indexes for b, _, _, _ in vertex) for vertex in influences) > 20, pose
        assert all(bones[i]['parent'] == 'raised_leg' for i in fire_indexes)
    rest_vertices = None
    # Sample every flame key; the faster burn needs finer checks than breathing.
    sample_step = .03 if name == 'M3' else .1
    last_frame = round(duration / sample_step)
    for frame in range(last_frame + 1):
        time = round(frame * sample_step, 6)
        pose = 'fighter'
        for key in data['animations'][animation_name]['slots']['fighter']['attachment']:
            if key['time'] <= time:
                pose = key['name']
        influences = by_pose[pose]
        if fire_indexes:
            for vertex in influences:
                dx = dy = 0
                for bone, _, _, weight in vertex:
                    if bone in fire_indexes:
                        keys = animation[bones[bone]['name']]['translate']
                        dx += weight * sample(keys, time, 'x', 0)
                        dy += weight * sample(keys, time, 'y', 0)
                max_fire_motion = max(max_fire_motion, math.hypot(dx, dy))
        matrices, indexes = [], {}
        for index, bone in enumerate(bones):
            tracks = animation.get(bone['name'], {})
            angle = math.radians(bone.get('rotation', 0) + sample(tracks.get('rotate', []), time, 'angle', 0))
            sx = sample(tracks.get('scale', []), time, 'x', 1)
            sy = sample(tracks.get('scale', []), time, 'y', 1)
            x = bone.get('x', 0) + sample(tracks.get('translate', []), time, 'x', 0)
            y = bone.get('y', 0) + sample(tracks.get('translate', []), time, 'y', 0)
            a, b, c, d = math.cos(angle) * sx, -math.sin(angle) * sy, math.sin(angle) * sx, math.cos(angle) * sy
            if 'parent' in bone:
                pa, pb, pc, pd, px, py = matrices[indexes[bone['parent']]]
                a, b, c, d, x, y = (pa*a+pb*c, pa*b+pb*d, pc*a+pd*c, pc*b+pd*d,
                                      pa*x+pb*y+px, pc*x+pd*y+py)
            matrices.append((a, b, c, d, x, y))
            indexes[bone['name']] = index
        if name == 'M2':
            a, b, c, d, _, _ = matrices[indexes['sword']]
            assert abs(a*a + c*c - 1) < 1e-6 and abs(b*b + d*d - 1) < 1e-6
            assert abs(a*d - b*c - 1) < 1e-6, 'Never mirror or shear the blade'
            if animation_name == 'attack_slash' and .3 <= time <= .6:
                # The reference's convex cutting edge faces down during a left slash;
                # its tip curves slightly up, rather than reversing the blade.
                assert a * 10.68 + b * 107.156 < 0
                assert c * 10.68 + d * 107.156 > 0
        points = []
        for vertex in influences:
            px = py = 0
            for bone, x, y, weight in vertex:
                a, b, c, d, tx, ty = matrices[bone]
                px += (a*x + b*y + tx) * weight
                py += (c*x + d*y + ty) * weight
            points.append((px, py))
        if rest_vertices is None:
            rest_vertices = points
        max_motion = max(max_motion, max(math.dist(a, b) for a, b in zip(points, rest_vertices)))
        for i in range(0, len(mesh['triangles']), 3):
            p, q, r = [points[j] for j in mesh['triangles'][i:i+3]]
            assert (q[0]-p[0])*(r[1]-p[1]) - (q[1]-p[1])*(r[0]-p[0]) > 0, (name, frame, i)
        if frame == last_frame:
            assert max(math.dist(a, b) for a, b in zip(points, rest_vertices)) < 1e-4
    assert max_motion > .5, 'Animation must visibly deform the mesh'
    if name == 'M3':
        assert max_fire_motion > 1, (animation_name, 'Flames must move independently from the leg')
        print(f'M3 {animation_name}: independent burning flame motion={max_fire_motion:.3f}px')
    meta = json.loads((folder / f'{name}.json.meta').read_text(encoding='utf-8'))
    assert meta['importer'] == 'spine-data' and meta['imported']
    return meta['uuid'], round(max_motion, 3)


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('characters', nargs='*', choices=list(FIGHTER_DIRECTIONS))
    parser.add_argument('--assets-only', action='store_true')
    parser.add_argument('--scene', default='assets/Game/Scene/Scene_Game_SlotOnePice.scene')
    args = parser.parse_args()
    if not args.assets_only:
        scene = json.loads((ROOT / args.scene).read_text(encoding='utf-8'))
        skeletons = [x for x in scene if x.get('__type__') == 'sp.Skeleton']
        assert len(skeletons) == 2
        guid = json.loads((ROOT / 'assets/Game/Script/BattleIdleController.ts.meta').read_text())['uuid'].replace('-', '')
        alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
        controller = guid[:5] + ''.join(alphabet[int(guid[i:i+3], 16) >> 6] +
                                       alphabet[int(guid[i:i+3], 16) & 63]
                                       for i in range(5, 32, 3))
        assert len([c for c in scene if c.get('__type__') == controller and c.get('_enabled')]) == 1, 'Battle idle must start after Spine initialization'
    for name in args.characters or ['Symbol05', 'M1']:
        uuid, motion = validate(name)
        if not args.assets_only:
            component = next(x for x in skeletons if x['_skeletonData']['__uuid__'] == uuid)
            assert component['defaultAnimation'] == 'battle_idle' and component['loop']
            assert component['_premultipliedAlpha'] is False
            node = scene[component['node']['__id__']]
            assert node['_name'] == f'{name}_BattleSpine' and node['_layer'] == 33554432
        print(f'{name}: mesh weights, sampled deformation, no folded triangles, loop seam and scene binding OK; max motion={motion}px')
        _, defense_motion = validate(name, 'defend_hit', 3)
        print(f'{name}: 3s defense, no folded triangles, fixed size and return pose OK; max motion={defense_motion}px')
        attack = 'attack_' + attack_pose(name)
        _, punch_motion = validate(name, attack, 1.2)
        print(f'{name}: {attack}, no folded triangles, fixed size and return pose OK; max motion={punch_motion}px')
        _, hit_motion = validate(name, 'hit_react', 1.2)
        print(f'{name}: 1.2s hit away from opponent, no folded triangles, fixed size and return pose OK; max motion={hit_motion}px')
