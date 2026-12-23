"""train.py FEATURES LAYERS MINUTES OUT.pt : teaches a small network to copy the reference pictures of
data.py. Each 3x3 layer is trained as a wide pair of layers plus a shortcut and folded into one plain
convolution on every step (as in SESR), which small networks learn from far better."""
import sys, time, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from nets import SRVGG
nf, nc, mins, out = int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
d = 'mps'; torch.manual_seed(0); np.random.seed(0)
class Wide(nn.Module):
    def __init__(s, i, o, m, skip):
        super().__init__(); s.a = nn.Parameter(torch.randn(m, i, 3, 3) * (1 / (9 * i)) ** .5); s.b = nn.Parameter(torch.randn(o, m) * (1 / m) ** .5 * (.3 if skip else 1)); s.bias = nn.Parameter(torch.zeros(o)); s.slope = nn.Parameter(torch.full((o,), .25))
        s.register_buffer('eye', torch.zeros(o, i, 3, 3)); 
        if skip:
            for k in range(o): s.eye[k, k, 1, 1] = 1
    def weight(s): return torch.einsum('om,mihw->oihw', s.b, s.a) + s.eye
class Net(nn.Module):
    def __init__(s):
        super().__init__(); s.l = nn.ModuleList([Wide(3, nf, 128, False)] + [Wide(nf, nf, 192, True) for _ in range(nc)] + [Wide(nf, 48, 192, False)]); s.l[-1].b.data *= .1
    def forward(s, x):
        o = x
        for k, l in enumerate(s.l):
            o = F.conv2d(o, l.weight(), l.bias, padding=1)
            if k <= nc: o = F.prelu(o, l.slope)
        return F.pixel_shuffle(o, 4) + F.interpolate(x, scale_factor=4, mode='nearest')
    def fold(s):
        n = SRVGG(nf, nc); v = []
        for k, l in enumerate(s.l): v += [l.weight(), l.bias] + ([l.slope] if k <= nc else [])
        n.load_state_dict({a: b.detach().cpu() for a, b in zip(n.state_dict(), v)}); return n
X = torch.from_numpy(np.load('X.npy')).to(d).permute(0, 3, 1, 2); Y = torch.from_numpy(np.load('Y.npy')).to(d).permute(0, 3, 1, 2); n = len(X)
val = torch.arange(0, n, n // 32)[:32]; tr = np.setdiff1d(np.arange(n), val.numpy())
net, ema = Net().to(d), Net().to(d); ema.load_state_dict(net.state_dict()); opt = torch.optim.AdamW(net.parameters(), 1e-3, betas=(.9, .99), weight_decay=1e-5)
grad = lambda a: (a[..., 1:, :] - a[..., :-1, :], a[..., :, 1:] - a[..., :, :-1])
def loss(o, x, y):
    # Most of a picture is right as it stands. What counts is where the reference departs from plain pixels.
    w = 1 + 10 * (y - F.interpolate(x, scale_factor=4, mode='nearest')).abs().mean(1, keepdim=True); w = w / w.mean()
    l = ((o - y).abs() * w).mean()
    for a, b in zip(grad(o), grad(y)): l = l + .8 * (a - b).abs().mean()
    return l + .15 * (F.avg_pool2d(o, 4) - F.avg_pool2d(y, 4)).abs().mean()
xv, yv = X[val].float() / 255, Y[val].float() / 255; T = mins * 60; t0 = time.time(); i = 0; last = 0
while (t := time.time() - t0) < T:
    p = t / T
    for g in opt.param_groups: g['lr'] = 1.5e-3 * min(1, (i + 1) / 300) * (.01 + .99 * .5 * (1 + np.cos(np.pi * p)))
    ix = torch.from_numpy(np.random.choice(tr, 16)).to(d); a, b = np.random.randint(0, 17, 2) * 2; x = X[ix, :, a:a + 48, b:b + 48].float() / 255; y = Y[ix, :, a * 4:(a + 48) * 4, b * 4:(b + 48) * 4].float() / 255
    if np.random.rand() < .5: x, y = x.flip(3), y.flip(3)
    if np.random.rand() < .3: q = torch.randperm(3); x, y = x[:, q], y[:, q]
    l = loss(net(x), x, y); opt.zero_grad(); l.backward(); nn.utils.clip_grad_norm_(net.parameters(), .5); opt.step(); i += 1
    if i % 5 == 0:
        with torch.no_grad(): torch._foreach_lerp_(list(ema.parameters()), list(net.parameters()), .015)
    if t - last > 60:
        last = t
        with torch.no_grad():
            o = torch.cat([ema(xv[j:j + 8]) for j in range(0, 32, 8)]); s = -10 * np.log10(((o - yv) ** 2).mean().item()); hf = sum((a.abs().mean() / b.abs().mean()).item() for a, b in zip(grad(o), grad(yv))) / 2
            k = 1 - ((F.avg_pool2d(o, 4) - xv) ** 2).mean().item() / ((xv - F.avg_pool2d(xv, 3, 1, 1)) ** 2).mean().item()
        print(f'{t / 60:.1f}m it {i} psnr {s:.2f} detail {hf:.3f} kept {k:.3f}', flush=True); torch.save(ema.fold().state_dict(), out)
torch.save(ema.fold().state_dict(), out)
