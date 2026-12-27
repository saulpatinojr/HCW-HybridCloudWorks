import React from 'react';

const SIZE = 44;
const HALF = SIZE * 0.866;

/** A block's three faces, in three mixes of Terraform's purple. */
const FACES = [
  ['#c9a8f0', '#9567c9', '#7b42bc'],
  ['#b48be0', '#7b42bc', '#623496'],
  ['#eaddff', '#b48be0', '#9567c9'],
];

/** The stack, one list for each floor: which blocks stand on it. */
const FLOORS = [4, 3, 2, 1].map((side) =>
  Array.from({ length: side * side }, (_, index) => [index % side, Math.floor(index / side)])
    .filter(([i, j]) => i + j < side)
    .sort((a, b) => a[0] + a[1] - (b[0] + b[1]))
);

const BLOCKS = FLOORS.flatMap((floor, level) =>
  floor.map(([i, j]) => ({
    key: `${level}-${i}-${j}`,
    x: Math.round(400 + (i - j) * HALF),
    y: Math.round(150 + ((i + j) * SIZE) / 2 - level * SIZE + 66),
    faces: FACES[(i + 2 * j + level) % 3],
  }))
);

const W = Math.round(HALF);
const H = SIZE / 2;

function Block({ x, y, faces }) {
  return (
    <>
      <path d={`M${x} ${y - SIZE}l${W} ${H}l-${W} ${H}l-${W} -${H}z`} fill={faces[0]} />
      <path d={`M${x - W} ${y - H}l${W} ${H}v${SIZE}l-${W} -${H}z`} fill={faces[1]} />
      <path d={`M${x + W} ${y - H}l-${W} ${H}v${SIZE}l${W} -${H}z`} fill={faces[2]} />
    </>
  );
}

/** The module the Landing Zone Builder's own hub starts from. */
const CODE = `module "connectivity" {
  source  = "Azure/avm-ptn-alz-
             connectivity-hub-and-spoke-vnet"
  version = "0.18.6"
}`;

export default function TerraformArt() {
  return (
    <div aria-hidden="true">
      <svg viewBox="200 20 400 330" className="ml-auto max-w-11/12">
        {BLOCKS.map((block) => (
          <Block key={block.key} x={block.x} y={block.y} faces={block.faces} />
        ))}
      </svg>
      <pre className="terraform-code font-mono">{CODE}</pre>
    </div>
  );
}
