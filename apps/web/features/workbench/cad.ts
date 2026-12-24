/** Printable parts for reviewed models, in millimetres. STL to print, OpenSCAD to edit. */

type Inputs = Record<string, number>;
type Point = [x: number, y: number];
/** A flat outline pulled up to `tall`. The solid lies between `outer` and `inner`, matched point by point, anticlockwise. */
type Solid = { outer: Point[]; inner: Point[]; loop: boolean; tall: number };
type Part = { file: string; help: string; scad: string; solid: () => Solid };

const SIDES = 128;
const SIDE = 50, THICK = 15, HOLE = 4.2;      // the 50 mm wheel of engine/src/main.rs, for a 4 mm axle
const BUMP = 10, ROAD = 80;                   // the bump's height, and how wide a strip of road to print

const circle = (r: number): Point[] => Array.from({ length: SIDES }, (_, i) => {
  const a = (2 * Math.PI * i) / SIDES;
  return [r * Math.cos(a), r * Math.sin(a)];
});

function wheel(corner: number): Solid {
  const flat = SIDE / 2 - corner, steps = 16;
  const outer = [0, 1, 2, 3].flatMap((turn) => {
    const a = (turn * Math.PI) / 2;
    const arc = Array.from({ length: corner ? steps + 1 : 1 }, (_, i): Point => {
      const b = (i / steps) * (Math.PI / 2);
      return [flat + corner * Math.cos(b), flat + corner * Math.sin(b)];
    });
    const side = Array.from({ length: steps - 1 }, (_, i): Point => [flat - ((i + 1) / steps) * 2 * flat, SIDE / 2]);
    return [...arc, ...side].map(([x, y]): Point => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)]);
  });
  const inner = outer.map(([x, y]): Point => {
    const far = Math.hypot(x, y) / (HOLE / 2);
    return [x / far, y / far];
  });
  return { outer, inner, loop: true, tall: THICK };
}

function bump(width: number): Solid {
  const outer = Array.from({ length: 201 }, (_, i): Point => {
    const x = width * (1 - i / 200);          // right to left along the top, so the outline runs anticlockwise
    return [x, i % 200 ? (BUMP / 2) * (1 - Math.cos((2 * Math.PI * x) / width)) : 0];
  });
  return { outer, inner: outer.map(([x]) => [x, 0]), loop: false, tall: ROAD };
}

const PARTS: Record<string, (p: Inputs) => Part> = {
  // The cup formula assumes the centre of mass is 75 mm up. A solid cylinder 150 mm tall has exactly that.
  "cup-tilt/1": ({ radius_mm: r }) => ({
    file: `test-block-r${r}mm`,
    help: `A solid cylinder, ${r * 2} mm wide and 150 mm tall, has its centre of mass at the height this model assumes. `
      + "Print it with 100% infill, tilt it slowly and record the angle where it first moves.",
    scad: `// Print it solid so the weight is even.\ncylinder(h = 150, r = ${r}, $fn = ${SIDES});\n`,
    solid: () => ({ outer: circle(r), inner: circle(r).map(() => [0, 0]), loop: true, tall: 150 }),
  }),
  "square-wheel/1": ({ corner_mm: c }) => ({
    file: `square-wheel-corner-${c}mm`,
    help: `The 50 mm wheel with ${c} mm corners, ${THICK} mm thick, with a hole for a 4 mm axle. Print two and join them with a rod. `
      + "Move the slider to 0 and print the sharp pair too. Roll both slowly along a grippy track and film the axle against a ruler.",
    scad: `linear_extrude(${THICK}) difference() {\n  offset(r = ${c}, $fn = 64) square(${SIDE - 2 * c}, center = true);\n  circle(d = ${HOLE}, $fn = 48);\n}\n`,
    solid: () => wheel(c),
  }),
  "speed-bump/1": ({ width_mm: w }) => ({
    file: `speed-bump-${w}mm`,
    help: `The bump, ${w} mm long, 10 mm high and ${ROAD} mm wide. It prints on its side, which keeps the top smooth. `
      + `${w > 200 ? "It is longer than many printers, so you may have to cut it in two. " : ""}`
      + "Move the slider to 120 and print that one too. Film a toy car with 30 mm wheels crossing both at the same speed.",
    scad: `width = ${w};\nlinear_extrude(${ROAD}) polygon([for (i = [0:200]) let (x = width * i / 200) [x, ${BUMP / 2} * (1 - cos(360 * x / width))]]);\n`,
    solid: () => bump(w),
  }),
};

export const partFor = (template: string, params: Inputs): Part | null => PARTS[template]?.(params) ?? null;

/** Binary STL: an 80-byte header, a triangle count, then a normal, three corners and two spare bytes for each. */
export function stl({ outer, inner, loop, tall }: Solid): ArrayBuffer {
  const up = ([x, y]: Point, z: number) => [x, y, z];
  const triangles = outer.slice(0, loop ? undefined : -1).flatMap((a, i) => {
    const next = (i + 1) % outer.length, b = outer[next], c = inner[i], d = inner[next];
    return [
      [up(c, 0), up(b, 0), up(a, 0)], [up(c, 0), up(d, 0), up(b, 0)],                     // underneath
      [up(c, tall), up(a, tall), up(b, tall)], [up(c, tall), up(b, tall), up(d, tall)],   // on top
      [up(a, 0), up(b, 0), up(b, tall)], [up(a, 0), up(b, tall), up(a, tall)],            // outside
      [up(c, 0), up(d, tall), up(d, 0)], [up(c, 0), up(c, tall), up(d, tall)],            // inside
    ];
  }).filter((t) => new Set(t.map(String)).size === 3);      // where the outlines meet, some faces have no area
  const view = new DataView(new ArrayBuffer(84 + 50 * triangles.length));
  view.setUint32(80, triangles.length, true);
  // The normal stays zero: slicers work it out from the corner order, which runs anticlockwise from outside.
  triangles.forEach((t, n) => t.flat().forEach((v, i) => view.setFloat32(84 + 50 * n + 12 + 4 * i, v, true)));
  return view.buffer;
}

export function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
