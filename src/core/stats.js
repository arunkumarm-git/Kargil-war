/* Per-chapter debrief statistics tracker (accuracy, headshots, spotted, smoke, backups stopped, time). */
export class StatsTracker {
  constructor() {
    this.reset();
  }

  reset() {
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.headshots = 0;
    this.kills = 0;
    this.positionsSpotted = 0;
    this.smokeUsed = 0;
    this.fragsUsed = 0;
    this.reinforcementsCancelled = 0;
    this.elapsedSec = 0;
  }

  /* From a saved game. */
  restore(saved) {
    for (const key of Object.keys(this)) if (Number.isFinite(saved?.[key])) this[key] = saved[key];
  }

  tick(dt) {
    this.elapsedSec += dt;
  }

  accuracyPct() {
    if (this.shotsFired <= 0) return 0;
    return Math.min(100, Math.round((this.shotsHit / this.shotsFired) * 100));
  }

  formattedTime() {
    const total = Math.max(0, Math.floor(this.elapsedSec));
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  toSummary() {
    return {
      accuracy: `${this.accuracyPct()}%`,
      shots: `${this.shotsHit}/${this.shotsFired}`,
      headshots: this.headshots,
      kills: this.kills,
      spotted: this.positionsSpotted,
      smokeUsed: this.smokeUsed,
      fragsUsed: this.fragsUsed,
      backupsStopped: this.reinforcementsCancelled,
      time: this.formattedTime(),
    };
  }
}
