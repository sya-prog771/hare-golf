#!/usr/bin/env python3
"""body/arm.json・leg.json を作る。
元データ: npm @dagno/anatomy-model 0.1.2（BodyParts3D 4.0, (c) DBCLS, CC BY 4.0）の model/ フォルダ
使い方: pip install numpy scipy trimesh; python3 tools/build_body_model.py <model フォルダ> [出力先] [arm|leg]
左の腕・脚を取り出して左右反転（右側にする）、なめらかに細分化し、
筋ごとに中心線・腱の割合・すき間の影(AO)を付けて量子化する。"""
import sys,json,gzip,base64,os
import numpy as np, trimesh
from scipy.spatial import cKDTree
D=sys.argv[1]; OUT=sys.argv[2] if len(sys.argv)>2 else 'body'
A=json.load(open(D+'/atlas.json')); chunks={}; P={p['id']:p for p in A['parts']}
def raw(i):
    p=P[i]; c=p['chunk']
    if c not in chunks: chunks[c]=gzip.open(D+'/'+A['chunks'][c]['gzip']).read()
    b=chunks[c]
    v=np.frombuffer(b,'<f4',p['vertexCount']*3,p['positions']).reshape(-1,3).astype(float)*[-1,1,1]
    f=np.frombuffer(b,'<u4',p['indexCount'],p['indices']).reshape(-1,3).astype(int)[:,::-1]
    return trimesh.Trimesh(v,f,process=True)

R=lambda a,b,s='M':[f'FJ{n}{s}' for n in range(a,b+1)]
SKIP={'FJ1471M','FJ1466M','FJ1447M','FJ1464M','FJ1456M','FJ1459M','FJ1454M','FJ1446M'}
LIMB={
 'arm':{'bone':['FJ3237','FJ3262','FJ3277','FJ3279','FJ3286']+['FJ%d'%n for n in(3183,3184,3186,3187,3188,3240,3243,3246,3249,3252,3257,3261,3268,3276,3278,3283,3284,3285,3291,3296,3297,3299,3313,3314,3316,3317,3318)],
        'muscle':[i for i in R(1467,1518) if i not in SKIP],'hand':lambda m:m.bounds[1][1]<.90},
 'leg':{'bone':['FJ3259','FJ3260','FJ3275','FJ3282','FJ3288','FJ3256','FJ3258','FJ3264','FJ3267','FJ3271','FJ3280','FJ3307','FJ3266','FJ3270']+['FJ%d'%n for n in(3179,3180,3181,3182,3185,3241,3244,3247,3250,3253,3293,3294,3295,3298,3311,3312,3315,3328,3329)],
        'muscle':[i for i in R(1383,1445) if i in P and i not in('FJ1422M','FJ1426M','FJ1428M')],'hand':lambda m:m.bounds[1][1]<.08}}
K=16
def thickness(m,v,n):
    """各頂点から内側へ光線を飛ばし、反対側までの厚み"""
    T=m.triangles; a=T[:,0]; e1=T[:,1]-a; e2=T[:,2]-a; out=np.full(len(v),.02)
    for i in range(0,len(v),256):
        o=v[i:i+256]-n[i:i+256]*1e-5; d=-n[i:i+256]
        h=np.cross(d[:,None],e2[None]); det=(h*e1).sum(-1); det[abs(det)<1e-16]=1e-16
        s=o[:,None]-a[None]; u=(s*h).sum(-1)/det; q=np.cross(s,e1[None]); w=(d[:,None]*q).sum(-1)/det
        t=(q*e2[None]).sum(-1)/det; t[(u<0)|(w<0)|(u+w>1)|(t<2e-4)]=9
        r=t.min(1); out[i:i+256]=np.where(r<9,r,.02)
    return out
def smooth(m):
    """Loop 細分化。非多様体のときは、法線に沿って中点をふくらませる細分化で代える"""
    try: return trimesh.Trimesh(*trimesh.remesh.subdivide_loop(m.vertices,m.faces,1),process=True)
    except ValueError: pass
    v,n,f=m.vertices,m.vertex_normals,m.faces
    e=np.sort(f[:,[0,1,1,2,2,0]].reshape(-1,2),axis=1); u,inv=np.unique(e,axis=0,return_inverse=True)
    a,b=u.T; d=v[b]-v[a]; mid=(v[a]+v[b])/2+((d*n[a]).sum(1)[:,None]*n[a]-(d*n[b]).sum(1)[:,None]*n[b])/8*1.0
    i=inv.reshape(-1,3)+len(v); A,B,C=f.T; x,y,z=i.T
    return trimesh.Trimesh(np.vstack([v,mid]),np.vstack([np.c_[A,x,z],np.c_[x,B,y],np.c_[z,y,C],np.c_[x,y,z]]),process=True)
b64=lambda a:base64.b64encode(a.tobytes()).decode()
for limb,cfg in LIMB.items():
    if len(sys.argv)>3 and limb!=sys.argv[3]: continue
    ms=[]
    for kind in('bone','muscle'):
        for i in cfg[kind]:
            m=raw(i); small=cfg['hand'](m)
            if len(m.faces)<(3000 if kind=='muscle' else 1200) and not small:
                m=smooth(m)
            if m.volume<0: m.invert()
            ms.append((i,kind,m))
    pts=np.vstack([m.vertices for _,_,m in ms]); own=np.concatenate([np.full(len(m.vertices),k) for k,(_,_,m) in enumerate(ms)])
    # 密度の差をならすため 3mm 格子で間引く
    _,ix=np.unique(np.c_[np.round(pts/.003).astype(int),own],axis=0,return_index=True); pts=pts[ix]; own=own[ix]
    tree=cKDTree(pts); out=[]; Rr=.022
    for k,(i,kind,m) in enumerate(ms):
        v=m.vertices; n=m.vertex_normals
        ao=np.zeros(len(v))
        for a,nb in enumerate(tree.query_ball_point(v+n*.001,Rr)):
            nb=np.array(nb,int); nb=nb[own[nb]!=k]
            if len(nb):
                d=pts[nb]-v[a]; l=np.linalg.norm(d,axis=1)+1e-5; ao[a]=(np.clip(d@n[a]/l,0,1)*(1-np.clip(l/Rr,0,1))).sum()
        ao=np.exp(-ao/22)
        o={'id':i,'name':P[i]['name'],'kind':kind}
        if kind=='muscle':
            c=v.mean(0); ax=np.linalg.svd(v-c,full_matrices=False)[2][0]
            if abs(ax[1])>.45: ax=ax*-np.sign(ax[1])        # 上から下へ
            else: ax=ax*-np.sign(ax[0])                      # 内側から外側へ
            t=(v-c)@ax; s=(t-t.min())/np.ptp(t); th=thickness(m,v,n)
            g=np.linspace(0,1,K); C=[];TH=[];RR=[]
            for x in g:
                w=np.exp(-((s-x)/.045)**2)+1e-9; w/=w.sum(); C.append(w@v)
            C=np.array(C)
            for x in g:
                w=np.exp(-((s-x)/.045)**2)+1e-9; w/=w.sum()
                j=np.argsort(th); TH.append(th[j][np.searchsorted(np.cumsum(w[j]),.6)])
                cc=np.array([np.interp(s,g,C[:,q]) for q in range(3)]).T; dd=v-cc; dd-=np.outer(dd@ax,ax); RR.append(np.sqrt(w@(dd**2).sum(1)))
            TH=np.array(TH); rel=TH/TH.max(); q=np.clip((.50-rel)/.27,0,1); ten=q*q*(3-2*q)
            o['c']=np.round(C,5).ravel().tolist(); o['r']=np.round(RR,5).tolist(); o['t']=np.round(ten,2).tolist()
            o['s']=b64(np.round(s*65535).astype('<u2'))
        lo,hi=v.min(0),v.max(0)
        o.update(lo=np.round(lo,5).tolist(),hi=np.round(hi,5).tolist(),n=len(v),p=b64(np.round((v-lo)/(hi-lo)*65535).astype('<u2')),a=b64(np.round(ao*255).astype('u1')),f=b64(m.faces.astype('<u2')))
        out.append(o)
    json.dump({'credit':'BodyParts3D, (c) The Database Center for Life Science, CC BY 4.0. Modified.','parts':out},open(f'{OUT}/{limb}.json','w'),separators=(',',':'))
    print(limb,len(out),sum(len(m.vertices) for *_,m in ms),sum(len(m.faces) for *_,m in ms),os.path.getsize(f'{OUT}/{limb}.json'))
