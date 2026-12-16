"""Run with python3 tools/test-sw-import.py. Offline synthetic fixtures."""
import base64
import json
import math
import random
import runpy
import struct
import tempfile
import unittest
from pathlib import Path

D=Path(__file__).resolve().parent
code=runpy.run_path(str(D/"sw_import.py"))
autorig=runpy.run_path(str(D/"sw_autorig.py"))["autorig"]
PNG=base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=")

Importer=code["Importer"]
def trs(node):
    x,y,z,w=node["rotation"]
    s=node["scale"]
    t=node["translation"]
    a=[[1-2*y*y-2*z*z, 2*x*y-2*w*z, 2*x*z+2*w*y],
       [2*x*y+2*w*z, 1-2*x*x-2*z*z, 2*y*z-2*w*x],
       [2*x*z-2*w*y, 2*y*z+2*w*x, 1-2*x*x-2*y*y]]
    return [a[r][c]*s[c] if r<3 else 0 for c in range(3) for r in range(4)]+t+[1]

def close(a,b,limit=1e-6):
    diff=max(abs(x-y) for x,y in zip(a,b))
    assert diff<limit,(diff,a,b)

class Tests(unittest.TestCase):
    def setUp(self):
        td=tempfile.TemporaryDirectory(prefix="import-trial-")
        self.addCleanup(td.cleanup)
        self.root=Path(td.name)
        self.folder=self.root/"source"
        self.folder.mkdir()
        self.file=self.folder/"example.gltf"
        self.output=self.root/"output"

    def build(self, doc):
        self.file.write_text(json.dumps({"asset":{"version":"2.0"},**doc}))
        return Importer(self.file).save(self.output)

    def glb(self):
        # Interleaved mixed integer/float rows, matrix transform, embedded PNG.
        raw=b"".join(struct.pack("<3f8B",*v,0,1,0,0,192,63,0,0) for v in
                     [(0,0,0),(1,0,0),(0,1,0)])
        t=dict(asset={"version":"2.0"},
            nodes=[dict(name="root",children=[1]),dict(name="joint"),
                   dict(mesh=0,skin=0,matrix=[0,2,0,0, -1,0,0,0, 0,0,3,0, 1,2,3,1])],
            skins=[dict(joints=[0,1])],
            meshes=[dict(primitives=[dict(attributes=dict(POSITION=0,JOINTS_0=1,WEIGHTS_0=2),material=0)])],
            images=[dict(mimeType="image/png",bufferView=1)],
            materials=[dict(pbrMetallicRoughness=dict(baseColorTexture={"index":0}))],
            textures=[dict(source=0)],
            buffers=[dict(byteLength=len(raw)+len(PNG))],
            bufferViews=[dict(buffer=0,byteLength=len(raw),byteStride=20),
                         dict(buffer=0,byteOffset=len(raw),byteLength=len(PNG))],
            accessors=[dict(bufferView=0,type="VEC3",componentType=5126,count=3),
                       dict(bufferView=0,type="VEC4",componentType=5121,count=3,byteOffset=12),
                       dict(bufferView=0,type="VEC4",componentType=5121,count=3,byteOffset=16,normalized=True)])
        def chunk(name,data,pad):
            content=data+pad*((-len(data))%4)
            return struct.pack("<I4s",len(content),name)+content
        data=chunk(b"JSON",json.dumps(t).encode(),b" ")+chunk(b"BIN\0",raw+PNG,b"\0")
        self.file.write_bytes(struct.pack("<4sII",b"glTF",2,len(data)+12)+data)
        return Importer(self.file)

    def test_glb(self):
        src=self.glb()
        d=src.save(self.output)
        self.assertEqual(len(d["skins"][0]["inverseBindMatrices"]),2)
        self.assertEqual((self.output/d["materials"][0]["baseColorMap"]).read_bytes(),PNG)
        p=d["meshes"][0]["primitives"][0]
        close(p["weights"][0],[192/255,63/255,0,0])
        self.assertEqual(p["indices"],[0,1,2])
        self.assertEqual(p["joints"][1],[0,1,0,0])
        close(trs(d["nodes"][2]),src.doc["nodes"][2]["matrix"])

    def test_decompose(self):
        rnd=random.Random(17)
        for i in range(600):
            t=[rnd.uniform(-1,1) for _ in range(3)]
            q=code["unit"]([rnd.uniform(-1,1) for _ in range(4)])
            s=[rnd.choice([-2.2,0.,1.,.02,-1.]) for _ in range(3)]
            a=trs(dict(translation=t,rotation=q,scale=s))
            p,r,k=code["decompose"](a)
            close(trs(dict(translation=p,rotation=r,scale=k)),a)

    def test_bare_animation(self):
        data=struct.pack("<2f18f",0,2,*range(18))
        uri="data:application/octet-stream;base64,"+base64.b64encode(data).decode()
        r=self.build(dict(nodes=[dict(children=[1]),dict(name="joint")],skins=[dict(joints=[1])],
                  buffers=[dict(byteLength=len(data),uri=uri)],
                  bufferViews=[dict(buffer=0,byteLength=len(data))],
                  accessors=[dict(bufferView=0,componentType=5126,type="SCALAR",count=2),
                             dict(bufferView=0,byteOffset=8,componentType=5126,type="VEC3",count=6)],
                  animations=[dict(channels=[dict(sampler=0,target=dict(node=1,path="translation"))],
                                   samplers=[dict(input=0,output=1,interpolation="CUBICSPLINE")])]))
        assert r["nodes"][1]["parent"]==0
        assert not r["meshes"]
        assert r["roots"]==[0]
        assert r["skins"][0]["inverseBindMatrices"]==[code["IDENTITY"]]
        assert r["animations"][0]["channels"][0]["values"][4]==[12,13,14]
        assert r["animations"][0]["duration"]==2

    def test_texture_sparse_and_interleaved(self):
        payload=PNG
        (self.folder/"albedo.png").write_bytes(payload)
        a=struct.pack("<4B6f",1,2,0,0,1,0,0,0,1,0)
        b=struct.pack("<12B",255,0,0,0,0,255,0,0,0,0,255,0)
        (self.folder/"my bin.bin").write_bytes(a+b)
        m=self.build(dict(nodes=[dict(mesh=0)],buffers=[dict(uri="my%20bin.bin",byteLength=len(a+b))],
           bufferViews=[dict(buffer=0,byteLength=2),dict(buffer=0,byteOffset=4,byteLength=24),
                        dict(buffer=0,byteOffset=28,byteLength=12,byteStride=4)],
           accessors=[dict(type="VEC3",count=3,componentType=5126,sparse=dict(count=2,
               indices=dict(bufferView=0,componentType=5121),values=dict(bufferView=1))),
               dict(type="VEC3",count=3,componentType=5121,bufferView=2,normalized=True)],
           images=[dict(uri="albedo.png")],textures=[dict(source=0)],
           materials=[dict(normalTexture={"index":0},occlusionTexture={"index":0},
                           emissiveTexture={"index":0},pbrMetallicRoughness=dict(
                            baseColorTexture={"index":0},metallicRoughnessTexture={"index":0}))],
           meshes=[dict(primitives=[dict(attributes=dict(POSITION=0,COLOR_0=1),material=0)])]))
        prim=m["meshes"][0]["primitives"][0]
        assert prim["positions"]==[[0,0,0],[1,0,0],[0,1,0]]
        assert prim["colors"]==[[1,0,0,1],[0,1,0,1],[0,0,1,1]]
        assert prim["normals"]==[[0,0,1]]*3
        for channel in ["normal","occlusion","emissive","baseColor","metallicRoughness"]:
            assert (self.output/m["materials"][0][channel+"Map"]).read_bytes()==payload

    def test_input_boundaries(self):
        external=self.root/"secret"
        external.write_bytes(b"xxxx")
        (self.folder/"external").symlink_to(external)
        for uri in ["external","../secret","%2E%2E%2Fsecret","http://test.local/example",
                    "file:///etc/passwd",str(external.resolve()),"C:/bad",r"..\secret","%00"]:
            with self.assertRaises(ValueError):
                self.build(dict(buffers=[dict(uri=uri,byteLength=4)]))

    def test_output_and_rollback(self):
        self.output.mkdir()
        sentinel=self.root/"safe.json"
        sentinel.write_text("sentinel")
        (self.output/"asset.json").symlink_to(sentinel)
        with self.assertRaises(FileExistsError):
            self.glb().save(self.output)
        assert sentinel.read_text()=="sentinel"
        assert not (self.output/"image_0.png").exists()

    def test_invalid(self):
        for d in [dict(nodes=[{"children":[0]}]),dict(nodes=[{"children":[-1]}]),
                  dict(nodes=[{"rotation":[0]*4}]),dict(extensionsRequired=["KHR_draco_mesh_compression"]),
                  dict(meshes=[{"primitives":[dict(attributes={"POSITION":0})]}],
                       accessors=[dict(type="VEC3",componentType=5126,count=1000000000)])]:
            with self.assertRaises(ValueError):self.build(d)
        for malformed in [b"glTF",b"glTF"+struct.pack("<II",2,10000),b"glTF"+struct.pack("<II",2,20)+b"xxxxxxxx"]:
            with self.assertRaises(ValueError):code["parse"](malformed)


def model(drop):
    """Connected rings on six mannequin sections. Y-up, world root rotated."""
    points,indices=[],[]
    def rings(section,n,steps=16):
        for i in range(n):
            for j in range(steps):
                a=2*math.pi*j/steps
                points.append(section(i/(n-1),math.sin(a),math.cos(a)))
                if i:
                    k=len(points)-1
                    r=k+1 if j+1<steps else k+1-steps
                    indices.extend([k,r,k-steps,r,r-steps,k-steps])
    rings(lambda t,s,c:[.092*s,.47+.37*t,.058*c],28)
    rings(lambda t,s,c:[.047*s,.85+.15*t,.055*c],13)
    cos,sin=math.cos(math.radians(drop)),math.sin(math.radians(drop))
    for side in (-1,1):
        rings(lambda t,s,c:[side*(.1+.388*cos*t+.023*s*sin),.808-.388*t*sin+.023*s*cos,.026*c],28)
        rings(lambda t,s,c:[side*(.094-.038*t+.031*s),.037+.485*t,.035*c],22)
        rings(lambda t,s,c:[side*(.094+.034*s),.052*t,.042+.078*c],7)
    base=dict(name="base",rotation=[0,math.sin(.45),0,math.cos(.45)],scale=[1.81]*3,
              translation=[2.,-1.,.7],parent=-1,children=[1])
    node=dict(name="shape",rotation=[0,0,0,1],scale=[1,1,1],translation=[.05,0,.2],
              parent=0,children=[],mesh=0)
    return dict(nodes=[base,node],roots=[0],meshes=[dict(primitives=[dict(positions=points,indices=indices)])],
                skins=[],animations=[],warnings=[])


class RigTests(unittest.TestCase):
    def test_rotated_a_and_t_poses(self):
        def multiply(a,b):
            return [sum(a[k*4+i]*b[j*4+k] for k in range(4)) for j in range(4) for i in range(4)]
        for angle in [0,24,45,57]:
            d=model(angle)
            original=trs(d["nodes"][1])
            root=trs(d["nodes"][0])
            self.assertIs(autorig(d),d)
            self.assertEqual(original,trs(d["nodes"][1]))
            self.assertEqual(root,trs(d["nodes"][0]))
            for measured in d["autorig"]["armDropDegrees"].values():
                self.assertLess(abs(measured-angle),6)
            p=d["meshes"][0]["primitives"][0]
            skin=d["skins"][0]
            self.assertTrue(all(abs(sum(w)-1)<1e-7 and min(w)>=0 for w in p["weights"]))
            self.assertTrue(all(len(row)==4 and max(row)<len(skin["joints"]) for row in p["joints"]))
            world={}
            for i,bind in zip(skin["joints"],skin["inverseBindMatrices"]):
                node=d["nodes"][i]
                local=trs(node)
                world[i]=local if node["parent"]<0 else multiply(world[node["parent"]],local)
                close(multiply(world[i],bind),multiply(root,original))
            # Extreme points should move with opposite hands.
            for side,sign in [("left",1),("right",-1)]:
                index=max(range(len(p["positions"])),key=lambda i:sign*p["positions"][i][0])
                joint=skin["joints"][p["joints"][index][0]]
                self.assertEqual(d["nodes"][joint]["name"],side+"Hand")

    def test_rejects_unsuitable_shapes(self):
        d=model(30)
        autorig(d)
        with self.assertRaisesRegex(ValueError,"skin"):
            autorig(d)
        d=model(30)
        for v in d["meshes"][0]["primitives"][0]["positions"]:
            v[2]=0
        with self.assertRaises(ValueError):
            autorig(d)
        d=model(30)
        d["animations"].append({})
        with self.assertRaisesRegex(ValueError,"animation"):
            autorig(d)
        with self.assertRaises(ValueError):
            autorig(model(87))


if __name__=="__main__":
    unittest.main()
