import torch, torch.nn.functional as F
def lum(x): return (x*x.new_tensor([.3,.59,.11])[None,:,None,None]).sum(1,keepdim=True)
def spread(x,k=3):
    p=k//2; y=F.pad(lum(x),(p,)*4,mode='replicate'); m=F.avg_pool2d(y,k,1); return (F.avg_pool2d(y*y,k,1)-m*m).clamp(0).add(1e-6).sqrt()
def keep(o,x,base=.12,gain=4.,n=10,mode='bicubic'):
    """Gives back what the network rubbed out: where the source has more contrast than the result, shrinking
    the result must give the source again. Where the network only cleaned up an edge, its line stands."""
    s=spread(x); t=spread(F.avg_pool2d(o,4)); w=(base+gain*(1-t/s-.04)).clamp(0,1); w=F.max_pool2d(w,3,1,1)*.5+w*.5
    goal=F.avg_pool2d(o,4)*(1-w)+x*w
    # Nothing may leave the range of colours around it, which is what rings around outlines are.
    up=lambda v:F.interpolate(v,scale_factor=4,mode='nearest'); q=F.pad(x,(1,)*4,mode='replicate')
    lo,hi=torch.minimum(up(-F.max_pool2d(-q,3,1)),o),torch.maximum(up(F.max_pool2d(q,3,1)),o)
    for _ in range(n): o=(o+F.interpolate(goal-F.avg_pool2d(o,4),scale_factor=4,mode=mode)).clamp(0,1).clamp(lo,hi)
    return o

def both(o,x,gain=4.):
    """Half square pixels, half soft ones: restored specks keep corners without turning into tiles."""
    return keep(o,x,gain=gain)*.5+keep(o,x,gain=gain,mode='nearest',n=1)*.5
