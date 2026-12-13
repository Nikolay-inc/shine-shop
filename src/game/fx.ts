// 2D overlay effects drawn on a canvas above WebGL: tool particles, finish sparkles, laser beam / water jet,
// cobweb threads, the paper flap of a sticker being pulled and the sticker flying off.

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  color: string;
  kind: 'bubble' | 'dust' | 'drop' | 'spark' | 'star' | 'thread' | 'paper';
  /** Rotation and spin (threads, paper). */
  rot?: number;
  spin?: number;
}

export class Fx {
  private ctx: CanvasRenderingContext2D;
  private ps: Particle[] = [];
  private dpr = 1;
  private w = 1;
  private h = 1;
  /** Beam/jet target while cleaning with laser/washer. */
  beam: { x: number; y: number; tool: string; color: string } | null = null;
  /** The lifted part of a sticker under the finger: `angle` — pull direction on screen, `share` — how much is off. */
  flap: { x: number; y: number; angle: number; share: number } | null = null;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(w: number, h: number) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = w;
    this.h = h;
    this.canvas.width = Math.round(w * this.dpr);
    this.canvas.height = Math.round(h * this.dpr);
  }

  get count() {
    return this.ps.length;
  }

  /** Particles for one brush dab of `tool` at (x, y). */
  stroke(tool: string, x: number, y: number, color: string) {
    if (this.ps.length > 220) return;
    const r = Math.random;
    switch (tool) {
      case 'sponge':
        if (r() < 0.5) this.add({ x: x + (r() - 0.5) * 30, y: y + (r() - 0.5) * 30, vx: (r() - 0.5) * 20, vy: -10 - r() * 25, life: 0, max: 0.9 + r() * 0.6, size: 3 + r() * 6, color: 'rgba(255,255,255,0.8)', kind: 'bubble' });
        break;
      case 'brush':
        this.add({ x, y, vx: (r() - 0.5) * 120, vy: -20 - r() * 60, life: 0, max: 0.6 + r() * 0.4, size: 2 + r() * 3, color: r() < 0.5 ? '#8c7a62' : '#a0623a', kind: 'dust' });
        break;
      case 'washer':
        for (let i = 0; i < 2; i++) this.add({ x, y, vx: (r() - 0.5) * 260, vy: -60 - r() * 120, life: 0, max: 0.5 + r() * 0.3, size: 1.5 + r() * 2.5, color: 'rgba(180,220,255,0.9)', kind: 'drop' });
        break;
      case 'laser':
        this.add({ x, y, vx: (r() - 0.5) * 200, vy: (r() - 0.5) * 200, life: 0, max: 0.25 + r() * 0.25, size: 1 + r() * 2, color, kind: 'spark' });
        break;
      case 'rag':
        // tiny glints where the shine comes up
        if (r() < 0.5) this.add({ x: x + (r() - 0.5) * 40, y: y + (r() - 0.5) * 40, vx: (r() - 0.5) * 30, vy: -10 - r() * 25, life: 0, max: 0.35 + r() * 0.3, size: 1.5 + r() * 2, color: '#fff3c4', kind: 'spark' });
        break;
      case 'putty':
        // small crumbs of putty
        this.add({ x, y, vx: (r() - 0.5) * 50, vy: -10 - r() * 30, life: 0, max: 0.5 + r() * 0.3, size: 1.5 + r() * 2, color: r() < 0.5 ? '#e8dcc4' : '#cdbb98', kind: 'dust' });
        break;
    }
  }

  /** Cobweb threads swept off at (x, y), drifting along the stroke (dx, dy). */
  threads(x: number, y: number, dx: number, dy: number) {
    if (this.ps.length > 220) return;
    const r = Math.random;
    const l = Math.hypot(dx, dy) || 1;
    for (let i = 0; i < 2; i++) {
      this.add({
        x: x + (r() - 0.5) * 24, y: y + (r() - 0.5) * 24,
        vx: (dx / l) * (40 + r() * 60) + (r() - 0.5) * 30, vy: (dy / l) * (40 + r() * 60) - 15 - r() * 25,
        life: 0, max: 0.9 + r() * 0.7, size: 10 + r() * 14, color: 'rgba(245, 243, 236, 0.9)', kind: 'thread',
        rot: r() * Math.PI, spin: (r() - 0.5) * 4,
      });
    }
  }

  /** A peeled sticker flies off from (x, y). */
  paper(x: number, y: number) {
    const r = Math.random;
    this.add({ x, y, vx: (r() - 0.5) * 160, vy: -160 - r() * 80, life: 0, max: 1.1, size: 22, color: '#f3ead2', kind: 'paper', rot: r() - 0.5, spin: (r() < 0.5 ? -1 : 1) * (4 + r() * 4) });
  }

  /** Finish burst around (x, y). */
  sparkle(x: number, y: number, radius: number, golden: boolean) {
    const n = golden ? 70 : 42;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = radius * (0.3 + Math.random() * 0.9);
      this.add({
        x: x + Math.cos(a) * d,
        y: y + Math.sin(a) * d,
        vx: Math.cos(a) * (20 + Math.random() * 60),
        vy: Math.sin(a) * (20 + Math.random() * 60) - 20,
        life: -Math.random() * 0.5,
        max: 0.8 + Math.random() * 0.9,
        size: 5 + Math.random() * 9,
        color: golden ? '#ffd84d' : Math.random() < 0.5 ? '#fff6dc' : '#ffd9a0',
        kind: 'star',
      });
    }
  }

  private add(p: Particle) {
    this.ps.push(p);
  }

  update(dt: number) {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    if (this.beam) this.drawBeam(this.beam);
    for (let i = this.ps.length - 1; i >= 0; i--) {
      const p = this.ps[i];
      p.life += dt;
      if (p.life >= p.max) {
        this.ps.splice(i, 1);
        continue;
      }
      if (p.life < 0) continue;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'drop' || p.kind === 'dust') p.vy += 400 * dt;
      if (p.kind === 'paper') p.vy += 520 * dt;
      if (p.kind === 'thread') {
        p.vx *= 0.97;
        p.vy = p.vy * 0.97 + 18 * dt;
      }
      if (p.kind === 'bubble') p.vx *= 0.98;
      if (p.rot !== undefined) p.rot += (p.spin ?? 0) * dt;
      const t = p.life / p.max;
      const a = p.kind === 'star' ? Math.sin(Math.PI * t) : 1 - t;
      ctx.globalAlpha = Math.max(0, a);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.color;
      if (p.kind === 'bubble') {
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha *= 0.25;
        ctx.fill();
      } else if (p.kind === 'star') {
        star(ctx, p.x, p.y, p.size * (0.6 + 0.4 * Math.sin(Math.PI * t)));
      } else if (p.kind === 'thread') {
        // a loose, bent strand
        const c = Math.cos(p.rot!), s = Math.sin(p.rot!), h = p.size / 2;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.x - c * h, p.y - s * h);
        ctx.quadraticCurveTo(p.x - s * h * 0.6, p.y + c * h * 0.6, p.x + c * h, p.y + s * h);
        ctx.stroke();
      } else if (p.kind === 'paper') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot!);
        ctx.scale(1, Math.abs(Math.cos(p.life * 7)) * 0.8 + 0.2); // tumbling
        ctx.fillRect(-p.size, -p.size * 0.6, p.size * 2, p.size * 1.2);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    if (this.flap) this.drawFlap(this.flap);
  }

  /** The lifted paper: a curled strip behind the finger, longer as more comes off. */
  private drawFlap(f: NonNullable<Fx['flap']>) {
    const ctx = this.ctx;
    const len = 14 + 30 * f.share;
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.angle + Math.PI);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.18)';
    ctx.fillRect(2, -11, len, 24);
    const g = ctx.createLinearGradient(0, 0, len, 0);
    g.addColorStop(0, '#fbf5e4');
    g.addColorStop(1, '#d9cba8');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.quadraticCurveTo(len * 0.6, -16, len, -9);
    ctx.lineTo(len, 9);
    ctx.quadraticCurveTo(len * 0.6, 16, 0, 12);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  private drawBeam(b: NonNullable<Fx['beam']>) {
    const ctx = this.ctx;
    if (b.tool === 'laser') {
      const sx = this.w * 0.92, sy = this.h * 0.08;
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(255,60,60,0.25)';
      ctx.lineWidth = 9;
      line(ctx, sx, sy, b.x, b.y);
      ctx.strokeStyle = 'rgba(255,170,170,0.95)';
      ctx.lineWidth = 2;
      line(ctx, sx, sy, b.x, b.y);
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, 22);
      g.addColorStop(0, 'rgba(255,240,220,0.95)');
      g.addColorStop(0.3, 'rgba(255,90,60,0.6)');
      g.addColorStop(1, 'rgba(255,60,40,0)');
      ctx.fillStyle = g;
      ctx.fillRect(b.x - 22, b.y - 22, 44, 44);
    } else if (b.tool === 'washer') {
      const sx = this.w * 0.95, sy = this.h * 0.95;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = `rgba(190,225,255,${0.25 + i * 0.15})`;
        ctx.lineWidth = 6 - i * 2;
        line(ctx, sx, sy, b.x + (Math.random() - 0.5) * 4, b.y + (Math.random() - 0.5) * 4);
      }
    }
  }
}

function line(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) {
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
}

function star(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const rr = i % 2 ? r * 0.28 : r;
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
  ctx.fill();
}
