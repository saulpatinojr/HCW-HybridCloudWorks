import React from 'react';

/** A word on a drawing. It takes the page's own font, like the rest of the page. */
export default function SvgText({
  x,
  y,
  size = 15,
  fill,
  weight = 600,
  anchor = 'start',
  children,
}) {
  return (
    <text x={x} y={y} fontSize={size} fontWeight={weight} fill={fill} textAnchor={anchor}>
      {children}
    </text>
  );
}
