"""Trusted render program run inside Blender without project auto-execution."""

import bpy, json
from pathlib import Path
import sys

s = bpy.context.scene
work = Path(sys.argv[sys.argv.index('--') + 1]) if '--' in sys.argv else Path('/job')
p = json.loads((work / 'render.json').read_text())
if p.get('requirePacked'):
    missing = [image.name for image in bpy.data.images
               if image.source in {'FILE', 'SEQUENCE', 'TILED', 'MOVIE'}
               and image.filepath and not image.packed_files]
    missing.extend(library.name for library in bpy.data.libraries if not getattr(library, 'packed_file', None))
    trees = [scene.node_tree for scene in bpy.data.scenes if scene.node_tree]
    trees.extend(group for group in bpy.data.node_groups if group.bl_idname == 'CompositorNodeTree')
    for tree in trees:
        for node in tree.nodes:
            if node.type == 'OUTPUT_FILE':
                node.mute = True
    if missing:
        raise RuntimeError('Empacote os materiais do .blend: ' + ', '.join(missing)[:400])
s.render.resolution_x, s.render.resolution_y = p['width'], p['height']
s.render.resolution_percentage = 100
s.render.fps, s.render.fps_base = p['fps'], p.get('fpsBase', 1)
s.render.film_transparent = p['alpha']
s.render.image_settings.file_format = 'PNG'
s.render.image_settings.color_mode = 'RGBA' if p['alpha'] else 'RGB'
s.render.threads_mode, s.render.threads = 'FIXED', 2
if s.render.engine == 'CYCLES':
    import _cycles
    s.cycles.device = 'CPU'
    s.cycles.samples = min(s.cycles.samples, p['samples'])
    if not getattr(_cycles, 'with_openimagedenoise', True):
        s.cycles.use_denoising = False
first = p['startFrame'] if p.get('requirePacked') else s.frame_start
for f in range(first, p['endFrame'] + 1):
    s.frame_set(f)
    if f < p['startFrame']:
        continue
    output = (work / 'frames') / ('%06d.png' % f)
    if not output.exists():
        s.render.filepath = str(output)
        bpy.ops.render.render(write_still=True)
