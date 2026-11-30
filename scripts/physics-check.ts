// Sanity check: carry and total distance per club on a flat all-fairway hole.
// Run with: npx tsx scripts/physics-check.ts
import { CLUBS, launch, newBall, step, SPIN } from '../src/physics';
import { Terrain, S } from '../src/terrain';
import { COURSES } from '../src/holes';

const t = new Terrain({ ...COURSES[1].holes[0], w: 600, h: 200, trees: undefined } as any);
t.surf.fill(S.FAIRWAY);
(t as any).trees.length = 0;
(t as any).treeGrid.clear();

function run(clubIdx: number, spin: number, surface: number) {
  t.surf.fill(surface);
  const b = newBall(20, 100);
  const club = CLUBS[clubIdx];
  launch(b, { aim: 0, carry: club.carry, club, spin, err: 0, shapeCurve: 0, spinMult: 1 });
  let carry = -1, time = 0;
  for (let i = 0; i < 100000; i++) {
    const e = step(b, 1 / 240, t, { x: 0, y: 0 }, null, Math.random);
    time += 1 / 240;
    if (e === 'bounce' && carry < 0) carry = b.x - 20;
    if (e === 'stop') break;
  }
  return { club: club.id, carry: carry.toFixed(0), total: (b.x - 20).toFixed(0), lateral: (b.y - 100).toFixed(1), apex: b.maxZ.toFixed(1), time: time.toFixed(1) };
}

console.log('FAIRWAY, no spin');
for (let i = 0; i < CLUBS.length - 2; i++) console.log(run(i, SPIN.NONE, S.FAIRWAY));
console.log('7I on green: none / back / top');
for (const sp of [SPIN.NONE, SPIN.BACK, SPIN.TOP]) console.log(run(3, sp, S.GREEN));
console.log('DR draw / fade lateral');
console.log(run(0, SPIN.DRAW, S.FAIRWAY), run(0, SPIN.FADE, S.FAIRWAY));
console.log('putter full on green');
console.log(run(8, 0, S.GREEN));
console.log('chip full: fairway / green / backspin on green');
console.log(run(7, 0, S.FAIRWAY), run(7, 0, S.GREEN), run(7, SPIN.BACK, S.GREEN));
