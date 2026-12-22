/** Vervangt node:crypto in de browser. Ook cryptografisch veilig, zonder afrondingsvoordeel. */
const buffer = new Uint32Array(4_096);
let next = buffer.length;

export function randomInt(max: number): number {
  const limit = Math.floor(2 ** 32 / max) * max;
  for (;;) {
    if (next === buffer.length) {
      crypto.getRandomValues(buffer);
      next = 0;
    }
    const value = buffer[next++]!;
    if (value < limit) return value % max;
  }
}
