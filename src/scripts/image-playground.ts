type Tile = { n: number; ratio: number; color: string; prompt: string };
type Cell = { col: number; row: number; w: number; h: number };
type Box = { x: number; y: number; w: number; h: number };
type Packing = { cells: Array<Cell>; rows: number };

const FEATURE_EVERY = 8;

function readTiles(): Array<Tile> {
  const source = document.getElementById("pg-tiles")?.textContent ?? "[]";
  const rows: unknown = JSON.parse(source);
  if (!Array.isArray(rows)) {
    return [];
  }
  return rows.flatMap((row) =>
    Array.isArray(row)
      ? [
          {
            n: Number(row[0]),
            ratio: Number(row[1]),
            color: String(row[2]),
            prompt: String(row[3]),
          },
        ]
      : [],
  );
}

// A stable pseudo-random number per image, so the layout is the same on every visit.
function hash(n: number): number {
  let h = Math.imul(n ^ 0x9e_37_79_b9, 0x85_eb_ca_6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2_b2_ae_35);
  return (h ^ (h >>> 16)) >>> 0;
}

function columnsFor(width: number): number {
  if (width < 560) {
    return 2;
  }
  return width < 960 ? 4 : 6;
}

function spanFor(tile: Tile, feature: boolean): [number, number] {
  if (feature) {
    return [3, 2];
  }
  if (tile.ratio >= 1.7) {
    return [2, 1];
  }
  if (tile.ratio < 0.8) {
    return [1, 2];
  }
  return [1, 1];
}

// Dense first-fit packing on a grid of square cells: every tile takes the
// first free spot from the top, so later small tiles fill the gaps.
function pack(tiles: ReadonlyArray<Tile>, columns: number): Packing {
  const taken: Array<Uint8Array> = [];
  const rowAt = (row: number) => (taken[row] ??= new Uint8Array(columns));
  const fits = (row: number, col: number, w: number, h: number) => {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        if (rowAt(row + dy)[col + dx]) {
          return false;
        }
      }
    }
    return true;
  };

  const cells: Array<Cell> = [];
  let open = 0;
  let lastFeature = -FEATURE_EVERY;
  let features = 0;
  let rows = 0;
  tiles.forEach((tile, index) => {
    const feature =
      columns >= 4 &&
      tile.ratio > 1.3 &&
      tile.ratio < 1.9 &&
      index - lastFeature >= FEATURE_EVERY &&
      hash(tile.n) % 5 === 0;
    const [w, h] = spanFor(tile, feature);
    for (let row = open; cells.length === index; row++) {
      const options: Array<number> = [];
      for (let col = 0; col + w <= columns; col++) {
        if (fits(row, col, w, h)) {
          options.push(col);
        }
      }
      if (options.length > 0) {
        // Alternate big tiles between the left and right of the grid.
        const col =
          feature && features % 2 === 1 ? (options.at(-1) ?? 0) : options[0];
        for (let dy = 0; dy < h; dy++) {
          rowAt(row + dy).fill(1, col, col + w);
        }
        cells.push({ col, row, w, h });
        rows = Math.max(rows, row + h);
      }
    }
    if (feature) {
      lastFeature = index;
      features += 1;
    }
    while (taken[open]?.every(Boolean)) {
      open += 1;
    }
  });

  // Stretch the right-most tile of the last row so the grid ends flush.
  const last = cells
    .filter((cell) => cell.row === rows - 1 && cell.h === 1)
    .sort((a, b) => b.col - a.col)[0];
  if (last) {
    while (last.col + last.w < columns && !rowAt(last.row)[last.col + last.w]) {
      last.w += 1;
    }
  }
  return { cells, rows };
}

function sourceFor(base: string, tile: Tile, box: Box): string {
  const drawnWidth = Math.max(box.w, box.h * tile.ratio);
  const needed = drawnWidth * Math.min(window.devicePixelRatio || 1, 2) * 0.8;
  const size = needed <= 400 * tile.ratio ? "thumbs" : "full";
  return `${base}/${size}/${tile.n}.webp`;
}

function place(element: HTMLElement, box: Box): void {
  element.style.transform = `translate(${box.x}px, ${box.y}px)`;
  element.style.width = `${box.w}px`;
  element.style.height = `${box.h}px`;
}

export function setupImageGrid(): void {
  const grid = document.querySelector<HTMLElement>("[data-grid]");
  if (grid) {
    mountGrid(grid);
  }
}

function mountGrid(grid: HTMLElement): void {
  const tiles = readTiles();
  const path = grid.dataset.path ?? "";
  const imageBase = grid.dataset.imageBase ?? "";
  const indexByN = new Map(tiles.map((tile, index) => [tile.n, index]));
  const rendered = new Map<number, HTMLAnchorElement>();
  let boxes: Array<Box> = [];
  let byRow: Array<Array<number>> = [];
  let rank: Array<number> = [];
  const byReading = (a: number, b: number) => rank[a] - rank[b];
  let pitch = 1;
  let width = 0;

  function measure(): void {
    width = grid.clientWidth;
    const columns = columnsFor(width);
    const gap = columns === 2 ? 6 : 8;
    const cell = (width - gap * (columns - 1)) / columns;
    pitch = cell + gap;
    const { cells, rows } = pack(tiles, columns);
    boxes = cells.map(({ col, row, w, h }) => ({
      x: col * pitch,
      y: row * pitch,
      w: w * cell + (w - 1) * gap,
      h: h * cell + (h - 1) * gap,
    }));
    byRow = Array.from({ length: rows }, () => []);
    cells.forEach(({ row }, index) => byRow[row].push(index));
    const reading = cells
      .map((_, index) => index)
      .sort(
        (a, b) => cells[a].row - cells[b].row || cells[a].col - cells[b].col,
      );
    rank = Array.from({ length: cells.length }, () => 0);
    reading.forEach((index, position) => {
      rank[index] = position;
    });
    grid.style.height = `${Math.max(0, rows * pitch - gap)}px`;
  }

  function createTile(index: number): HTMLAnchorElement {
    const tile = tiles[index];
    const link = document.createElement("a");
    link.href = `${path}/${tile.n}`;
    link.className = "pg-tile";
    link.setAttribute("aria-label", `No. ${tile.n}: ${tile.prompt}`);
    link.style.backgroundColor = tile.color;
    place(link, boxes[index]);
    const image = document.createElement("img");
    image.alt = "";
    image.decoding = "async";
    image.addEventListener(
      "load",
      () => image.toggleAttribute("data-loaded", true),
      { once: true },
    );
    image.src = sourceFor(imageBase, tile, boxes[index]);
    link.append(image);
    return link;
  }

  // Keep tiles from one screen above to two screens below the viewport in the
  // DOM, in reading order (row by row) so Tab follows what you see.
  function render(): void {
    const offset = -grid.getBoundingClientRect().top;
    const top = offset - window.innerHeight;
    const bottom = offset + window.innerHeight * 2;
    const firstRow = Math.max(0, Math.floor(top / pitch) - 1);
    const lastRow = Math.min(byRow.length - 1, Math.floor(bottom / pitch));
    const wanted = new Set<number>();
    for (let row = firstRow; row <= lastRow; row++) {
      for (const index of byRow[row]) {
        const box = boxes[index];
        if (box.y < bottom && box.y + box.h > top) {
          wanted.add(index);
        }
      }
    }
    for (const [index, element] of rendered) {
      if (!wanted.has(index) && element !== document.activeElement) {
        element.remove();
        rendered.delete(index);
      }
    }
    const present = [...rendered.keys()].sort(byReading);
    const missing = [...wanted].sort(byReading);
    for (const index of missing) {
      if (rendered.has(index)) {
        continue;
      }
      const element = createTile(index);
      const position = present.findIndex((other) => rank[other] > rank[index]);
      const before =
        position === -1 ? null : (rendered.get(present[position]) ?? null);
      grid.insertBefore(element, before);
      rendered.set(index, element);
      present.splice(position === -1 ? present.length : position, 0, index);
    }
  }

  // Re-pack on resize, keeping the tile at the top of the screen in place.
  function relayout(): void {
    const viewTop = -grid.getBoundingClientRect().top;
    const anchor = [...rendered.keys()]
      .sort(byReading)
      .find((index) => boxes[index].y + boxes[index].h > viewTop);
    const shift = anchor === undefined ? 0 : boxes[anchor].y - viewTop;
    measure();
    for (const [index, element] of rendered) {
      place(element, boxes[index]);
      const image = element.querySelector("img");
      const source = sourceFor(imageBase, tiles[index], boxes[index]);
      if (image && source.includes("/full/") && !image.src.includes("/full/")) {
        image.src = source;
      }
    }
    // The new column count changes the reading order. Re-sort the kept tiles
    // around the focused one, which must not move or it would lose focus.
    const kept = [...rendered.keys()]
      .sort(byReading)
      .flatMap((index) => rendered.get(index) ?? []);
    const active = [...rendered.values()].find(
      (element) => element === document.activeElement,
    );
    const focused = active ? kept.indexOf(active) : -1;
    kept.forEach((element, position) => {
      if (focused === -1 || position > focused) {
        grid.append(element);
      } else if (position < focused) {
        grid.insertBefore(element, kept[focused]);
      }
    });
    if (anchor !== undefined && viewTop > 0) {
      const gridTop = grid.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, gridTop + boxes[anchor].y - shift);
    }
    render();
  }

  // Coming back from an image page (/ai/image-playground#512) lands on that image.
  function revealFromHash(): void {
    const match = /^#(\d+)$/.exec(location.hash);
    const index = match ? indexByN.get(Number(match[1])) : undefined;
    if (index === undefined) {
      return;
    }
    const box = boxes[index];
    const gridTop = grid.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, gridTop + box.y + box.h / 2 - window.innerHeight / 2);
    render();
    const tile = rendered.get(index);
    tile?.toggleAttribute("data-returned", true);
    tile?.focus({ preventScroll: true });
  }

  measure();
  render();
  revealFromHash();

  let frame = 0;
  const scheduleRender = () => {
    if (frame === 0) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        render();
      });
    }
  };
  window.addEventListener("scroll", scheduleRender, { passive: true });
  window.addEventListener("resize", scheduleRender);
  new ResizeObserver(() => {
    if (grid.clientWidth !== width) {
      relayout();
    }
  }).observe(grid);
}
