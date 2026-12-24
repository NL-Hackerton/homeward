"""Differentiable lost-person walk.

A person is a probability distribution over (cell, heading). Every step of the walk moves that
distribution to the eight neighbouring cells with a learned policy that looks at the terrain, and a
learned share of it comes to rest. The resting distribution after the last step is the search map.
Everything is differentiable, so the policy is trained directly on where people were really found.
"""
import math
import torch
import torch.nn as nn
import torch.nn.functional as F

DIRS = [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]  # row, column; clockwise from north
STEP = torch.tensor([math.hypot(*d) for d in DIRS])
MOVE = ["uphill", "downhill", "steep", "to_road", "to_trail", "to_stream", "to_rail", "water", "to_wood", "to_rock", "to_wet", "to_built", "along_way", "along_stream", "toward_low", "toward_high"]
REST = ["on_road", "on_trail", "on_stream", "slope", "low_ground", "high_ground", "near_way", "wood", "rock", "built", "junction"]


def shift(x, d):
    """Value of the neighbour in direction d, for every cell."""
    r, c = DIRS[d]
    return torch.roll(x, (-r, -c), (-2, -1))


def pool(x, k):
    return F.avg_pool2d(x[:, None], k, 1, k // 2, count_include_pad=False)[:, 0]


def features(g):
    """g: dict of (B, N, N) tensors. Returns move features (B, 8, F, N, N) and rest features (B, G, N, N)."""
    dem, water = g["dem"], (g["water"] > 0.5).float()
    way = torch.maximum(g["road"], g["trail"])
    rel = (dem - pool(dem, 11)) / 50.0  # height above the surrounding kilometre
    low, high = torch.relu(-rel).clamp(max=3), torch.relu(rel).clamp(max=3)
    mv = []
    for d in range(8):
        s = (shift(dem, d) - dem) / (100.0 * STEP[d].item())
        s = s.clamp(-1.5, 1.5)
        mv.append(torch.stack([
            torch.relu(s) * 4, torch.relu(-s) * 4, torch.relu(s.abs() - 0.5) * 4,
            shift(g["road"], d), shift(g["trail"], d), shift(g["stream"], d), shift(g["rail"], d), shift(water, d),
            shift(g["wood"], d), shift(g["rock"], d), shift(g["wet"], d), shift(g["built"], d),
            way * shift(way, d), g["stream"] * shift(g["stream"], d),
            shift(low, d) - low, shift(high, d) - high], 1))
    gy = (torch.roll(dem, -1, -2) - torch.roll(dem, 1, -2)) / 200
    gx = (torch.roll(dem, -1, -1) - torch.roll(dem, 1, -1)) / 200
    slope = torch.sqrt(gx ** 2 + gy ** 2 + 1e-6).clamp(max=1.5) * 2
    near = F.max_pool2d(way[:, None], 5, 1, 2)[:, 0]
    rest = torch.stack([g["road"], g["trail"], g["stream"], slope, low, high, near, g["wood"], g["rock"], g["built"], g["stream"] * way], 1)
    return torch.stack(mv, 1), rest


class Walk(nn.Module):
    """K latent walker types share the terrain but not the policy (for example route followers and cross-country walkers)."""

    def __init__(self, types=2, steps=160):
        super().__init__()
        self.steps, self.types = steps, types
        self.move = nn.Parameter(torch.zeros(types, len(MOVE)))
        self.turn = nn.Parameter(torch.tensor([0.0, -0.7, -1.6, -2.4, -3.0]).repeat(types, 1))  # by turn angle, 0 to 180 degrees
        self.rest = nn.Parameter(torch.zeros(types, len(REST)))
        self.rest0 = nn.Parameter(torch.linspace(-3.2, -4.2, types))
        self.rest_t = nn.Parameter(torch.zeros(types))
        self.mix = nn.Parameter(torch.zeros(types))
        with torch.no_grad():
            self.move[:, 7] = -4.0
        a = torch.tensor([[min((i - j) % 8, (j - i) % 8) for j in range(8)] for i in range(8)])
        self.register_buffer("angle", a)

    def policy(self, mv):
        """log-score of moving in direction d for each type: (K, B, 8, N, N)"""
        return torch.einsum("kf,bdfij->kbdij", self.move, mv)

    def forward(self, mv, rest, start=None, trace=None):
        B, _, _, N, _ = mv.shape
        K, dev = self.types, mv.device
        if start is None:
            start = torch.zeros(B, N, N, device=dev)
            start[:, N // 2 - 1:N // 2 + 1, N // 2 - 1:N // 2 + 1] = 0.25
        turn = self.turn[:, self.angle]  # K, from, to
        score = self.policy(mv)
        # probability of leaving in direction `to` having arrived in direction `from`
        logits = score[:, :, None] + turn[:, None, :, :, None, None]
        pi = torch.softmax(logits, 3)  # K, B, from, to, N, N
        h = torch.einsum("kg,bgij->kbij", self.rest, rest)
        w = torch.softmax(self.mix, 0)
        p = w[:, None, None, None, None] * start[None, :, None].expand(K, B, 8, N, N) / 8
        done = torch.zeros(K, B, N, N, device=dev)
        inner = torch.zeros(N, N, device=dev); inner[1:-1, 1:-1] = 1
        for t in range(self.steps):
            stop = torch.sigmoid(self.rest0[:, None, None, None] + h + self.rest_t[:, None, None, None] * (t / self.steps * 4))
            if t < 2:
                stop = stop * 0
            q = p * stop[:, :, None]
            done = done + q.sum(2)
            p = p - q
            out = torch.einsum("kbfij,kbftij->kbtij", p, pi)
            p = torch.stack([torch.roll(out[:, :, d], DIRS[d], (-2, -1)) for d in range(8)], 2) * inner
            if trace is not None:
                trace.append((done.sum(0) + p.sum((0, 2))).detach())
        done = done + p.sum(2)
        return done.sum(0)  # B, N, N
