'use strict';
// Cola de descargas: los trabajos (instalar / actualizar un juego) se ejecutan de uno en uno, con velocidad y tiempo
// restante calculados aqui. No sabe nada de Electron: run(job, report, signal) lo pone main.js.
const WINDOW_MS = 4000;      // ventana para calcular la velocidad
const EMIT_MS = 200;         // maximo de avisos de progreso por segundo (5)
const KEEP_FINISHED = 12;

class DownloadQueue {
  // opts: { run(job, report, signal) -> Promise<{version}>, onChange(snapshot), now() }
  constructor(opts) {
    this.run = opts.run;
    this.onChange = opts.onChange || (() => {});
    this.now = opts.now || Date.now;
    this.jobs = [];
    this.active = null;
    this.ctl = null;
    this.seq = 0;
    this.lastEmit = 0;
    this.timer = null;
  }

  snapshot() {
    return this.jobs.map((j) => ({
      id: j.id, gameId: j.gameId, status: j.status, phase: j.phase, received: j.received, total: j.total,
      speed: j.speed, eta: j.eta, code: j.code || null, version: j.version || null, addedAt: j.addedAt,
    }));
  }

  _emit(force) {
    const t = this.now();
    if (!force && t - this.lastEmit < EMIT_MS) {
      if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this._emit(true); }, EMIT_MS);
      if (this.timer.unref) this.timer.unref();
      return;
    }
    this.lastEmit = t;
    try { this.onChange(this.snapshot()); } catch (e) { /* el oyente no debe romper la cola */ }
  }

  busy(gameId) { return this.jobs.some((j) => j.gameId === gameId && (j.status === 'queued' || j.status === 'active')); }
  get(id) { return this.jobs.find((j) => j.id === id) || null; }

  add(gameId) {
    const dup = this.jobs.find((j) => j.gameId === gameId && (j.status === 'queued' || j.status === 'active'));
    if (dup) return { ok: true, job: dup, existing: true };
    // un trabajo anterior terminado del mismo juego se sustituye por el nuevo
    this.jobs = this.jobs.filter((j) => !(j.gameId === gameId && j.status !== 'queued' && j.status !== 'active'));
    const job = {
      id: 'j' + (++this.seq), gameId, status: 'queued', phase: null, received: 0, total: 0,
      speed: 0, eta: null, code: null, version: null, addedAt: this.now(), samples: [],
    };
    this.jobs.push(job);
    this._emit(true);
    this._pump();
    return { ok: true, job };
  }

  cancel(id) {
    const j = this.get(id);
    if (!j) return false;
    if (j.status === 'queued') { j.status = 'cancelled'; j.code = 'cancelled'; this._emit(true); return true; }
    if (j.status === 'active' && this.ctl) { this.ctl.abort(); return true; }
    return false;
  }

  cancelAll() { for (const j of this.jobs.slice()) this.cancel(j.id); }

  retry(id) {
    const j = this.get(id);
    if (!j || (j.status !== 'error' && j.status !== 'cancelled')) return { ok: false };
    return this.add(j.gameId);
  }

  clearFinished() {
    this.jobs = this.jobs.filter((j) => j.status === 'queued' || j.status === 'active');
    this._emit(true);
  }

  _trim() {
    const fin = this.jobs.filter((j) => j.status !== 'queued' && j.status !== 'active');
    if (fin.length > KEEP_FINISHED) {
      const drop = new Set(fin.slice(0, fin.length - KEEP_FINISHED).map((j) => j.id));
      this.jobs = this.jobs.filter((j) => !drop.has(j.id));
    }
  }

  _report(job, p) {
    if (!p) return;
    if (p.phase && p.phase !== job.phase) { job.phase = p.phase; job.samples = []; job.speed = 0; job.eta = null; }
    if (typeof p.received === 'number') job.received = p.received;
    if (typeof p.total === 'number') job.total = p.total;
    if (job.phase === 'download') {
      const t = this.now();
      job.samples.push({ t, r: job.received });
      while (job.samples.length > 2 && t - job.samples[0].t > WINDOW_MS) job.samples.shift();
      const a = job.samples[0], b = job.samples[job.samples.length - 1];
      const dt = (b.t - a.t) / 1000;
      if (dt >= 0.5 && b.r >= a.r) {
        const speed = (b.r - a.r) / dt;
        job.speed = speed;
        job.eta = job.total > 0 && speed > 1 ? Math.max(0, (job.total - job.received) / speed) : null;
      }
    } else { job.speed = 0; job.eta = null; }
    this._emit(false);
  }

  async _pump() {
    if (this.active) return;
    const job = this.jobs.find((j) => j.status === 'queued');
    if (!job) return;
    this.active = job;
    this.ctl = new AbortController();
    job.status = 'active';
    job.phase = 'check';
    this._emit(true);
    try {
      const r = await this.run(job, (p) => this._report(job, p), this.ctl.signal);
      job.status = 'done';
      job.version = r && r.version ? r.version : null;
      job.code = null;
    } catch (e) {
      const code = e && e.code ? String(e.code) : 'unknown';
      job.status = code === 'cancelled' ? 'cancelled' : 'error';
      job.code = code;
      job.detail = String(e && e.message || e).slice(0, 300);
    }
    job.phase = null;
    job.speed = 0;
    job.eta = null;
    job.samples = [];
    this.active = null;
    this.ctl = null;
    this._trim();
    this._emit(true);
    this._pump();
  }
}

module.exports = { DownloadQueue };
