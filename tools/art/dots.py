"""What the two scenes' scripts share: cutting a drawn piece out of its magenta, bringing it down
to the size of the scene's dots, and tones."""

import numpy as np
from PIL import Image


def big(v, size):
    """`v` at another size: averaged on the way down, smooth on the way up."""
    return np.array(
        Image.fromarray(np.ascontiguousarray(v).astype("float32"), "F").resize(
            size, Image.BOX if size[0] < v.shape[1] else Image.BICUBIC
        )
    )


def curve(lo, hi, gam=1.0):
    """Tones brought into lo..hi. A `gam` over 1 darkens the middle ones, which leaves edges of light on dark shapes."""
    return lambda g: lo + (hi - lo) * np.clip(g, 0, 1) ** gam


def raw(path, box=None, flip=False):
    im = np.asarray(Image.open(path).convert("RGB")).astype(float) / 255
    if box:
        im = im[box[1] : box[3], box[0] : box[2]]
    return im[:, ::-1] if flip else im


def cover(im, most):
    """1 where something is drawn, 0 where the magenta shows."""
    return (np.minimum(im[..., 0], im[..., 2]) - im[..., 1] < most).astype(float)
