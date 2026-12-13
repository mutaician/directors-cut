# Rocketbox (3ds Max biped) -> a TalkingHead-ready GLB.
# usage: blender -b --factory-startup --python rocketbox_to_talkinghead.py -- in.glb reference.glb out.glb rename-rocketbox-shapekeys.py [drop]
# drop is a regex of material names to remove: gear that hides a face, and weapons.
# reference.glb is TalkingHead's avatars/brunette.glb; the shape-key script is in its blender/ folder.
import bpy, bmesh, sys, json, struct, ast, re
from mathutils import Matrix, Vector, Quaternion

args = sys.argv[sys.argv.index('--') + 1:]
src, ref_path, out, map_path = args[:4]
drop = args[4] if len(args) > 4 else ''

# ---- the reference skeleton, read straight from the file (glTF axes) ----
raw = open(ref_path, 'rb').read()
js = json.loads(raw[20:20 + struct.unpack('<I', raw[12:16])[0]])
nodes = js['nodes']
parent = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
def world(i):
    n = nodes[i]
    q = n.get('rotation', [0, 0, 0, 1])
    local = Matrix.LocRotScale(Vector(n.get('translation', [0, 0, 0])), Quaternion((q[3], q[0], q[1], q[2])), Vector(n.get('scale', [1, 1, 1])))
    return world(parent[i]) @ local if i in parent else local
C = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))  # glTF (Y up) to Blender (Z up)
joints = js['skins'][0]['joints']
ref = {}
for i in joints:
    name = nodes[i]['name'].replace('mixamorig', '').lstrip(':')
    m = world(i)
    ref[name] = {'pos': C @ m.to_translation(), 'rot': C @ m.to_3x3().normalized(),
                 'parent': nodes[parent[i]]['name'].replace('mixamorig', '').lstrip(':') if i in parent else None}

# ---- the Rocketbox model ----
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
meshes = [o for o in bpy.data.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' for m in o.modifiers)]
for o in [o for o in bpy.data.objects if o.type == 'MESH' and o not in meshes]:
    bpy.data.objects.remove(o)

for o in meshes if drop else []:
    unwanted = {i for i, m in enumerate(o.data.materials) if m and re.search(drop, m.name)}
    if unwanted:
        shaped = bmesh.new()
        shaped.from_mesh(o.data)  # keeps the face shapes
        bmesh.ops.delete(shaped, geom=[f for f in shaped.faces if f.material_index in unwanted], context='FACES')
        shaped.to_mesh(o.data)
        shaped.free()

# Bake the centimetre scale and any object rotation into the data.
bpy.context.view_layer.update()
world_of = {o: o.matrix_world.copy() for o in [arm] + meshes}
for o in [arm] + meshes:
    o.parent = None
for o, m in world_of.items():
    if o is arm:
        o.data.transform(m)
    else:
        o.data.transform(m, shape_keys=True)
    o.matrix_world = Matrix.Identity(4)
for o in meshes:
    o.parent = arm
for empty in [o for o in bpy.data.objects if o.type == 'EMPTY']:
    bpy.data.objects.remove(empty)
arm.name = arm.data.name = 'Armature'

names = {'Bip01 Pelvis': 'Hips', 'Bip01 Spine': 'Spine', 'Bip01 Spine1': 'Spine1', 'Bip01 Spine2': 'Spine2', 'Bip01 Neck': 'Neck', 'Bip01 Head': 'Head', 'Bip01 LEye': 'LeftEye', 'Bip01 REye': 'RightEye'}
for side, S in (('L', 'Left'), ('R', 'Right')):
    names.update({f'Bip01 {side} Clavicle': f'{S}Shoulder', f'Bip01 {side} UpperArm': f'{S}Arm', f'Bip01 {side} Forearm': f'{S}ForeArm', f'Bip01 {side} Hand': f'{S}Hand',
                  f'Bip01 {side} Thigh': f'{S}UpLeg', f'Bip01 {side} Calf': f'{S}Leg', f'Bip01 {side} Foot': f'{S}Foot', f'Bip01 {side} Toe0': f'{S}ToeBase'})
    for n, finger in enumerate(('Thumb', 'Index', 'Middle', 'Ring', 'Pinky')):
        for k, suffix in enumerate((f'{n}', f'{n}1', f'{n}2')):
            names[f'Bip01 {side} Finger{suffix}'] = f'{S}Hand{finger}{k + 1}'
for old, new in names.items():
    b = arm.data.bones.get(old)
    if not b:
        continue
    b.name = new
    for o in meshes:
        g = o.vertex_groups.get(old)
        if g:
            g.name = new
missing = [n for n in ('Hips', 'Head', 'LeftArm', 'LeftHand', 'RightUpLeg', 'LeftEye') if n not in arm.data.bones]
assert not missing, f'bones not found: {missing}'

def activate(o, mode):
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.mode_set(mode=mode)

# Mixamo's family tree for the bones that matter.
activate(arm, 'EDIT')
eb = arm.data.edit_bones
for b in eb:
    b.use_connect = False
for name, bone in ref.items():
    if name in eb and bone['parent'] in eb:
        eb[name].parent = eb[bone['parent']]
activate(arm, 'OBJECT')

# ---- move the body into the reference's rest pose ----
def aim_of(name):
    side = 'Left' if name.startswith('Left') else 'Right' if name.startswith('Right') else ''
    if not side:
        return None
    part = name[len(side):]
    chain = {'Shoulder': 'Arm', 'Arm': 'ForeArm', 'ForeArm': 'Hand', 'Hand': 'HandMiddle1', 'UpLeg': 'Leg', 'Leg': 'Foot', 'Foot': 'ToeBase'}
    if part in chain:
        return side + chain[part]
    m = re.match(r'Hand(\w+?)([12])$', part)
    return f'{side}Hand{m[1]}{int(m[2]) + 1}' if m else None

def basis(along, across):
    y = along.normalized()
    z = y.cross(across).normalized()
    return Matrix((y.cross(z), y, z)).transposed()

order = []
def walk(b):
    order.append(b.name)
    for c in b.children:
        walk(c)
walk(arm.data.bones['Hips'])

activate(arm, 'POSE')
pose = arm.pose.bones
for name in order:
    child = aim_of(name)
    if not child or child not in pose or child not in ref:
        continue
    bpy.context.view_layer.update()
    head = pose[name].head.copy()
    have = pose[child].head - head
    want = ref[child]['pos'] - ref[name]['pos']
    if name.endswith('Hand'):  # match which way the palm faces too
        side = name[:-4]
        i, p = f'{side}HandIndex1', f'{side}HandPinky1'
        turn = basis(want, ref[i]['pos'] - ref[p]['pos']) @ basis(have, pose[i].head - pose[p].head).inverted()
    else:
        turn = have.rotation_difference(want).to_matrix()
    pose[name].matrix = Matrix.Translation(head) @ turn.to_4x4() @ Matrix.Translation(-head) @ pose[name].matrix
bpy.context.view_layer.update()
activate(arm, 'OBJECT')

# Apply that pose to the meshes, one face shape at a time.
baked = {}
for o in meshes:
    keys = o.data.shape_keys.key_blocks if o.data.shape_keys else []
    shapes = []
    for index in range(max(1, len(keys))):
        if keys:
            o.active_shape_key_index = index
            o.show_only_shape_key = True
        bpy.context.view_layer.update()
        mesh = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).data
        co = [0.0] * (len(mesh.vertices) * 3)
        mesh.vertices.foreach_get('co', co)
        shapes.append(co)
    o.show_only_shape_key = False
    o.active_shape_key_index = 0
    baked[o] = shapes
activate(arm, 'POSE')
bpy.ops.pose.armature_apply()
activate(arm, 'OBJECT')
for o, shapes in baked.items():
    if o.data.shape_keys:
        for block, co in zip(o.data.shape_keys.key_blocks, shapes):
            block.data.foreach_set('co', co)
    o.data.vertices.foreach_set('co', shapes[0])
    o.data.update()

# ---- give every bone the reference's orientation, and add any missing tips ----
activate(arm, 'EDIT')
eb = arm.data.edit_bones
for name, bone in ref.items():
    if name not in eb:
        if bone['parent'] not in eb:
            continue
        tip = eb.new(name)
        tip.parent = eb[bone['parent']]
        tip.head = tip.parent.head + (bone['pos'] - ref[bone['parent']]['pos'])
        tip.tail = tip.head + Vector((0, 0, 0.02))
    b = eb[name]
    head = b.head.copy()
    length = max(0.02, b.length)
    b.tail = head + bone['rot'].col[1].normalized() * length
    b.align_roll(bone['rot'].col[2])
activate(arm, 'OBJECT')

# ---- face shape names TalkingHead knows, matte materials, export ----
table = re.search(r'shapekeyMap = (\[.*?\n\])', open(map_path).read(), re.S)[1]
renames = dict(ast.literal_eval(table))
renamed = 0
for o in meshes:
    for key in (o.data.shape_keys.key_blocks if o.data.shape_keys else []):
        for old, new in renames.items():
            if key.name == old or key.name.endswith('.' + old):
                key.name = new
                renamed += 1
                break
# Only the shapes TalkingHead uses: the rest triple the file size.
keep = set(renames.values())
for mesh in meshes:
    blocks = mesh.data.shape_keys.key_blocks if mesh.data.shape_keys else []
    for key in [k for k in list(blocks)[1:] if k.name not in keep]:
        mesh.shape_key_remove(key)
for material in bpy.data.materials:
    if material.use_nodes:
        for node in material.node_tree.nodes:
            if node.type == 'BSDF_PRINCIPLED':
                node.inputs['Metallic'].default_value = 0.0
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_animations=False, export_morph=True, export_skins=True, export_yup=True)
have = {k.name for o in meshes if o.data.shape_keys for k in o.data.shape_keys.key_blocks}
print('RESULT bones', len(arm.data.bones), 'renamed shapes', renamed, 'visemes', sum(n.startswith('viseme_') for n in have), 'jawOpen', 'jawOpen' in have, 'eyeBlinkLeft', 'eyeBlinkLeft' in have)
