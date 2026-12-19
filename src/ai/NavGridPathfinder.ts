import type { NavObstacleBox } from '../world/ZeroDamMapBuilder';

export interface NavPoint2D {
  x: number;
  z: number;
}

interface HeapNode {
  idx: number;
  f: number;
}

/**
 * 2D Navigation Grid + Binary-Heap A* Pathfinder with LOS String-Pulling Smoothing.
 * Automatically bakes static building/container obstacles, enforces river-crossing
 * choke points (bridge + riverbank ramps), and carves open doorway cells.
 */
export class NavGridPathfinder {
  public readonly minX: number;
  public readonly minZ: number;
  public readonly cellSize: number;
  public readonly cols: number;
  public readonly rows: number;
  private blocked: Uint8Array;

  constructor(options?: {
    minX?: number;
    maxX?: number;
    minZ?: number;
    maxZ?: number;
    cellSize?: number;
    obstacles?: NavObstacleBox[];
    carvePassages?: { x: number; z: number; radius?: number }[];
    applyZeroDamCanal?: boolean;
  }) {
    this.minX = options?.minX ?? -260;
    const maxX = options?.maxX ?? 260;
    this.minZ = options?.minZ ?? -260;
    const maxZ = options?.maxZ ?? 260;
    this.cellSize = options?.cellSize ?? 4;
    this.cols = Math.ceil((maxX - this.minX) / this.cellSize);
    this.rows = Math.ceil((maxZ - this.minZ) / this.cellSize);
    this.blocked = new Uint8Array(this.cols * this.rows);

    if (options?.applyZeroDamCanal) {
      // Mark deep river canal (z: -16..22) unwalkable except across Central Bridge & West/East ramps
      for (let r = 0; r < this.rows; r++) {
        const wz = this.cellToWorldZ(r);
        if (wz < -16 || wz > 22) continue;
        for (let c = 0; c < this.cols; c++) {
          const wx = this.cellToWorldX(c);
          const onBridge = Math.abs(wx) <= 10.5;
          const onWestRamp = Math.abs(wx + 96) <= 4.5;
          const onEastRamp = Math.abs(wx - 96) <= 4.5;
          if (!onBridge && !onWestRamp && !onEastRamp) {
            this.blocked[r * this.cols + c] = 1;
          }
        }
      }
    }

    if (options?.obstacles) {
      const pad = 0.65;
      for (const box of options.obstacles) {
        const c0 = Math.max(0, this.worldToCol(box.minX - pad));
        const c1 = Math.min(this.cols - 1, this.worldToCol(box.maxX + pad));
        const r0 = Math.max(0, this.worldToRow(box.minZ - pad));
        const r1 = Math.min(this.rows - 1, this.worldToRow(box.maxZ + pad));
        for (let r = r0; r <= r1; r++) {
          const rowOff = r * this.cols;
          for (let c = c0; c <= c1; c++) {
            this.blocked[rowOff + c] = 1;
          }
        }
      }
    }

    if (options?.carvePassages) {
      for (const p of options.carvePassages) {
        const rad = p.radius ?? 2.6;
        const c0 = Math.max(0, this.worldToCol(p.x - rad));
        const c1 = Math.min(this.cols - 1, this.worldToCol(p.x + rad));
        const r0 = Math.max(0, this.worldToRow(p.z - rad));
        const r1 = Math.min(this.rows - 1, this.worldToRow(p.z + rad));
        for (let r = r0; r <= r1; r++) {
          for (let c = c0; c <= c1; c++) {
            this.blocked[r * this.cols + c] = 0;
          }
        }
      }
    }
  }

  public worldToCol(x: number): number {
    return Math.max(0, Math.min(this.cols - 1, Math.floor((x - this.minX) / this.cellSize)));
  }

  public worldToRow(z: number): number {
    return Math.max(0, Math.min(this.rows - 1, Math.floor((z - this.minZ) / this.cellSize)));
  }

  public cellToWorldX(c: number): number {
    return this.minX + (c + 0.5) * this.cellSize;
  }

  public cellToWorldZ(r: number): number {
    return this.minZ + (r + 0.5) * this.cellSize;
  }

  public isCellBlocked(c: number, r: number): boolean {
    if (c < 0 || c >= this.cols || r < 0 || r >= this.rows) return true;
    return this.blocked[r * this.cols + c] === 1;
  }

  public isWorldBlocked(x: number, z: number): boolean {
    return this.isCellBlocked(this.worldToCol(x), this.worldToRow(z));
  }

  public findNearestWalkableCell(c: number, r: number, maxRadius = 8): { c: number; r: number } | null {
    if (!this.isCellBlocked(c, r)) return { c, r };
    for (let rad = 1; rad <= maxRadius; rad++) {
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.abs(dr) !== rad && Math.abs(dc) !== rad) continue;
          const nc = c + dc;
          const nr = r + dr;
          if (!this.isCellBlocked(nc, nr)) return { c: nc, r: nr };
        }
      }
    }
    return null;
  }

  /**
   * Checks straight-line walkability between two grid cells (supercover Bresenham).
   */
  public hasGridLineOfSight(c0: number, r0: number, c1: number, r1: number): boolean {
    let x0 = c0;
    let y0 = r0;
    const dx = Math.abs(c1 - c0);
    const dy = Math.abs(r1 - r0);
    const sx = c0 < c1 ? 1 : -1;
    const sy = r0 < r1 ? 1 : -1;
    let err = dx - dy;

    while (true) {
      if (this.isCellBlocked(x0, y0)) return false;
      if (x0 === c1 && y0 === r1) return true;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x0 += sx;
      }
      if (e2 < dx) {
        err += dx;
        y0 += sy;
      }
    }
  }

  public findPath(start: NavPoint2D, goal: NavPoint2D, maxIterations = 2400): NavPoint2D[] {
    const sc = this.findNearestWalkableCell(this.worldToCol(start.x), this.worldToRow(start.z));
    const gc = this.findNearestWalkableCell(this.worldToCol(goal.x), this.worldToRow(goal.z));
    if (!sc || !gc) return [{ x: goal.x, z: goal.z }];

    if (sc.c === gc.c && sc.r === gc.r) {
      return [{ x: goal.x, z: goal.z }];
    }

    // Fast path: unobstructed straight line on NavGrid
    if (this.hasGridLineOfSight(sc.c, sc.r, gc.c, gc.r)) {
      return [{ x: goal.x, z: goal.z }];
    }

    const total = this.cols * this.rows;
    const startIdx = sc.r * this.cols + sc.c;
    const goalIdx = gc.r * this.cols + gc.c;

    const gScore = new Float32Array(total);
    gScore.fill(Infinity);
    const cameFrom = new Int32Array(total);
    cameFrom.fill(-1);
    const closed = new Uint8Array(total);

    gScore[startIdx] = 0;

    // Minimal binary min-heap
    const heap: HeapNode[] = [];
    const pushHeap = (idx: number, f: number) => {
      heap.push({ idx, f });
      let i = heap.length - 1;
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (heap[parent].f <= heap[i].f) break;
        const tmp = heap[parent];
        heap[parent] = heap[i];
        heap[i] = tmp;
        i = parent;
      }
    };
    const popHeap = (): HeapNode => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        const n = heap.length;
        while (true) {
          let sm = i;
          const l = 2 * i + 1;
          const r = 2 * i + 2;
          if (l < n && heap[l].f < heap[sm].f) sm = l;
          if (r < n && heap[r].f < heap[sm].f) sm = r;
          if (sm === i) break;
          const tmp = heap[i];
          heap[i] = heap[sm];
          heap[sm] = tmp;
          i = sm;
        }
      }
      return top;
    };

    const octile = (c1: number, r1: number, c2: number, r2: number): number => {
      const dx = Math.abs(c1 - c2);
      const dy = Math.abs(r1 - r2);
      return Math.max(dx, dy) + 0.41421356 * Math.min(dx, dy);
    };

    pushHeap(startIdx, octile(sc.c, sc.r, gc.c, gc.r));

    const dirs: [number, number, number][] = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, 1.41421356],
      [1, -1, 1.41421356],
      [-1, 1, 1.41421356],
      [-1, -1, 1.41421356],
    ];

    let iterations = 0;
    let bestIdx = startIdx;
    let bestH = Infinity;

    while (heap.length > 0 && iterations < maxIterations) {
      iterations++;
      const cur = popHeap();
      const ci = cur.idx;
      if (closed[ci]) continue;
      closed[ci] = 1;

      if (ci === goalIdx) {
        bestIdx = goalIdx;
        break;
      }

      const cc = ci % this.cols;
      const cr = (ci / this.cols) | 0;
      const curH = octile(cc, cr, gc.c, gc.r);
      if (curH < bestH) {
        bestH = curH;
        bestIdx = ci;
      }

      const baseG = gScore[ci];
      for (let d = 0; d < 8; d++) {
        const dc = dirs[d][0];
        const dr = dirs[d][1];
        const nc = cc + dc;
        const nr = cr + dr;
        if (this.isCellBlocked(nc, nr)) continue;
        // Prevent corner-cutting across diagonal obstacle walls
        if (dc !== 0 && dr !== 0) {
          if (this.isCellBlocked(cc + dc, cr) || this.isCellBlocked(cc, cr + dr)) continue;
        }

        const ni = nr * this.cols + nc;
        if (closed[ni]) continue;
        const tentativeG = baseG + dirs[d][2];
        if (tentativeG < gScore[ni]) {
          gScore[ni] = tentativeG;
          cameFrom[ni] = ci;
          pushHeap(ni, tentativeG + octile(nc, nr, gc.c, gc.r));
        }
      }
    }

    // Reconstruct raw cell chain
    const rawCells: { c: number; r: number }[] = [];
    let walk = bestIdx;
    while (walk !== -1 && walk !== startIdx) {
      rawCells.push({ c: walk % this.cols, r: (walk / this.cols) | 0 });
      walk = cameFrom[walk];
    }
    rawCells.push({ c: sc.c, r: sc.r });
    rawCells.reverse();

    if (rawCells.length <= 1) {
      return [{ x: goal.x, z: goal.z }];
    }

    // String-pull smoothing: drop redundant intermediate cells whenever grid LOS is clear
    const smoothed: { c: number; r: number }[] = [rawCells[0]];
    let anchor = 0;
    while (anchor < rawCells.length - 1) {
      let farthest = anchor + 1;
      for (let probe = rawCells.length - 1; probe > anchor + 1; probe--) {
        if (this.hasGridLineOfSight(rawCells[anchor].c, rawCells[anchor].r, rawCells[probe].c, rawCells[probe].r)) {
          farthest = probe;
          break;
        }
      }
      smoothed.push(rawCells[farthest]);
      anchor = farthest;
    }

    // Convert smoothed cells (skipping start cell) to world coordinates
    const result: NavPoint2D[] = [];
    for (let i = 1; i < smoothed.length; i++) {
      result.push({
        x: this.cellToWorldX(smoothed[i].c),
        z: this.cellToWorldZ(smoothed[i].r),
      });
    }
    if (bestIdx === goalIdx && result.length > 0) {
      result[result.length - 1] = { x: goal.x, z: goal.z };
    }
    return result;
  }
}
