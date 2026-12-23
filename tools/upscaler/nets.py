import torch,torch.nn as nn,torch.nn.functional as F
class SRVGG(nn.Module):
    def __init__(s,nf=64,nc=16,up=4):
        super().__init__(); b=[nn.Conv2d(3,nf,3,1,1),nn.PReLU(nf)]
        for _ in range(nc): b+=[nn.Conv2d(nf,nf,3,1,1),nn.PReLU(nf)]
        b.append(nn.Conv2d(nf,3*up*up,3,1,1)); s.body=nn.ModuleList(b); s.up=up
    def forward(s,x):
        o=x
        for l in s.body:o=l(o)
        return F.pixel_shuffle(o,s.up)+F.interpolate(x,scale_factor=s.up,mode='nearest')
class RDB(nn.Module):
    def __init__(s,nf=64,g=32):
        super().__init__()
        for i in range(5): setattr(s,f'conv{i+1}',nn.Conv2d(nf+i*g,g if i<4 else nf,3,1,1))
    def forward(s,x):
        f=[x]
        for i in range(4): f.append(F.leaky_relu(getattr(s,f'conv{i+1}')(torch.cat(f,1)),0.2))
        return s.conv5(torch.cat(f,1))*0.2+x
class RRDB(nn.Module):
    def __init__(s): super().__init__(); s.rdb1,s.rdb2,s.rdb3=RDB(),RDB(),RDB()
    def forward(s,x): return s.rdb3(s.rdb2(s.rdb1(x)))*0.2+x
class RRDBNet(nn.Module):
    def __init__(s,nb=23):
        super().__init__(); s.conv_first=nn.Conv2d(3,64,3,1,1); s.body=nn.Sequential(*[RRDB() for _ in range(nb)])
        for n in ['conv_body','conv_up1','conv_up2','conv_hr']: setattr(s,n,nn.Conv2d(64,64,3,1,1))
        s.conv_last=nn.Conv2d(64,3,3,1,1)
    def forward(s,x):
        f=s.conv_first(x); f=f+s.conv_body(s.body(f)); L=lambda t:F.leaky_relu(t,0.2)
        f=L(s.conv_up1(F.interpolate(f,scale_factor=2,mode='nearest'))); f=L(s.conv_up2(F.interpolate(f,scale_factor=2,mode='nearest')))
        return s.conv_last(L(s.conv_hr(f)))
def teacher(n):
    m={'realesr-animevideov3':lambda:SRVGG(64,16),'realesr-general-x4v3':lambda:SRVGG(64,32),'realesr-general-wdn-x4v3':lambda:SRVGG(64,32),'RealESRGAN_x4plus_anime_6B':lambda:RRDBNet(6),'RealESRGAN_x4plus':lambda:RRDBNet(23)}[n]()
    d=torch.load(f'w/{n}.pth',map_location='cpu',weights_only=True); m.load_state_dict(d.get('params_ema',d.get('params',d))); return m.eval()
