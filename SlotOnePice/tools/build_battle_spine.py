"""Build Spine 3.8 weighted meshes from the generated side-profile artwork.

Only copies PNG bytes; the artwork and alpha are preserved unchanged.
Run this before setup_battle_scene.py. Scene edits go through the editor MCP.
"""
import json
import math
import shutil
from copy import deepcopy
from pathlib import Path
from PIL import Image, ImageChops, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / 'GameArt/Battle'
OUT = ROOT / 'assets/Game/Spine/Battle'
FIGHTER_DIRECTIONS = {'Symbol05': 1, 'M1': -1, 'Symbol03': 1, 'M2': -1, 'Symbol01': 1, 'M3': -1}

# Image-space regions of the flaming shoe; the body textures are unchanged.
M3_FIRE_BOUNDS = {
    'fighter': (.16, .51, .39, .74),
    'defense': (.13, .25, .34, .56),
    'kick': (.035, .37, .26, .60),
    'hit': (.10, .61, .34, .84),
}


def fire_mask(path):
    """Read flame colors for mesh weights, never modify the source artwork."""
    with Image.open(path) as image:
        red, green, blue, alpha = image.convert('RGBA').split()
        mask = ImageChops.multiply(red.point(lambda v: 255 if v > 180 else 0),
                                   blue.point(lambda v: 255 if v < 150 else 0))
        mask = ImageChops.multiply(mask, green.point(lambda v: 255 if v > 35 else 0))
        mask = ImageChops.multiply(mask, alpha)
        return mask.filter(ImageFilter.GaussianBlur(18))


def fire_tracks(duration, tongue):
    """Fast, staggered flame licks; every clip contains complete 0.6s cycles."""
    phase = tongue * 2 * math.pi / 3
    keys = []
    for frame in range(round(duration / .03) + 1):
        time = round(frame * .03, 3)
        angle = 2 * math.pi * time / .6
        x = 1.3 * (math.sin(angle + phase) - math.sin(phase))
        y = 2.2 * (math.sin(angle + phase) - math.sin(phase)) + .65 * math.sin(2 * angle)
        keys.append(dict(time=time, x=round(x, 6), y=round(y, 6)))
    return {'translate': keys}


def attack_pose(name):
    return {'M2': 'slash', 'M3': 'kick'}.get(name, 'punch')

# Guard center and handle axis in each body layer, normalized image coordinates.
# All four poses use ONE katana region on a rigid bone; only its transform changes.
M2_GRIPS = {
    'fighter': (.25, .50, .39, .69),
    'defense': (.29, .40, .41, .59),
    'slash': (.30, .58, .53, .58),
    'hit': (.25, .70, .41, .67),
}


def smooth(a, b, value):
    t = max(0, min(1, (value - a) / (b - a)))
    return t * t * (3 - 2 * t)


def ellipse(x, y, cx, cy, rx, ry):
    return math.exp(-2 * (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2))


def grip_influence(u, v, pose):
    ax, ay, bx, by = M2_GRIPS[pose]
    dx, dy = bx - ax, by - ay
    t = max(0, min(1, ((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy)))
    distance = math.hypot(u - ax - t * dx, v - ay - t * dy)
    return 1 - smooth(.055, .10, distance)


def weapon_pose(pose):
    ax, ay, bx, by = M2_GRIPS[pose]
    angle = (math.degrees(math.atan2(by - ay, ax - bx)) - 90) % 360
    return ((ax - .5) * 280, (1 - ay) * 280, angle)


def weapon_tracks(animation_name):
    if animation_name == 'battle_idle':
        return {
            'translate': [dict(time=round(i * .3, 3), x=0, y=y)
                          for i, y in enumerate([0, .4, .8, .4, 0, -.25, -.5, -.25, 0])],
            'rotate': [dict(time=round(i * .3, 3), angle=a, value=a)
                       for i, a in enumerate([0, .2, .4, .2, 0, -.15, -.3, -.15, 0])],
        }
    poses = {
        'defend_hit': [(0, 'defense'), (2.999999, 'defense'), (3, 'fighter')],
        'attack_slash': [(0, 'fighter'), (.179999, 'fighter'), (.18, 'slash'),
                         (.719999, 'slash'), (.72, 'fighter'), (1.2, 'fighter')],
        'hit_react': [(0, 'hit'), (.759999, 'hit'), (.76, 'fighter'), (1.2, 'fighter')],
    }[animation_name]
    x0, y0, a0 = weapon_pose('fighter')
    result = {'translate': [], 'rotate': []}
    for time, pose in poses:
        x, y, angle = weapon_pose(pose)
        delta = (angle - a0 + 180) % 360 - 180
        result['translate'].append(dict(time=time, x=x - x0, y=y - y0))
        result['rotate'].append(dict(time=time, angle=delta, value=delta))
    return result


def timeline(values, field):
    return [dict(time=round(i * 0.3, 3), **{field: value}, curve=[0.37, 0, 0.63, 1])
            for i, value in enumerate(values)]


def bake_motion(bones_anim, gain=1.6):
    """Bake eased motion so Cocos preview does not reinterpret Bezier handles.

    Spine 3.8 reads rotation's angle; value mirrors it for the preview loader.
    No scale keys are emitted. Each 0.3s interval gets 10 linear samples.
    """
    for tracks in bones_anim.values():
        for track, keys in list(tracks.items()):
            fields = [field for field in keys[0] if field not in ('time', 'curve')]
            baked = []
            for a, b in zip(keys, keys[1:]):
                for frame in range(10):
                    t = frame / 10
                    ease = t * t * (3 - 2 * t)
                    key = {'time': round(a['time'] + (b['time'] - a['time']) * t, 3)}
                    for field in fields:
                        key[field] = round((a[field] * (1 - ease) + b[field] * ease) * gain, 6)
                    if track == 'rotate':
                        key['value'] = key['angle']
                    baked.append(key)
            final = {field: round(keys[-1][field] * gain, 6) for field in fields}
            if track == 'rotate':
                final['value'] = final['angle']
            baked.append(dict(time=keys[-1]['time'], **final))
            tracks[track] = baked


def defense_motion(direction):
    # Three small bracing reactions while the two-arm guard stays raised.
    poses = [(0, 0), (.12, 1), (.28, .45), (.65, .3), (.95, .4),
             (1.08, .9), (1.26, .4), (1.65, .3), (1.95, .4),
             (2.08, .85), (2.26, .4), (2.65, .3), (2.85, .2), (3, 0)]

    def translation(x, y):
        return [dict(time=t, x=round(x * strength, 6), y=round(y * strength, 6))
                for t, strength in poses]

    def rotation(angle):
        return [dict(time=t, angle=round(angle * strength, 6)) for t, strength in poses]

    animation = {
        'root': {'translate': [{'time': 0, 'x': 0, 'y': 0}, {'time': 3, 'x': 0, 'y': 0}]},
        'hips': {'translate': translation(-direction * 3.5, -3)},
        'chest': {'translate': translation(-direction * 1, -.5), 'rotate': rotation(direction * 1.8)},
        'head': {'rotate': rotation(-direction * .6)},
        'front_guard': {'rotate': rotation(direction * 1.1)},
        'rear_guard': {'rotate': rotation(-direction * .8)},
        'hair_hat': {'rotate': rotation(direction * .7)},
        'cloth': {'rotate': rotation(-direction * .7)},
    }
    bake_motion(animation, gain=1)
    return animation


def punch_motion(direction):
    # Anticipate, step toward the opponent, extend, retract, and recover.
    times = [0, .12, .2, .3, .42, .5, .62, .78, 1, 1.2]
    reach = [0, -2, -5, 5, 22, 26, 24, 12, 3, 0]
    force = [0, -.2, -.5, .35, 1, 1, .85, .4, .1, 0]

    def rotate(angle):
        return [dict(time=t, angle=round(angle * strength, 6)) for t, strength in zip(times, force)]

    animation = {
        'root': {'translate': [dict(time=t, x=direction * x, y=0) for t, x in zip(times, reach)]},
        'hips': {'translate': [dict(time=t, x=direction * strength * 2, y=-abs(strength))
                               for t, strength in zip(times, force)]},
        'chest': {'rotate': rotate(-direction * 2.4)},
        'head': {'rotate': rotate(direction * .7)},
        'front_guard': {'rotate': rotate(-direction * 2)},
        'rear_guard': {'rotate': rotate(direction)},
        'hair_hat': {'rotate': rotate(direction * .6)},
        'cloth': {'rotate': rotate(-direction * .8)},
    }
    bake_motion(animation, gain=1)
    return animation


def hit_motion(direction):
    times = [0, .06, .14, .24, .36, .5, .68, .9, 1.1, 1.2]
    knockback = [0, 10, 18, 15, 17, 10, 5, 2, 0, 0]
    recoil = [0, 1, .8, .9, .6, .35, .2, .08, 0, 0]

    def rotate(angle):
        return [dict(time=t, angle=round(angle * strength, 6)) for t, strength in zip(times, recoil)]

    animation = {
        'root': {'translate': [dict(time=t, x=-direction * x, y=0) for t, x in zip(times, knockback)]},
        'hips': {'translate': [dict(time=t, x=0, y=round(-2.2 * strength, 6))
                               for t, strength in zip(times, recoil)]},
        'chest': {'rotate': rotate(direction * 3)},
        'head': {'rotate': rotate(direction * 1.2)},
        'front_guard': {'rotate': rotate(-direction * 2)},
        'rear_guard': {'rotate': rotate(direction * 2)},
        'hair_hat': {'rotate': rotate(-direction)},
        'cloth': {'rotate': rotate(direction)},
    }
    bake_motion(animation, gain=1)
    return animation


def build(name, direction):
    folder = OUT / name
    folder.mkdir(parents=True, exist_ok=True)
    body_suffix = '-body' if name == 'M2' else ''
    source = ART / f'{name}-battle{body_suffix}.png'
    with Image.open(source) as im:
        width, height = im.size
        assert im.mode == 'RGBA' and im.getextrema()[3][0] == 0
    shutil.copyfile(source, folder / f'{name}.png')
    defense_source = ART / f'{name}-defense{body_suffix}.png'
    with Image.open(defense_source) as im:
        defense_width, defense_height = im.size
        assert im.mode == 'RGBA' and im.getextrema()[3][0] == 0
        assert defense_width == defense_height, 'Defense artwork must preserve square framing'
    shutil.copyfile(defense_source, folder / f'{name}-defense.png')
    attack_attachment = attack_pose(name)
    attack_animation = f'attack_{attack_attachment}'
    punch_source = ART / f'{name}-{attack_attachment}{body_suffix}.png'
    with Image.open(punch_source) as im:
        punch_width, punch_height = im.size
        assert im.mode == 'RGBA' and im.getextrema()[3][0] == 0
        assert punch_width == punch_height, 'Punch artwork must preserve square framing'
    shutil.copyfile(punch_source, folder / f'{name}-{attack_attachment}.png')
    hit_source = ART / f'{name}-hit{body_suffix}.png'
    with Image.open(hit_source) as im:
        hit_width, hit_height = im.size
        assert im.mode == 'RGBA' and im.getextrema()[3][0] == 0
        assert hit_width == hit_height, 'Hit artwork must preserve square framing'
    shutil.copyfile(hit_source, folder / f'{name}-hit.png')
    # Image-space coordinates are normalized to a 280px-high mesh, foot origin.
    h = 280
    w = h * width / height
    bones = [
        dict(name='root'),
        dict(name='hips', parent='root', x=0, y=85),
        dict(name='chest', parent='hips', x=0, y=55),
        dict(name='head', parent='chest', x=0, y=48),
        dict(name='front_guard', parent='chest', x=direction * 65, y=8),
        dict(name='rear_guard', parent='chest', x=direction * 7, y=-3),
        dict(name='hair_hat', parent='head', x=-direction * 42, y=30),
        dict(name='cloth', parent='hips', x=-direction * 20, y=0),
    ]
    if name == 'M2':
        sx, sy, angle = weapon_pose('fighter')
        bones.append(dict(name='sword', parent='root', x=sx, y=sy, rotation=angle))
    if name == 'M3':
        bones.append(dict(name='raised_leg', parent='hips', x=direction * 12, y=10))
        bones.extend(dict(name=f'flame_{i}', parent='raised_leg') for i in range(3))
    rest = []
    by_name = {}
    for bone in bones:
        px, py = by_name.get(bone.get('parent'), (0, 0))
        point = (px + bone.get('x', 0), py + bone.get('y', 0))
        rest.append(point)
        by_name[bone['name']] = point

    def weights(x, y):
        head = smooth(153, 196, y)
        body = smooth(31, 100, y) * (1 - head)
        hair = ellipse(x, y, -direction * 70, 220, 68, 66) * head * 0.48
        front = ellipse(x, y, direction * 85, 156, 47, 42) * (1 - head) * 0.87
        rear = ellipse(x, y, direction * 8, 140, 33, 33) * (1 - head) * 0.62
        cloth = ellipse(x, y, -direction * 42, 81, 48, 33) * 0.35
        values = [1 - smooth(22, 74, y), body * (1 - smooth(78, 137, y)),
                  body * smooth(78, 137, y), head, front, rear, hair, cloth]
        # Keep weights compact while retaining continuous blends at joint boundaries.
        active = [(i, v) for i, v in enumerate(values) if v > 0.025]
        total = sum(v for _, v in active)
        return [(i, v / total) for i, v in active] if total else [(0, 1)]

    nx, ny = (64, 72) if name == 'M3' else (24, 32)
    fire_masks = {pose: fire_mask(path) for pose, path in {
        'fighter': source, 'defense': defense_source, 'kick': punch_source, 'hit': hit_source,
    }.items()} if name == 'M3' else {}
    uvs, triangles = [], []
    for row in range(ny + 1):
        for col in range(nx + 1):
            u, v = col / nx, row / ny
            x, y = (u - 0.5) * w, (1 - v) * h
            uvs.extend([round(u, 6), round(v, 6)])
    def mesh_vertices(pose):
        result = []
        for row in range(ny + 1):
            for col in range(nx + 1):
                u, v = col / nx, row / ny
                x, y = (u - .5) * w, (1 - v) * h
                influences = weights(x, y)
                if name == 'M3':
                    # The lifted leg stays off the ground in every painted pose.
                    # Add small independent balancing motion without scaling it.
                    leg = ellipse(x, y, direction * 50, 105, 85, 58) * .88
                    influences = [(index, weight * (1 - leg)) for index, weight in influences]
                    influences.append((8, leg))
                    left, top, right, bottom = M3_FIRE_BOUNDS[pose]
                    if left < u < right and top < v < bottom:
                        mask = fire_masks[pose]
                        flame = mask.getpixel((min(mask.width - 1, round(u * mask.width)),
                                               min(mask.height - 1, round(v * mask.height)))) / 255 * .92
                        # Three overlapping licks move at different phases; the
                        # shoe retains its original body/leg weights underneath.
                        position = max(0, min(2, (u - left) / (right - left) * 2))
                        parts = [max(0, 1 - abs(position - i)) for i in range(3)]
                        influences = [(index, weight * (1 - flame)) for index, weight in influences]
                        influences.extend((9 + i, flame * part) for i, part in enumerate(parts))
                    influences = [(index, weight) for index, weight in influences if weight > .000001]
                    total = sum(weight for _, weight in influences)
                    influences = [(index, weight / total) for index, weight in influences]
                if name == 'M2':
                    sword_weight = grip_influence(u, v, pose)
                    influences = [(index, weight * (1 - sword_weight)) for index, weight in influences]
                    influences.append((8, sword_weight))
                    influences = [(index, weight) for index, weight in influences if weight > .000001]
                    total = sum(weight for _, weight in influences)
                    influences = [(index, weight / total) for index, weight in influences]
                result.append(len(influences))
                for index, weight in influences:
                    if name == 'M2' and index == 8:
                        bx, by, angle = weapon_pose(pose)
                        angle = math.radians(-angle)
                        dx, dy = x - bx, y - by
                        lx, ly = math.cos(angle) * dx - math.sin(angle) * dy, math.sin(angle) * dx + math.cos(angle) * dy
                    else:
                        bx, by = rest[index]
                        lx, ly = x - bx, y - by
                    result.extend([index, round(lx, 6), round(ly, 6), round(weight, 8)])
        return result
    vertices = mesh_vertices('fighter')
    for row in range(ny):
        for col in range(nx):
            a = row * (nx + 1) + col
            b = a + nx + 1
            triangles.extend([a, b, a + 1, a + 1, b, b + 1])

    # Keep the original size throughout; breathing uses translation and rotation.
    # Endpoints match, so all bone motions loop without a snap. Feet stay on root.
    bones_anim = {
        # Also reset a punch that gets interrupted by another action.
        'root': {'translate': [dict(time=round(i * .3, 3), x=0, y=0) for i in range(9)]},
        'hips': {'translate': [dict(time=round(i * .3, 3), x=direction * x, y=y,
                                    curve=[.37, 0, .63, 1])
                              for i, (x, y) in enumerate([(0, 0), (.7, -.8), (1.2, -1.9),
                                  (.4, -.8), (0, 0), (-.4, -.6), (-.8, -1.5), (-.3, -.5), (0, 0)])]},
        'chest': {'rotate': timeline([0, -.45, -.8, -.3, 0, .3, .55, .2, 0], 'angle'),
                  'translate': [dict(time=round(i * .3, 3), x=0, y=y, curve=[.37, 0, .63, 1])
                                for i, y in enumerate([0, .45, .9, .45, 0, -.25, -.5, -.25, 0])]},
        'head': {'rotate': timeline([0, .35, .7, .3, 0, -.25, -.45, -.2, 0], 'angle')},
        'front_guard': {'rotate': timeline([0, -direction * 1.2, -direction * 2.2,
                                            -direction * .8, 0, direction * .7, direction * 1.3,
                                            direction * .5, 0], 'angle')},
        'rear_guard': {'rotate': timeline([0, direction * .8, direction * 1.4,
                                           direction * .5, 0, -direction * .7, -direction * 1.2,
                                           -direction * .4, 0], 'angle')},
        'hair_hat': {'rotate': timeline([0, -.2, -.6, -.9, -.35, .1, .45, .2, 0], 'angle')},
        'cloth': {'rotate': timeline([0, .5, 1, .4, 0, -.4, -.8, -.3, 0], 'angle')},
    }
    bake_motion(bones_anim)
    if name == 'M3':
        bones_anim['raised_leg'] = {
            'rotate': timeline([0, .35, .7, .3, 0, -.25, -.5, -.2, 0], 'angle'),
            'translate': [dict(time=round(i * .3, 3), x=0, y=y)
                          for i, y in enumerate([0, .4, .8, .4, 0, -.2, -.4, -.2, 0])],
        }
        bake_motion({'raised_leg': bones_anim['raised_leg']}, gain=1)
    data = {
        'skeleton': {'hash': f'{name}-duel-hit-v5', 'spine': '3.8.99',
                     'x': -w / 2, 'y': 0, 'width': w, 'height': h, 'images': './'},
        'bones': bones,
        'slots': [dict(name='fighter', bone='root', attachment='fighter')],
        'skins': [{'name': 'default', 'attachments': {'fighter': {'fighter': {
            'type': 'mesh', 'path': 'fighter', 'uvs': uvs, 'triangles': triangles,
            'vertices': vertices, 'width': width, 'height': height,
        }}}}],
        'animations': {
            'battle_idle': {'bones': bones_anim,
                            'slots': {'fighter': {'attachment': [{'time': 0, 'name': 'fighter'}]}}},
            'defend_hit': {'bones': defense_motion(direction),
                           'slots': {'fighter': {'attachment': [{'time': 0, 'name': 'defense'},
                                                                {'time': 3, 'name': 'fighter'}]}}},
            attack_animation: {'bones': punch_motion(direction),
                             'slots': {'fighter': {'attachment': [
                                 {'time': 0, 'name': 'fighter'}, {'time': .18, 'name': attack_attachment},
                                 {'time': .72, 'name': 'fighter'}, {'time': 1.2, 'name': 'fighter'}]}}},
            'hit_react': {'bones': hit_motion(direction),
                          'slots': {'fighter': {'attachment': [
                              {'time': 0, 'name': 'hit'}, {'time': .76, 'name': 'fighter'},
                              {'time': 1.2, 'name': 'fighter'}]}}},
        },
    }
    attachments = data['skins'][0]['attachments']['fighter']
    if name == 'M3':
        for animation_name, amplitude in [('defend_hit', .8), ('attack_kick', -2), ('hit_react', 1)]:
            duration = 3 if animation_name == 'defend_hit' else 1.2
            tracks = {'raised_leg': {'rotate': [
                dict(time=0, angle=0), dict(time=duration * .35, angle=amplitude),
                dict(time=duration * .65, angle=amplitude * .4), dict(time=duration, angle=0)]}}
            bake_motion(tracks, gain=1)
            data['animations'][animation_name]['bones'].update(tracks)
        for animation_name, animation in data['animations'].items():
            duration = 2.4 if animation_name == 'battle_idle' else 3 if animation_name == 'defend_hit' else 1.2
            animation['bones'].update({f'flame_{i}': fire_tracks(duration, i) for i in range(3)})
    attachments['defense'] = deepcopy(attachments['fighter'])
    attachments['defense'].update(path='defense', width=defense_width, height=defense_height)
    attachments[attack_attachment] = deepcopy(attachments['fighter'])
    attachments[attack_attachment].update(path=attack_attachment, width=punch_width, height=punch_height)
    attachments['hit'] = deepcopy(attachments['fighter'])
    attachments['hit'].update(path='hit', width=hit_width, height=hit_height)
    if name == 'M3':
        for pose in ('defense', 'kick', 'hit'):
            attachments[pose]['vertices'] = mesh_vertices(pose)
    if name == 'M2':
        for pose in ('defense', attack_attachment, 'hit'):
            attachments[pose]['vertices'] = mesh_vertices(pose)
        katana_source = ART / 'M2-katana.png'
        with Image.open(katana_source) as im:
            katana_width, katana_height = im.size
            assert im.mode == 'RGBA'
        shutil.copyfile(katana_source, folder / 'M2-katana.png')
        data['slots'].insert(0, dict(name='katana', bone='sword', attachment='katana'))
        # Shape the existing cartoon artwork once into the slender reference
        # profile. This is static attachment geometry, never an animated warp.
        # Every pose uses this exact mesh on one rigid, unscaled sword bone.
        sword_uvs, sword_vertices, sword_triangles = [], [], []
        sword_nx, sword_ny = 4, 64
        for row in range(sword_ny + 1):
            v = row / sword_ny
            width_factor = .5 + .5 * smooth(.56, .62, v)
            for col in range(sword_nx + 1):
                u = col / sword_nx
                sword_uvs.extend([u, v])
                sword_vertices.extend([round((u - .5) * 178 * width_factor, 6),
                                       round((.622 - v) * 178, 6)])
        for row in range(sword_ny):
            for col in range(sword_nx):
                a = row * (sword_nx + 1) + col
                b = a + sword_nx + 1
                sword_triangles.extend([a, b, a + 1, a + 1, b, b + 1])
        data['skins'][0]['attachments']['katana'] = {'katana': {
            'type': 'mesh', 'path': 'katana', 'uvs': sword_uvs,
            'vertices': sword_vertices, 'triangles': sword_triangles,
            'width': katana_width, 'height': katana_height,
        }}
        for animation_name, animation in data['animations'].items():
            animation['bones']['sword'] = weapon_tracks(animation_name)
    (folder / f'{name}.json').write_text(json.dumps(data, separators=(',', ':')) + '\n', encoding='utf-8')
    (folder / f'{name}.atlas').write_text(
        f'{name}.png\nsize: {width},{height}\nformat: RGBA8888\nfilter: Linear,Linear\nrepeat: none\n'
        f'fighter\n  rotate: false\n  xy: 0, 0\n  size: {width}, {height}\n'
        f'  orig: {width}, {height}\n  offset: 0, 0\n  index: -1\n\n'
        f'{name}-defense.png\nsize: {defense_width},{defense_height}\nformat: RGBA8888\n'
        f'filter: Linear,Linear\nrepeat: none\ndefense\n  rotate: false\n  xy: 0, 0\n'
        f'  size: {defense_width}, {defense_height}\n  orig: {defense_width}, {defense_height}\n'
        f'  offset: 0, 0\n  index: -1\n\n'
        f'{name}-{attack_attachment}.png\nsize: {punch_width},{punch_height}\nformat: RGBA8888\n'
        f'filter: Linear,Linear\nrepeat: none\n{attack_attachment}\n  rotate: false\n  xy: 0, 0\n'
        f'  size: {punch_width}, {punch_height}\n  orig: {punch_width}, {punch_height}\n'
        f'  offset: 0, 0\n  index: -1\n\n'
        f'{name}-hit.png\nsize: {hit_width},{hit_height}\nformat: RGBA8888\n'
        f'filter: Linear,Linear\nrepeat: none\nhit\n  rotate: false\n  xy: 0, 0\n'
        f'  size: {hit_width}, {hit_height}\n  orig: {hit_width}, {hit_height}\n'
        f'  offset: 0, 0\n  index: -1\n', encoding='utf-8')
    if name == 'M2':
        with (folder / f'{name}.atlas').open('a', encoding='utf-8') as atlas:
            atlas.write(f'\nM2-katana.png\nsize: {katana_width},{katana_height}\nformat: RGBA8888\n'
                        f'filter: Linear,Linear\nrepeat: none\nkatana\n  rotate: false\n  xy: 0, 0\n'
                        f'  size: {katana_width}, {katana_height}\n  orig: {katana_width}, {katana_height}\n'
                        f'  offset: 0, 0\n  index: -1\n')
    print(f'{name}: {len(bones)} bones, {(nx + 1) * (ny + 1)} weighted vertices, '
          f'{len(triangles) // 3} triangles, battle_idle = 2.4s, defend_hit = 3s, {attack_animation} = 1.2s, hit_react = 1.2s')


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('characters', nargs='*', choices=list(FIGHTER_DIRECTIONS))
    args = parser.parse_args()
    for name in args.characters or ['Symbol05', 'M1']:
        build(name, FIGHTER_DIRECTIONS[name])
