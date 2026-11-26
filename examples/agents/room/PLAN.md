# Reading corner plan

Room corner: floor y=0, back wall at z=-1.2, left wall at x=-1.8. Camera orbits slowly (azimuth about -25 to 25).

| element | file | declared size [w,h,d] m | options |
|---|---|---|---|
| armchair | elements/armchair.ts | [0.85, 0.85, 0.85] | `color` upholstery (default "#8a4b3c"), `legs` wood color |
| floorlamp | elements/floorlamp.ts | [0.36, 1.55, 0.36] | `shade` glow color (default warm "#ffb36b"), `metal` pole color; shade emissive (glows) |
| sidetable | elements/sidetable.ts | [0.50, 0.50, 0.50] | `color` wood color; round top, flat top surface at exactly y=0.50 |
| mug | elements/mug.ts | [0.11, 0.095, 0.08] | `color`; hollow lathe, handle on +X side; bbox centered |
| book | elements/book.ts | [0.22, 0.032, 0.16] | `color` cover color, `pages` page color; spine toward -X... (spine on the left, x=-0.11) |
| plant | elements/plant.ts | [0.42, 0.75, 0.42] | `leaf` leaf color, `pot` pot color |

Placement (x, z): armchair (-0.75,-0.6) turned 25 deg toward camera; side table (0.3,-0.75);
floor lamp (0.95,-0.9); plant (-1.45,-0.95); 3 books stacked on table (3 colors, small yaw each), mug on table beside them.
Reuse: book x3 with different colors (stack), plus floating-free second small book pair on the floor by the armchair.
Title in top-left corner via vector text.
