/**
 * A slice of real moving water in the visitor's browser. Written for this lab from the published FLIP method (Zhu and Bridson, 2005):
 * particles carry the water, a grid keeps it from squeezing. No library, no React. Metres and seconds throughout.
 * It is flat: nothing varies into the screen. It has no surface tension and no air, so it says nothing about fine spray.
 */
const FLIP = 0.95;          // the rest is smoothed, which calms noise and costs a little energy
const PER_CELL = 2;         // particles along each side of a cell

export type Ball = { x: number; y: number; vx: number; vy: number; r: number };
export type Tank = {
  wide: number; high: number; cell: number;
  solid: (x: number, y: number) => boolean;      // fixed walls, tested at cell centres
  water: (x: number, y: number) => boolean;      // where the water starts
  room?: number;                                 // most particles there will ever be, if more are poured in
};

export class Water {
  readonly nx: number; readonly ny: number; readonly h: number;
  n: number;                                      // particles
  readonly area: number;                          // m² of water each one stands for
  px: Float64Array; py: Float64Array;
  private vx: Float64Array; private vy: Float64Array;
  private u: Float64Array; private v: Float64Array; private u0: Float64Array; private v0: Float64Array;
  private wu: Float64Array; private wv: Float64Array;
  private wall: Uint8Array; private solid: Uint8Array; private wet: Uint8Array; private count: Float64Array;
  private p: Float64Array; private r: Float64Array; private d: Float64Array; private q: Float64Array; private diag: Float64Array;
  ball: Ball | null = null;
  push = { x: 0, y: 0 };                          // N per metre of depth, divided by density: the water's force on the ball

  constructor(t: Tank) {
    const h = (this.h = t.cell), nx = (this.nx = Math.round(t.wide / h) + 2), ny = (this.ny = Math.round(t.high / h) + 2), size = nx * ny;
    const make = () => new Float64Array(size);
    [this.u, this.v, this.u0, this.v0, this.wu, this.wv, this.count] = Array.from({ length: 7 }, make);
    [this.p, this.r, this.d, this.q, this.diag] = Array.from({ length: 5 }, make);
    this.wall = new Uint8Array(size); this.solid = new Uint8Array(size); this.wet = new Uint8Array(size);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const edge = i === 0 || i === nx - 1 || j === 0;
      this.wall[i + j * nx] = edge || t.solid((i - 0.5) * h, (j - 0.5) * h) ? 1 : 0;
    }
    const xs: number[] = [], ys: number[] = [], gap = h / PER_CELL;
    for (let y = gap / 2; y < t.high; y += gap) for (let x = gap / 2; x < t.wide; x += gap) {
      if (t.water(x, y) && !this.wall[this.at(x, y)]) { xs.push(x + h); ys.push(y + h); }   // one cell of wall all round
    }
    const room = Math.max(xs.length, t.room ?? 0);
    [this.px, this.py, this.vx, this.vy] = Array.from({ length: 4 }, () => new Float64Array(room));
    this.px.set(xs); this.py.set(ys); this.n = xs.length; this.area = gap * gap;
  }
  private at(x: number, y: number): number { return Math.floor(x / this.h) + 1 + (Math.floor(y / this.h) + 1) * this.nx; }

  /** Where particle k is, measured from the inside corner of the tank. */
  x(k: number): number { return this.px[k] - this.h; }
  y(k: number): number { return this.py[k] - this.h; }

  add(x: number, y: number, vx: number, vy: number): void {
    if (this.n === this.px.length) return;
    const k = this.n++;
    this.px[k] = x + this.h; this.py[k] = y + this.h; this.vx[k] = vx; this.vy[k] = vy;
  }
  /** Take a particle out. The last one takes its place. */
  drop(k: number): void {
    const last = --this.n;
    for (const f of [this.px, this.py, this.vx, this.vy]) f[k] = f[last];
  }

  /** Every particle as x, y, x, y… */
  picture(): Float32Array { return Float32Array.from({ length: 2 * this.n }, (_, i) => (i % 2 ? this.y(i >> 1) : this.x(i >> 1))); }

  /** Weighted mean of the four grid values around a point. ox, oy: where this grid's values sit inside a cell, in cells. */
  private read(f: Float64Array, x: number, y: number, ox: number, oy: number): number {
    const { nx, ny, h } = this, a = x / h - ox, b = y / h - oy;
    const i = Math.max(0, Math.min(nx - 2, Math.floor(a))), j = Math.max(0, Math.min(ny - 2, Math.floor(b)));
    const s = Math.max(0, Math.min(1, a - i)), t = Math.max(0, Math.min(1, b - j)), c = i + j * nx;
    return (1 - t) * ((1 - s) * f[c] + s * f[c + 1]) + t * ((1 - s) * f[c + nx] + s * f[c + nx + 1]);
  }
  private spread(f: Float64Array, w: Float64Array, x: number, y: number, ox: number, oy: number, value: number): void {
    const { nx, ny, h } = this, a = x / h - ox, b = y / h - oy;
    const i = Math.max(0, Math.min(nx - 2, Math.floor(a))), j = Math.max(0, Math.min(ny - 2, Math.floor(b)));
    const s = Math.max(0, Math.min(1, a - i)), t = Math.max(0, Math.min(1, b - j)), c = i + j * nx;
    const add = (k: number, m: number) => { f[k] += m * value; w[k] += m; };
    add(c, (1 - s) * (1 - t)); add(c + 1, s * (1 - t)); add(c + nx, (1 - s) * t); add(c + nx + 1, s * t);
  }

  /** Move everything on by dt, under a pull of (gx, gy). */
  step(dt: number, gx: number, gy: number): void {
    this.move(dt);
    this.toGrid();
    this.u0.set(this.u); this.v0.set(this.v);
    for (let c = 0; c < this.u.length; c++) { this.u[c] += gx * dt; this.v[c] += gy * dt; }
    this.squeeze(dt);
    this.fill();
    const { px, py, vx, vy, u, v, u0, v0 } = this;
    for (let k = 0; k < this.n; k++) {
      const a = this.read(u, px[k], py[k], 0, 0.5), b = this.read(v, px[k], py[k], 0.5, 0);
      vx[k] = (1 - FLIP) * a + FLIP * (vx[k] + a - this.read(u0, px[k], py[k], 0, 0.5));
      vy[k] = (1 - FLIP) * b + FLIP * (vy[k] + b - this.read(v0, px[k], py[k], 0.5, 0));
    }
  }

  private move(dt: number): void {
    const { px, py, u, v, h, nx, ny } = this, e = h * 0.01;
    for (let k = 0; k < this.n; k++) {
      const mx = px[k] + 0.5 * dt * this.read(u, px[k], py[k], 0, 0.5), my = py[k] + 0.5 * dt * this.read(v, px[k], py[k], 0.5, 0);
      let x = px[k] + dt * this.read(u, mx, my, 0, 0.5), y = py[k] + dt * this.read(v, mx, my, 0.5, 0);
      x = Math.max(h + e, Math.min((nx - 1) * h - e, x)); y = Math.max(h + e, Math.min((ny - 1) * h - e, y));
      const cell = (a: number, b: number) => Math.floor(a / h) + Math.floor(b / h) * nx;
      if (this.wall[cell(x, y)]) {                        // slide along the wall it ran into
        if (!this.wall[cell(x, py[k])]) y = py[k];
        else if (!this.wall[cell(px[k], y)]) x = px[k];
        else { x = px[k]; y = py[k]; }
      }
      const ball = this.ball;
      if (ball) {
        const dx = x - h - ball.x, dy = y - h - ball.y, away = Math.hypot(dx, dy);
        if (away < ball.r) { const s = ball.r / (away || 1e-9); x = ball.x + h + dx * s; y = ball.y + h + dy * s; }
      }
      px[k] = x; py[k] = y;
    }
  }

  private toGrid(): void {
    const { u, v, wu, wv, wet, solid, wall, count, nx, ny, h, px, py, ball } = this;
    [u, v, wu, wv, count].forEach((f) => f.fill(0));
    solid.set(wall);
    if (ball) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      if (Math.hypot((i - 0.5) * h - ball.x, (j - 0.5) * h - ball.y) < ball.r) solid[i + j * nx] = 2;
    }
    wet.fill(0);
    for (let k = 0; k < this.n; k++) {
      const c = Math.floor(px[k] / h) + Math.floor(py[k] / h) * nx;
      if (!solid[c]) wet[c] = 1;
      this.spread(u, wu, px[k], py[k], 0, 0.5, this.vx[k]);
      this.spread(v, wv, px[k], py[k], 0.5, 0, this.vy[k]);
      this.spread(count, this.q, px[k], py[k], 0.5, 0.5, 1);
    }
    for (let c = 0; c < u.length; c++) { if (wu[c]) u[c] /= wu[c]; if (wv[c]) v[c] /= wv[c]; }
  }

  /** Find the pressure that stops the water squeezing, by conjugate gradients, and take its push off the velocities. */
  private squeeze(dt: number): void {
    const { u, v, solid, wet, count, p, r, d, q, diag, nx, h, ball } = this, full = PER_CELL * PER_CELL;
    const faceU = (c: number, s: number) => (s === 2 && ball ? ball.vx : 0), faceV = (c: number, s: number) => (s === 2 && ball ? ball.vy : 0);
    for (let c = nx + 1; c < u.length; c++) {              // water next to a wall moves with the wall
      const su = Math.max(solid[c], solid[c - 1]), sv = Math.max(solid[c], solid[c - nx]);
      if (su) u[c] = faceU(c, su);
      if (sv) v[c] = faceV(c, sv);
    }
    p.fill(0); d.fill(0); q.fill(0); r.fill(0);
    let size = 0;
    for (let c = nx; c < u.length - nx; c++) {
      if (!wet[c]) continue;
      diag[c] = (solid[c - 1] ? 0 : 1) + (solid[c + 1] ? 0 : 1) + (solid[c - nx] ? 0 : 1) + (solid[c + nx] ? 0 : 1);
      const crowd = Math.max(0, count[c] / full - 1);       // too many particles here: let them spread out again
      r[c] = -(u[c + 1] - u[c] + v[c + nx] - v[c]) / h + (0.1 * crowd) / dt;
      d[c] = r[c];
      size += r[c] * r[c];
    }
    const good = size * 1e-10;
    for (let turn = 0; turn < 400 && size > good && size > 1e-12; turn++) {
      let along = 0;
      for (let c = nx; c < u.length - nx; c++) {
        if (!wet[c]) continue;
        q[c] = diag[c] * d[c] - (wet[c - 1] ? d[c - 1] : 0) - (wet[c + 1] ? d[c + 1] : 0) - (wet[c - nx] ? d[c - nx] : 0) - (wet[c + nx] ? d[c + nx] : 0);
        along += q[c] * d[c];
      }
      if (!along) break;
      const a = size / along;
      let next = 0;
      for (let c = nx; c < u.length - nx; c++) if (wet[c]) { p[c] += a * d[c]; r[c] -= a * q[c]; next += r[c] * r[c]; }
      for (let c = nx; c < u.length - nx; c++) if (wet[c]) d[c] = r[c] + (next / size) * d[c];
      size = next;
    }
    this.push = { x: 0, y: 0 };
    for (let c = nx + 1; c < u.length; c++) {
      if (!wet[c] && !wet[c - 1] && !wet[c - nx]) continue;
      if (!solid[c] && !solid[c - 1] && (wet[c] || wet[c - 1])) u[c] -= h * (p[c] - p[c - 1]);
      if (!solid[c] && !solid[c - nx] && (wet[c] || wet[c - nx])) v[c] -= h * (p[c] - p[c - nx]);
    }
    if (ball) for (let c = nx + 1; c < u.length - nx; c++) {      // pressure times area, over every face of the ball
      if (solid[c] !== 2) continue;
      this.push.x += ((p[c - 1] - p[c + 1]) * h * h * h) / dt;
      this.push.y += ((p[c - nx] - p[c + nx]) * h * h * h) / dt;
    }
  }

  /** Carry velocities a few cells into the air, so particles at the surface read sensible values. */
  private fill(): void {
    const { u, v, wet, solid, nx } = this;
    const spreadOut = (f: Float64Array, back: number) => {
      let known = new Uint8Array(f.length);
      for (let c = nx + 1; c < f.length; c++) known[c] = wet[c] || wet[c - back] || solid[c] || solid[c - back] ? 1 : 0;
      for (let c = 0; c < f.length; c++) if (!known[c]) f[c] = 0;
      for (let turn = 0; turn < 3; turn++) {
        const next = known.slice();
        for (let c = nx + 1; c < f.length - nx - 1; c++) {
          if (known[c]) continue;
          let sum = 0, m = 0;
          for (const o of [c - 1, c + 1, c - nx, c + nx]) if (known[o]) { sum += f[o]; m++; }
          if (m) { f[c] = sum / m; next[c] = 1; }
        }
        known = next;
      }
    };
    spreadOut(u, 1);
    spreadOut(v, nx);
  }
}

/** Half the width of the bowl at height y. It opens out as it rises. */
export const bowlSide = (floor: number, y: number): number => Math.min(DROP.wide / 2, floor / 2 + y * 0.45);

/** A ball dropped into still water in a bowl. Lengths in metres. Returns the splash height in mm and the motion. */
export const DROP = { wide: 0.3, high: 0.5, from: 0.25, ball: 0.018, heavy: 1.05, sheet: 60e-6 };
export function drop(deep: number, floor: number, aim: number, cell = 0.005, size = DROP.ball): { value: number; frames: Float32Array[]; ball: number[] } {
  const { wide, high, from, heavy, sheet } = DROP, middle = wide / 2;
  const side = (y: number) => bowlSide(floor, y);
  const w = new Water({ wide, high, cell, solid: (x, y) => Math.abs(x - middle) > side(y), water: (x, y) => y < deep && Math.abs(x - middle) < side(y) });
  const dt = 0.001, frames: Float32Array[] = [], path: number[] = [];
  const b: Ball = { x: middle + aim, y: deep + from, vx: 0, vy: 0, r: size }, mass = heavy * Math.PI * b.r * b.r, drag = Math.PI * b.r * b.r;
  for (let n = 0; n < 150; n++) w.step(dt, 0, -9.81);
  const tops: number[] = [];
  const highest = () => {                            // the level with this much water above it, so one stray particle does not count
    tops.length = 0;
    for (let k = 0; k < w.n; k++) if (w.y(k) > deep - 0.02) tops.push(w.y(k));
    tops.sort((m, o) => o - m);
    return tops[Math.min(tops.length - 1, Math.ceil(sheet / w.area))] ?? 0;
  };
  const rest = highest();
  w.ball = b;
  let ax = 0, ay = 0, value = 0;
  for (let n = 0; n < 650; n++) {
    w.step(dt, 0, -9.81);
    const wetness = b.y - b.r < deep + 0.02 ? 1 : 0;    // the water it has to shove aside counts as extra mass, which also keeps this steady
    ax = (w.push.x + wetness * drag * ax) / (mass + wetness * drag);
    ay = (w.push.y - mass * 9.81 + wetness * drag * ay) / (mass + wetness * drag);
    b.vx += ax * dt; b.vy += ay * dt; b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.y < b.r) { b.y = b.r; b.vy = Math.max(0, b.vy); }
    const reach = side(b.y) - b.r * 1.1;
    if (Math.abs(b.x - middle) > reach) { b.x = middle + Math.sign(b.x - middle) * reach; b.vx = 0; }
    value = Math.max(value, highest() - rest);
    if (n % 8 === 0) { frames.push(w.picture()); path.push(b.x, b.y); }
  }
  return { value: value * 1000, frames, ball: path };
}

/** A stream meeting a flat plate at an angle: the share of it that turns back. In theory (1 - cos angle) / 2. */
export const PLATE = { wide: 0.36, high: 0.2 };
export function stream(degrees: number, cell = 0.004): { value: number; frames: Float32Array[] } {
  const a = (degrees * Math.PI) / 180, thick = 0.02, speed = 1.5, { wide, high } = PLATE, middle = wide / 2, dt = 0.001;
  // The plate is the floor. The stream comes in from the upper left, with gravity off.
  const w = new Water({ wide, high, cell, solid: () => false, water: () => false, room: 20000 });
  const gap = cell / PER_CELL, sx = Math.cos(a), sy = -Math.sin(a), back = 0.17, across = Math.round(thick / gap);
  const frames: Float32Array[] = [];
  let along = 0, left = 0, right = 0;
  for (let n = 0; n < 700; n++) {
    along += speed * dt;
    while (along >= gap) {
      along -= gap;
      for (let i = 0; i < across; i++) {
        const o = (i + 0.5) * gap - thick / 2;
        w.add(middle - sx * (back - along) - sy * o, 0.01 - sy * (back - along) + sx * o, sx * speed, sy * speed);
      }
    }
    w.step(dt, 0, 0);
    for (let k = w.n - 1; k >= 0; k--) {
      const x = w.x(k), out = x < 2 * cell || x > wide - 2 * cell;
      if (!out) continue;
      if (n > 300 && w.y(k) < 0.05) { if (x < middle) left++; else right++; }
      w.drop(k);
    }
    if (n % 8 === 0) frames.push(w.picture());
  }
  return { value: left / (left + right), frames };
}

export const CAR = { long: 0.3, deep: 0.1, high: 0.18, near: 0.025, stop: 0.5, brakes: [0.4, 0.6, 0.8] };   // as _tanker in apps/api/lab/templates.py

/** How far the water climbs the front wall of a braking tank, mm, with the particles at each moment. */
export function tanker(dividers: number, which: number, cell = 0.005): { value: number; frames: Float32Array[] } {
  const long = CAR.long / (dividers + 1);                      // watertight dividers make each part its own tank, and all of them alike
  const w = new Water({ wide: long, high: CAR.high, cell: long / Math.round(long / cell), solid: () => false, water: (_, y) => y < CAR.deep });
  const dt = 0.002, frames: Float32Array[] = [];
  const climb = () => {
    let sum = 0;
    for (let k = 0; k < w.n; k++) { const off = long - w.x(k); if (off < CAR.near) sum += (1 - off / CAR.near) * w.area; }
    return sum / (CAR.near / 2) - CAR.deep;
  };
  for (let n = 0; n < 100; n++) w.step(dt, 0, -9.81);          // let it settle
  const rest = climb();
  let value = 0;
  for (let n = 0; n < 750; n++) {
    w.step(dt, n * dt < CAR.stop ? CAR.brakes[which] : 0, -9.81);
    value = Math.max(value, climb() - rest);
    if (n % 8 === 0) frames.push(w.picture());
  }
  return { value: value * 1000, frames };
}
