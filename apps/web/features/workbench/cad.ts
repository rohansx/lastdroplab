/** Printable shapes for reviewed models, in millimetres. STL to print, OpenSCAD to edit. */

type Inputs = Record<string, number>;
type Cylinder = { radius: number; height: number };

// The cup formula assumes the centre of mass is 75 mm up. A solid cylinder 150 mm tall has exactly that.
const SHAPES: Record<string, (p: Inputs) => Cylinder> = {
  "cup-tilt/1": (p) => ({ radius: p.radius_mm, height: 150 }),
};
const SIDES = 128;

export const shapeFor = (template: string, params: Inputs) => SHAPES[template]?.(params) ?? null;

export const scad = ({ radius, height }: Cylinder) =>
  `// Last Drop Lab test block, millimetres. Print it solid so the weight is even.\ncylinder(h = ${height}, r = ${radius}, $fn = ${SIDES});\n`;

/** Binary STL: an 80-byte header, a triangle count, then a normal, three corners and two spare bytes for each. */
export function stl({ radius, height }: Cylinder): ArrayBuffer {
  const at = (i: number, z: number) => {
    const a = (2 * Math.PI * (i % SIDES)) / SIDES;
    return [radius * Math.cos(a), radius * Math.sin(a), z];
  };
  const triangles = Array.from({ length: SIDES }, (_, i) => [
    [[0, 0, 0], at(i + 1, 0), at(i, 0)],
    [[0, 0, height], at(i, height), at(i + 1, height)],
    [at(i, 0), at(i + 1, 0), at(i + 1, height)],
    [at(i, 0), at(i + 1, height), at(i, height)],
  ]).flat();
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
