import FixedPointVector from "../lib/fixedpointvector.js";

const SHIFT = FixedPointVector.SHIFT;
const HALF = FixedPointVector.HALF;

export default class Triangle {
  constructor(vertexIndices, screenBuffer, screenSize) {
    this.buffer = screenBuffer;

    this.va = vertexIndices[0];
    this.vb = vertexIndices[1];
    this.vc = vertexIndices[2];

    // TODO the buffers should be shared across all triangles
    this.screenSize = screenSize;
    this.startBuffer = new Uint32Array(screenSize[1]);
    this.endBuffer = new Uint32Array(screenSize[1]);
  }

  // pixel row whose center (y + 0.5) is the first one at or below
  // the fixed point y coordinate: ceil(y - 0.5)
  static getCenterPixel(y) {
    return (y + HALF - 1) >> SHIFT;
  }

  scan(start, end, buffer) {
    const dx = end[0] - start[0];
    const dy = end[1] - start[1];

    // the fractional parts of the start point coordinates,
    // ie the location of the start point inside its pixel
    const start_x_fractional = start[0] & (FixedPointVector.ONE - 1);
    const start_y_fractional = start[1] & (FixedPointVector.ONE - 1);

    // start at the row containing the start point. end_y is the first row
    // the edge does not cover: the first row whose pixel center lies at or
    // below the end point
    let y = start[1] >> SHIFT;
    const end_y = Triangle.getCenterPixel(end[1]);

    // keep track of the edge's x coordinate as a fraction,
    // numerator / denominator, measured in pixels from the pixel center.
    // the denominator is dy, converted to pixel units.
    const denominator = dy << SHIFT;

    // the horizontal offset from the center of the start pixel to the edge,
    // at the pixel center's y coordinate, multiplied by dy.
    // this is the subpixel correction.
    let numerator =
      (dy * (start_x_fractional - HALF) - dx * (start_y_fractional - HALF)) | 0;

    // split the value into a whole number of pixels, rounded up, and a
    // remaining fraction in the range (-1, 0]. the whole number tells us
    // where the first pixel center at or to the right of the edge is,
    // counted from the start pixel
    const pixel = Math.ceil(numerator / denominator) | 0;
    numerator -= pixel * denominator;
    let x = (start[0] >> SHIFT) + pixel;

    // for each row we step down, x changes by dx / dy pixels. we split this
    // step into a whole number of pixels (rounded down), and a fraction in
    // the range [0, 1). for steep edges the whole number is 0 or -1, for
    // flat edges it can be larger. this way the loop below handles all edge
    // directions and slopes the same way.
    const x_step = Math.floor(dx / dy) | 0;
    const numerator_step = (dx - x_step * dy) << SHIFT;

    // if the start point lies below the pixel center, the edge does not
    // cover this row (its pixel center lies above the edge). so we step
    // down one row before we store any values
    if (start_y_fractional > HALF) {
      x += x_step;
      numerator += numerator_step;
      if (numerator > 0) {
        x++;
        numerator -= denominator;
      }
      y++;
    }

    while (y < end_y) {
      buffer[y] = x;

      x += x_step;
      numerator += numerator_step;
      if (numerator > 0) {
        x++;
        numerator -= denominator;
      }
      y++;
    }
  }

  scanEdge(va, vb) {
    // if vertex a is above vertex b then edge a->b is a left edge
    if (va[1] < vb[1]) {
      this.scan(va, vb, this.startBuffer);
    }

    // or, if vertex b is above vertex a then edge b->a is a right edge
    if (va[1] > vb[1]) {
      this.scan(vb, va, this.endBuffer);
    }

    // otherwise, vertex a and b will be a horizontal edge, so do nothing
  }

  // assumes floating point coordinates and ccw vertex order
  draw(coordinates, color) {
    const v = [];

    v[0] = new FixedPointVector(coordinates[this.va]);
    v[1] = new FixedPointVector(coordinates[this.vb]);
    v[2] = new FixedPointVector(coordinates[this.vc]);

    const ab = [v[1][0] - v[0][0], v[1][1] - v[0][1]];
    const ac = [v[2][0] - v[0][0], v[2][1] - v[0][1]];

    // backface culling
    if (ab[1] * ac[0] - ab[0] * ac[1] <= 0) {
      return;
    }

    this.scanEdge(v[0], v[1]);
    this.scanEdge(v[1], v[2]);
    this.scanEdge(v[2], v[0]);

    let y = Triangle.getCenterPixel(Math.min(v[0][1], v[1][1], v[2][1]));
    const ymax = Triangle.getCenterPixel(Math.max(v[0][1], v[1][1], v[2][1]));

    // initial offset: point to x=0 on the first line
    let screenOffset = y * this.screenSize[0];

    // bake final color as int32 RGBA value (little-endian)
    let finalColor = 255 << 24;
    finalColor += color[2] << 16;
    finalColor += color[1] << 8;
    finalColor += color[0];

    while (y < ymax) {
      let x = this.startBuffer[y];
      const endx = this.endBuffer[y];

      while (x < endx) {
        this.buffer[screenOffset + x] = finalColor;
        x++;
      }
      y++;

      // point to x=0 on the next line
      screenOffset += this.screenSize[0];
    }
  }
}
