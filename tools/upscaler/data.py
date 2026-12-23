import numpy as np, torch, glob
from nets import teacher
from target import both
t=teacher('realesr-general-wdn-x4v3').to('mps').half()
np.random.seed(1); X,Y=[],[]
N=80
import time; t0=time.time()
with torch.no_grad():
    for f in sorted(glob.glob('frames/*.npy')):
        print(f,len(X),round(time.time()-t0),flush=True); torch.mps.empty_cache()
        for im in np.load(f):
            h,w,_=im.shape
            # whole-frame teacher output, so borders inside the picture have their context
            i=torch.from_numpy(im.copy()).permute(2,0,1)[None].to('mps').float()/255
            y=(both(t(i.half()).float().clamp(0,1),i)*255).round().byte()[0].permute(1,2,0).cpu().numpy()
            got=0
            for _ in range(8):
                a,b=np.random.randint(0,h-N+1),np.random.randint(0,w-N+1); c=im[a:a+N,b:b+N]
                if len(np.unique(c.reshape(-1,3)[::7],axis=0))<10: continue
                X.append(c.copy()); Y.append(y[a*4:(a+N)*4,b*4:(b+N)*4].copy()); got+=1
                if got==3: break
np.save('X.npy',np.stack(X)); np.save('Y.npy',np.stack(Y)); print(len(X))
