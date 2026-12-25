// Makes the seamless leather grain, which is then tinted into src/ui/leather-*.webp.
//   gcc -O3 -march=native tools/leather.c -lm -o leather && ./leather > leather.pgm
// Pebbles are cells around jittered points; the creases are where two cells meet.
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#define N 640
static float h[N][N];
static unsigned rnd(int x, int y, int s) { unsigned a = x * 374761393u + y * 668265263u + s * 2246822519u; a = (a ^ (a >> 13)) * 1274126177u; return a ^ (a >> 16); }
static float unit(int x, int y, int s) { return (rnd(x, y, s) & 0xffff) / 65535.f; }
static float smooth(float x, float y, int g, int s) {
  float u = x * g / N, v = y * g / N; int i = floorf(u), j = floorf(v); u -= i; v -= j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
#define P(a, b) unit((i + a + g) % g, (j + b + g) % g, s)
  return (P(0, 0) * (1 - u) + P(1, 0) * u) * (1 - v) + (P(0, 1) * (1 - u) + P(1, 1) * u) * v;
}
static float crease(float x, float y, int g, int s) {
  float u = x * g / N, v = y * g / N, a = 9, b = 9; int i = floorf(u), j = floorf(v);
  for (int m = -2; m <= 2; m++) for (int n = -2; n <= 2; n++) {
    int p = (i + m + 2 * g) % g, q = (j + n + 2 * g) % g;
    float dx = i + m + .1f + .8f * unit(p, q, s) - u, dy = j + n + .1f + .8f * unit(p, q, s + 7) - v, d = sqrtf(dx * dx + dy * dy);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return b - a;
}
int main(void) {
  for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) {
    float wx = x + 9 * (smooth(x, y, 20, 3) - .5f) + 3 * (smooth(x, y, 64, 4) - .5f), wy = y + 9 * (smooth(x, y, 20, 5) - .5f) + 3 * (smooth(x, y, 64, 6) - .5f);
    float big = 1 - expf(-crease(wx, wy, 58, 11) * 5.5f), small = 1 - expf(-crease(wx, wy, 128, 21) * 5);
    h[y][x] = big * (.75f + .4f * smooth(x, y, 10, 8)) + small * .28f + .12f * smooth(x, y, 200, 9);
  }
  printf("P5\n%d %d\n255\n", N, N);
  for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) {
    float dx = h[y][(x + 1) % N] - h[y][(x + N - 1) % N], dy = h[(y + 1) % N][x] - h[(y + N - 1) % N][x];
    float v = 128 - 62 * (dx * .55f + dy) + 26 * (h[y][x] - .95f);
    putchar(v < 0 ? 0 : v > 255 ? 255 : (int)v);
  }
}
