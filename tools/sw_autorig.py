"""Estimate a humanoid deformation rig on an unpacked standing A/T pose.

autorig(data) edits a sw_import manifest in memory. No files or network.
Assumes one upright figure in the active scene. Does not reuse existing rigs.
"""
import math


def _ar_assert(test, message):
    if not test:
        raise ValueError("autorig: "+message)


def _ar_sub(a, b):
    return tuple(x-y for x,y in zip(a,b))


def _ar_dot(a, b):
    return a[0]*b[0]+a[1]*b[1]+a[2]*b[2]


def _ar_clamp(v, lo, hi):
    return max(lo, min(hi, v))


def _ar_smooth(lo, hi, value):
    f = _ar_clamp((value-lo)/(hi-lo), 0, 1)
    return f*f*(3-2*f)


def _ar_mid(values, trim=.02):
    v = sorted(values)
    n = int(len(v)*trim)
    return .5*(v[n]+v[-1-n])


def _ar_cols(node):
    """Three basis columns and translation, with source scale applied."""
    x,y,z,w = node["rotation"]
    cols = [(1-2*y*y-2*z*z, 2*x*y+2*z*w, 2*x*z-2*y*w),
            (2*x*y-2*z*w, 1-2*x*x-2*z*z, 2*y*z+2*x*w),
            (2*x*z+2*y*w, 2*y*z-2*x*w, 1-2*x*x-2*y*y)]
    return [tuple(a*s for a in c) for c,s in zip(cols,node["scale"])]+[node["translation"]]


def _ar_move(m, p, point=True):
    x,y,z = p
    return tuple(x*a+y*b+z*c+(d if point else 0) for a,b,c,d in zip(*m))


def _ar_world(data):
    """Original world positions. Do not bake transforms into the mesh."""
    scene, vertices = [], []
    stack = [(i,None) for i in data["roots"]]
    seen = set()
    while stack:
        i, base = stack.pop()
        _ar_assert(i not in seen, "scene hierarchy must be a tree")
        seen.add(i)
        node = data["nodes"][i]
        m = _ar_cols(node)
        if base:
            m = [_ar_move(base,v,j == 3) for j,v in enumerate(m)]
        stack.extend((c,m) for c in node["children"])
        if "mesh" not in node:
            continue
        pieces = data["meshes"][node["mesh"]]["primitives"]
        if not pieces:
            continue
        _ar_assert(not any("joints" in p or "weights" in p for p in pieces),
                   "mesh already contains joint influences")
        groups = []
        for p in pieces:
            start = len(vertices)
            vertices.extend(_ar_move(m,v) for v in p["positions"])
            groups.append((start,len(vertices)))
        scene.append((i,m,groups))
    _ar_assert(len(vertices)>=128, "need a complete triangulated humanoid with recognisable limbs")
    return scene, vertices


def _ar_axes(vertices):
    """Resolve yaw from the widest upper-body span and forward from shoes."""
    y0 = min(v[1] for v in vertices)
    h = max(v[1] for v in vertices)-y0
    _ar_assert(math.isfinite(h) and h>1e-7, "degenerate height; pose upright along world +Y")
    upper = [(x,z) for x,y,z in vertices if .38*h < y-y0 < .91*h]
    _ar_assert(len(upper)>20, "missing upper torso and arms")
    a = upper[0]
    for _ in range(3):
        ax, az = a
        a = max(upper,key=lambda v:(v[0]-ax)**2+(v[1]-az)**2)
    u,v = a[0]-ax,a[1]-az
    span = math.hypot(u,v)
    _ar_assert(.435 <= span/h <= 1.27, "expected a single upright Y-up A or T pose with arms clear of hips")
    u,v = u/span,v/span
    feet = [(x,z) for x,y,z in vertices if y-y0 < .06*h]
    calves = [(x,z) for x,y,z in vertices if .07*h < y-y0 < .19*h]
    _ar_assert(len(feet)>=6 and len(calves)>=6, "cannot locate feet and calves")
    front = _ar_mid(u*z-v*x for x,z in feet)-_ar_mid(u*z-v*x for x,z in calves)
    if front < 0 or (front == 0 and u < 0):
        u,v = -u,-v
    axes = [(u,0,v),(0,1,0),(-v,0,u)]
    head = [(x,z) for x,y,z in vertices if .90*h < y-y0 < .985*h]
    _ar_assert(len(head)>=6, "cannot locate head")
    center = _ar_mid(u*x+v*z for x,z in head)
    back = _ar_mid(u*z-v*x for x,z in calves)
    origin = (center*u-back*v, y0, center*v+back*u)
    pts = [tuple(_ar_dot(c,_ar_sub(p,origin))/h for c in axes) for p in vertices]
    depth = max(p[2] for p in pts)-min(p[2] for p in pts)
    _ar_assert(.074<depth<.44, "expected a three-dimensional standing figure, no floor or props")
    _ar_assert(max(abs(x) for x,y,z in pts if y>.915)<.136,
               "head not isolated; remove hats or props, lower arms into a T pose")
    _ar_assert(max(abs(x) for x,y,z in pts if y<.17)<.245,
               "feet too far apart; remove floor, scenery and additional characters")
    return pts,h,axes,origin,abs(front)/h


def _ar_solve(pts):
    """Anthropometric priors only where a surface cannot locate a joint."""
    arms, legs = {}, {}
    for sign,side in [(1,"left"),(-1,"right")]:
        half = [(x*sign,y,z) for x,y,z in pts if sign*x>0]
        end = max(x for x,y,z in half)
        _ar_assert(.208<end<.66, "cannot distinguish "+side+" arm; spread both arms")
        def slice_at(y, width):
            return [(x,z) for x,b,z in half if abs(b-y)<width and x<.22]
        ankle, knee = slice_at(.096,.031), slice_at(.282,.032)
        foot = slice_at(.021,.021)
        _ar_assert(min(len(ankle),len(knee),len(foot))>=3, "missing "+side+" leg or shoe")
        _ar_assert(sum(x<.009 for x,z in ankle)<len(ankle)*.16 and
                   sum(x<.009 for x,z in knee)<len(knee)*.24, "legs not separated; use a relaxed stance")
        ax,az = map(_ar_mid,zip(*ankle))
        kx,kz = map(_ar_mid,zip(*knee))
        _ar_assert(.025<ax<.215 and .021<kx<.174, "cannot locate separate leg centres")
        fx = _ar_mid(x for x,z in foot)
        toe = max(z for x,z in foot)
        _ar_assert(toe-az>.035, "feet have no clear forward direction; use flat shoes")
        legs[side] = [(sign*kx,.282,kz),(sign*ax,.048,az),
                      (sign*fx,.017,az+.72*(toe-az))]
        # Measure a sleeve at several stations. Extrapolate inwards through
        # the underarm, where merely taking a horizontal midpoint fails.
        arm = [(x,y,z) for x,y,z in half if x>.132 and .34<y<.91]
        def station(x):
            width = min(.026,max(.009,(end-.132)*.065))
            band = [(y,z) for a,y,z in arm if abs(a-x)<width]
            if len(band)<4:
                band = [(y,z) for a,y,z in arm if abs(a-x)<2*width]
            _ar_assert(len(band)>=3, "sparse or broken "+side+" sleeve; spread the arms")
            return _ar_mid(y for y,z in band),_ar_mid(z for y,z in band)
        sx = .099
        elbow_x, wrist_x = sx+.397*(end-sx),sx+.751*(end-sx)
        x0 = .143
        x1 = max(x0+.03,elbow_x)
        y0,z0 = station(x0)
        y1,z1 = station(x1)
        sy = _ar_clamp(y0+(y0-y1)*(x0-sx)/(x1-x0),.69,.845)
        sz = _ar_clamp(z0+(z0-z1)*(x0-sx)/(x1-x0),-.069,.07)
        ey,ez = station(elbow_x)
        # Fingertips and the thumb bias the wrist centre. Extend the
        # tapered forearm toward the hand before blending the last slice.
        wx = sx+.657*(end-sx)
        fy,fz = station(wx)
        wy,wz = station(wrist_x)
        ratio = (wrist_x-wx)/(wx-elbow_x)
        wy = .28*wy+.72*(fy+ratio*(fy-ey))
        wz = .28*wz+.72*(fz+ratio*(fz-ez))
        slope = math.degrees(math.atan2(sy-wy,wrist_x-sx))
        _ar_assert(-18<slope<72 and .18<math.hypot(sy-wy,wrist_x-sx)<.34 and
                   abs(ey-(sy+wy)*.5)<.067, "cannot fit "+side+" arm; use a straight A or T pose")
        arms[side] = [(sign*sx,sy,sz),(sign*elbow_x,ey,ez),(sign*wrist_x,wy,wz),slope]
    _ar_assert(abs(arms["left"][3]-arms["right"][3])<25,
               "arm angles disagree; remove held props and use a symmetric pose")
    sy = .5*(arms["left"][0][1]+arms["right"][0][1])
    # A large head or helmet can inflate the total height. Scale lower
    # landmarks with the measured shoulder line when it falls well below
    # the conventional adult proportion.
    stature = _ar_clamp(sy/.78,.87,1)
    pelvic_y = _ar_clamp(.541+(sy-.805)*.2,.512,.562)*stature
    def torso(y):
        band = [z for x,b,z in pts if abs(x)<.069 and abs(b-y)<.028]
        _ar_assert(len(band)>2, "trunk missing near %.0f%% of height" % (100*y))
        return _ar_mid(band)
    bones = []
    def joint(name,parent,p):
        bones.append((name,parent,p))
    joint("hips",None,(0,pelvic_y,torso(pelvic_y)))
    # The spine sits slightly behind the silhouette centre of the chest.
    low = pelvic_y+.072
    high = sy-.04
    middle = .5*(low+high)
    joint("spine","hips",(0,low,torso(low)-.012))
    joint("chest","spine",(0,middle,torso(middle)-.02))
    joint("upperChest","chest",(0,high,torso(high)-.017))
    joint("neck","upperChest",(0,sy+.05,torso(sy+.05)+.004))
    joint("head","neck",(0,min(.89,sy+.099),torso(sy+.113)))
    for sign,side in [(1,"left"),(-1,"right")]:
        knee,ankle,toe = legs[side]
        shoulder,elbow,wrist,slope = arms[side]
        knee = (knee[0],knee[1]*stature,knee[2])
        joint(side+"UpperLeg","hips",(sign*.057,pelvic_y-.022,bones[0][2][2]))
        joint(side+"LowerLeg",side+"UpperLeg",knee)
        joint(side+"Foot",side+"LowerLeg",ankle)
        joint(side+"Toes",side+"Foot",toe)
        joint(side+"Shoulder","upperChest",(sign*.035,sy+.024,shoulder[2]))
        joint(side+"UpperArm",side+"Shoulder",shoulder)
        joint(side+"LowerArm",side+"UpperArm",elbow)
        joint(side+"Hand",side+"LowerArm",wrist)
    return bones,arms,legs


def _ar_weights(pts,bones,arms,groups):
    """Partition by limb, then blend along local chain coordinates. The
    continuous field gives identical weights at coincident material seams."""
    ids = {name:i for i,(name,parent,p) in enumerate(bones)}
    loc = {name:p for name,parent,p in bones}
    # Signed axial coordinate measured from a joint along the incoming bone.
    def axis(a,b):
        d = _ar_sub(b,a)
        return tuple(x/math.sqrt(_ar_dot(d,d)) for x in d)
    directions = {n:axis(loc[parent],p) for n,parent,p in bones if parent}
    def axial(p,j):
        return _ar_dot(_ar_sub(p,loc[j]),directions[j])
    torso = ["hips","spine","chest","upperChest","neck","head"]
    segments = []
    for side in ("left","right"):
        shoulder,elbow,wrist,_ = arms[side]
        segments.append((side,shoulder,elbow,wrist))
    # Separate accessories high on the head (hair, eyes, glasses) follow
    # its motion even if a few strands fall on the shoulders.
    attached = set()
    for start,end in groups:
        piece = pts[start:end]
        if (min(y for x,y,z in piece)>.73 and max(y for x,y,z in piece)>.91
                and max(abs(x) for x,y,z in piece)<.122):
            attached.update(range(start,end))
    weights = []
    for i,p in enumerate(pts):
        if i in attached:
            weights.append(([ids["head"],0,0,0],[1.,0.,0.,0.]))
            continue
        x,y,z = p
        side,a,b,c = segments[int(x<0)]
        x = abs(x)
        row = {}
        def put(key,w):
            if w>1e-8:
                row[ids[key]] = row.get(ids[key],0)+w
        def dist(u,v):
            d = _ar_sub(v,u)
            f = _ar_clamp(_ar_dot(_ar_sub(p,u),d)/_ar_dot(d,d),0,1)
            return math.sqrt(sum((l-g-f*h)**2 for l,g,h in zip(p,u,d)))
        # Distinguish inside of shoulder from torso using both projected
        # distance to the inferred arm and a soft armpit boundary.
        elbow,wrist = side+"LowerArm",side+"Hand"
        aw = 0
        if x>.042 and y>c[1]-.15:
            r = min(dist(a,b),dist(b,c))
            near = 1-_ar_smooth(.032,.062,r)
            away = _ar_smooth(.121,.155,x)
            aw = _ar_smooth(.043,.116,x)*max(near,away)
        if aw:
            w = _ar_smooth(-.021,.017,axial(p,wrist))
            e = _ar_smooth(-.031,.034,axial(p,elbow))
            upper = _ar_smooth(-.031,.036,_ar_dot(_ar_sub(p,a),directions[elbow]))
            put(wrist,aw*w)
            put(elbow,aw*(1-w)*e)
            put(side+"UpperArm",aw*(1-w)*(1-e)*upper)
            put(side+"Shoulder",aw*(1-w)*(1-e)*(1-upper))
        thigh,knee,ankle,toes = [side+k for k in ("UpperLeg","LowerLeg","Foot","Toes")]
        transition = loc[thigh][1]-.02+.028*_ar_smooth(.018,.096,x)
        lw = (1-aw)*(1-_ar_smooth(transition-.06,transition+.037,y))
        # Avoid a discontinuity at the centre of the pelvis.
        lw *= 1-_ar_smooth(transition-.072,transition+.003,y)*(1-_ar_smooth(0,.024,x))
        if lw:
            t = _ar_smooth(-.017,.018,z-loc[toes][2])*(1-_ar_smooth(.03,.056,y))
            f = 1-_ar_smooth(.034,.092,y)
            k = _ar_smooth(-.039,.045,axial(p,knee))
            put(toes,lw*t)
            put(ankle,lw*(1-t)*f)
            put(knee,lw*(1-t)*(1-f)*k)
            put(thigh,lw*(1-t)*(1-f)*(1-k))
        remain = 1-aw-lw
        for name,next_name in zip(torso,torso[1:]):
            sy = loc[next_name][1]
            width = .025 if next_name in ("neck","head") else .06
            u = _ar_smooth(sy-width,sy+width,y)
            put(name,remain*(1-u))
            remain *= u
        put("head",remain)
        selected = sorted(row,key=row.get,reverse=True)[:4]
        total = sum(row[j] for j in selected)
        amounts = [row[j]/total for j in selected]
        weights.append((selected+[0]*(4-len(selected)),amounts+[0.]*(4-len(amounts))))
    return weights


def autorig(data):
    """Append a world-space skeleton, keeping original nodes, TRS and geometry."""
    _ar_assert(not data.get("skins") and not any("skin" in n for n in data["nodes"]),
               "asset already has a skin; import normally or strip it explicitly first")
    _ar_assert(not data.get("animations"), "start with a static rest pose without node animations")
    scene,vertices = _ar_world(data)
    pts,height,axes,origin,front = _ar_axes(vertices)
    bones,arms,legs = _ar_solve(pts)
    weights = _ar_weights(pts,bones,arms,(g for i,m,groups in scene for g in groups))
    nodes = data["nodes"]
    start = len(nodes)
    index = {name:start+i for i,(name,parent,p) in enumerate(bones)}
    xyz = {name:p for name,parent,p in bones}
    yaw = -math.atan2(axes[0][2],axes[0][0])
    root_rotation = [0.,math.sin(.5*yaw),0.,math.cos(.5*yaw)]
    joint_world = []
    for name,parent,p in bones:
        world = _ar_move(axes+[origin],[x*height for x in p])
        joint_world.append(world)
        parent_id = index[parent] if parent else -1
        if parent:
            nodes[parent_id]["children"].append(index[name])
        t = [x*height for x in _ar_sub(p,xyz[parent])] if parent else list(world)
        nodes.append({"name":name,"parent":parent_id,"children":[],"translation":t,
                      "rotation":[0.,0.,0.,1.] if parent else root_rotation,"scale":[1.,1.,1.]})
    data["roots"].append(start)
    used = set()
    for i,m,groups in scene:
        node = nodes[i]
        if node["mesh"] in used:
            # Instances may have different weights. Share original geometry.
            src = data["meshes"][node["mesh"]]
            node["mesh"] = len(data["meshes"])
            data["meshes"].append(dict(src,primitives=[dict(p) for p in src["primitives"]]))
        used.add(node["mesh"])
        for prim,(a,b) in zip(data["meshes"][node["mesh"]]["primitives"],groups):
            prim["joints"] = [j for j,w in weights[a:b]]
            prim["weights"] = [w for j,w in weights[a:b]]
        matrices = []
        for joint in joint_world:
            # inv(jointWorld) * meshWorld, column major.
            cols = m[:3]+[_ar_sub(m[3],joint)]
            matrices.append([v for j,col in enumerate(cols) for v in
                             [_ar_dot(ax,col) for ax in axes]+[int(j==3)]])
        node["skin"] = len(data["skins"])
        data["skins"].append({"name":"inferred_%d" % i,"skeleton":start,
                              "joints":list(range(start,len(nodes))),"inverseBindMatrices":matrices})
    angles = {side:round(values[3],1) for side,values in arms.items()}
    data["autorig"] = {"height":height,"armDropDegrees":angles,"jointCount":len(bones),
                       "forward":list(axes[2]),"shoeProjection":front}
    data["warnings"].append("Estimated %d-joint humanoid, height %.4g, arm drop L %.1f / R %.1f degrees. "
                            "Inspect shoulder, hip, wrist and knee bends. Rigid hands and head, "
                            "no fingers, facial rig, cloth or twist correctives." %
                            (len(bones),height,angles["left"],angles["right"]))
    return data
