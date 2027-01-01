# ADR-0002: Split the pipeline into compute() and colorize()

- Status: Accepted
- Date: 2026-05-23

## Context

A fractal pixel goes through three stages:

```text
viewport coords  →  escape iteration count  →  RGBA color
```

The seam between these stages can be placed in different spots, and the choice
of seam is the single most important interface in the whole application — it
determines what crosses the WASM↔JS boundary, what re-runs when the user
changes a setting, and how cleanly a future GPU slice could slot in.

## Decision

`fractal-core` exposes **two** functions:

- `compute(viewport, max_iter) → iteration buffer` — runs the escape-time loop
  and writes per-pixel iteration counts (e.g. a smooth-iteration `f32` per
  pixel) into a buffer that **lives in WASM linear memory**. The JS side
  holds a handle (offset + length), not a copy.
- `colorize(iteration buffer, palette) → RGBA buffer` — maps iteration counts
  to RGBA pixels using the chosen palette, into a `Uint8ClampedArray`-shaped
  buffer ready for `putImageData`.

Both functions are Rust; the seam is inside the Rust core, not at the WASM
boundary.

## Consequences

### Positive

- **Palette changes are cheap.** Changing the palette re-runs only
  `colorize`, not the expensive iteration loop. Enables an instant-repalette
  UX from slice 4 onward.
- **Algorithm and presentation stay cohesive in Rust** yet are cleanly
  separable.
- **The iteration buffer naturally becomes a GPU texture** if a future GPU
  slice happens — only `colorize` moves to a shader, not the whole pipeline.
- The compute output is a *meaningful* artifact (per-pixel escape data), not
  pre-baked pixels — useful for debugging and possible analytic features.

### Negative

- More plumbing than a single `render()` call. TypeScript must hold a handle
  to the WASM-memory iteration buffer rather than owning a copy.
- **Lifetime / invalidation must be managed**: any viewport, resolution, or
  `max_iter` change invalidates the iteration buffer. A clear ownership
  protocol is needed — likely the WASM side owns the buffer, and a handle is
  released when the JS side requests a recompute.

## Alternatives considered

- **One Rust function: `render(viewport, palette) → RGBA`.** Rejected.
  Absolute simplest slice 1, but any palette tweak forces a full recompute
  of every pixel's iteration count.
- **Counts out, color in JS.** WASM returns iteration counts; JS does the
  coloring. Rejected. Splits the domain across two languages — the smooth-
  coloring formula belongs next to the algorithm it interprets, not in glue
  code.

## Related

- [ADR-0001](0001-cpu-side-wasm-compute.md) — what compute() actually does.
- [ADR-0005](0005-core-and-wasm-crate-workspace.md) — both functions live in
  `fractal-core`; the WASM binding crate is a pass-through.

## Update — 2026-10-17 (#158)

The ownership protocol the Negative consequences anticipated is settled: the
WASM side owns the iteration buffer and JS holds **no** handle to it. The
binding records which frame the buffer holds and how many of its bands have
landed; `colorize` and the inspector's `probe_pixel` read it in place and
refuse while the frame is incomplete (a render abandoned partway), so the
invalidation rule is enforced in Rust rather than by JS dropping a stale
pointer. The seam is unchanged: compute and colorize are still separate
calls, and a palette change still re-runs only colorize.

## Update — 2026-11-10 (#170)

A pan no longer invalidates the buffer. When a new frame is the complete
frame the buffer holds, panned by whole pixels with nothing else changed
(zoom, size, `max_iter`, family and Field all equal), the binding shifts the
buffer in place and its bands compute only the pixels the pan exposed. The
main thread commits a pan in whole *buffer* pixels so this applies. The
shifted pixels keep the value sampled at the old frame's coordinates. Each pan
must be within 1% of a pixel of whole pixels (`fractal_core::SHIFT_TOLERANCE_PX`),
and a chain of pans must stay on the pixel grid of the frame it started from
(`fractal_core::on_pixel_grid`), so a carried pixel is within 2% of a pixel of
a fresh sample however many pans it survives. Past that, at the deepest zooms,
the frame is computed in full as before. A 20% pan at a
deep view (`z = 2·10⁸`, `max_iter = 4096`) went from ~3.6 s to ~1 s.

## Update — 2027-01-01

Raising `max_iter` no longer invalidates the buffer either. A pixel that escaped
within the old bound has the same value at any higher one, so when a new frame is
the complete frame the buffer holds at a higher `max_iter`, with nothing else
changed, its bands compute only the pixels inside the set
(`fractal_core::raise_rows_in_place`). The result is bit-identical to a fresh
frame, except that pixels carried by an earlier pan keep the 2% tolerance above.
Lowering `max_iter` still computes the frame in full: a stored value doesn't say
exactly at which step its orbit escaped.
