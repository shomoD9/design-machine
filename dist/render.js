var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key2 of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key2) && key2 !== except)
        __defProp(to, key2, { get: () => from[key2], enumerable: !(desc = __getOwnPropDesc(from, key2)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// ../design-machine/node_modules/gifenc/dist/gifenc.js
var require_gifenc = __commonJS({
  "../design-machine/node_modules/gifenc/dist/gifenc.js"(exports) {
    var __defProp2 = Object.defineProperty;
    var __markAsModule = (target) => __defProp2(target, "__esModule", { value: true });
    var __export2 = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    __markAsModule(exports);
    __export2(exports, {
      GIFEncoder: () => GIFEncoder2,
      applyPalette: () => applyPalette2,
      default: () => src_default,
      nearestColor: () => nearestColor,
      nearestColorIndex: () => nearestColorIndex,
      nearestColorIndexWithDistance: () => nearestColorIndexWithDistance,
      prequantize: () => prequantize,
      quantize: () => quantize2,
      snapColorsToPalette: () => snapColorsToPalette
    });
    var constants_default = {
      signature: "GIF",
      version: "89a",
      trailer: 59,
      extensionIntroducer: 33,
      applicationExtensionLabel: 255,
      graphicControlExtensionLabel: 249,
      imageSeparator: 44,
      signatureSize: 3,
      versionSize: 3,
      globalColorTableFlagMask: 128,
      colorResolutionMask: 112,
      sortFlagMask: 8,
      globalColorTableSizeMask: 7,
      applicationIdentifierSize: 8,
      applicationAuthCodeSize: 3,
      disposalMethodMask: 28,
      userInputFlagMask: 2,
      transparentColorFlagMask: 1,
      localColorTableFlagMask: 128,
      interlaceFlagMask: 64,
      idSortFlagMask: 32,
      localColorTableSizeMask: 7
    };
    function createStream(initialCapacity = 256) {
      let cursor = 0;
      let contents = new Uint8Array(initialCapacity);
      return {
        get buffer() {
          return contents.buffer;
        },
        reset() {
          cursor = 0;
        },
        bytesView() {
          return contents.subarray(0, cursor);
        },
        bytes() {
          return contents.slice(0, cursor);
        },
        writeByte(byte) {
          expand(cursor + 1);
          contents[cursor] = byte;
          cursor++;
        },
        writeBytes(data, offset = 0, byteLength = data.length) {
          expand(cursor + byteLength);
          for (let i = 0; i < byteLength; i++) {
            contents[cursor++] = data[i + offset];
          }
        },
        writeBytesView(data, offset = 0, byteLength = data.byteLength) {
          expand(cursor + byteLength);
          contents.set(data.subarray(offset, offset + byteLength), cursor);
          cursor += byteLength;
        }
      };
      function expand(newCapacity) {
        var prevCapacity = contents.length;
        if (prevCapacity >= newCapacity)
          return;
        var CAPACITY_DOUBLING_MAX = 1024 * 1024;
        newCapacity = Math.max(newCapacity, prevCapacity * (prevCapacity < CAPACITY_DOUBLING_MAX ? 2 : 1.125) >>> 0);
        if (prevCapacity != 0)
          newCapacity = Math.max(newCapacity, 256);
        const oldContents = contents;
        contents = new Uint8Array(newCapacity);
        if (cursor > 0)
          contents.set(oldContents.subarray(0, cursor), 0);
      }
    }
    var BITS = 12;
    var DEFAULT_HSIZE = 5003;
    var MASKS = [
      0,
      1,
      3,
      7,
      15,
      31,
      63,
      127,
      255,
      511,
      1023,
      2047,
      4095,
      8191,
      16383,
      32767,
      65535
    ];
    function lzwEncode(width, height, pixels, colorDepth, outStream = createStream(512), accum = new Uint8Array(256), htab = new Int32Array(DEFAULT_HSIZE), codetab = new Int32Array(DEFAULT_HSIZE)) {
      const hsize = htab.length;
      const initCodeSize = Math.max(2, colorDepth);
      accum.fill(0);
      codetab.fill(0);
      htab.fill(-1);
      let cur_accum = 0;
      let cur_bits = 0;
      const init_bits = initCodeSize + 1;
      const g_init_bits = init_bits;
      let clear_flg = false;
      let n_bits = g_init_bits;
      let maxcode = (1 << n_bits) - 1;
      const ClearCode = 1 << init_bits - 1;
      const EOFCode = ClearCode + 1;
      let free_ent = ClearCode + 2;
      let a_count = 0;
      let ent = pixels[0];
      let hshift = 0;
      for (let fcode = hsize; fcode < 65536; fcode *= 2) {
        ++hshift;
      }
      hshift = 8 - hshift;
      outStream.writeByte(initCodeSize);
      output(ClearCode);
      const length = pixels.length;
      for (let idx = 1; idx < length; idx++) {
        next_block: {
          const c = pixels[idx];
          const fcode = (c << BITS) + ent;
          let i = c << hshift ^ ent;
          if (htab[i] === fcode) {
            ent = codetab[i];
            break next_block;
          }
          const disp = i === 0 ? 1 : hsize - i;
          while (htab[i] >= 0) {
            i -= disp;
            if (i < 0)
              i += hsize;
            if (htab[i] === fcode) {
              ent = codetab[i];
              break next_block;
            }
          }
          output(ent);
          ent = c;
          if (free_ent < 1 << BITS) {
            codetab[i] = free_ent++;
            htab[i] = fcode;
          } else {
            htab.fill(-1);
            free_ent = ClearCode + 2;
            clear_flg = true;
            output(ClearCode);
          }
        }
      }
      output(ent);
      output(EOFCode);
      outStream.writeByte(0);
      return outStream.bytesView();
      function output(code) {
        cur_accum &= MASKS[cur_bits];
        if (cur_bits > 0)
          cur_accum |= code << cur_bits;
        else
          cur_accum = code;
        cur_bits += n_bits;
        while (cur_bits >= 8) {
          accum[a_count++] = cur_accum & 255;
          if (a_count >= 254) {
            outStream.writeByte(a_count);
            outStream.writeBytesView(accum, 0, a_count);
            a_count = 0;
          }
          cur_accum >>= 8;
          cur_bits -= 8;
        }
        if (free_ent > maxcode || clear_flg) {
          if (clear_flg) {
            n_bits = g_init_bits;
            maxcode = (1 << n_bits) - 1;
            clear_flg = false;
          } else {
            ++n_bits;
            maxcode = n_bits === BITS ? 1 << n_bits : (1 << n_bits) - 1;
          }
        }
        if (code == EOFCode) {
          while (cur_bits > 0) {
            accum[a_count++] = cur_accum & 255;
            if (a_count >= 254) {
              outStream.writeByte(a_count);
              outStream.writeBytesView(accum, 0, a_count);
              a_count = 0;
            }
            cur_accum >>= 8;
            cur_bits -= 8;
          }
          if (a_count > 0) {
            outStream.writeByte(a_count);
            outStream.writeBytesView(accum, 0, a_count);
            a_count = 0;
          }
        }
      }
    }
    var lzwEncode_default = lzwEncode;
    function rgb888_to_rgb565(r, g, b) {
      return r << 8 & 63488 | g << 2 & 992 | b >> 3;
    }
    function rgba8888_to_rgba4444(r, g, b, a) {
      return r >> 4 | g & 240 | (b & 240) << 4 | (a & 240) << 8;
    }
    function rgb888_to_rgb444(r, g, b) {
      return r >> 4 << 8 | g & 240 | b >> 4;
    }
    function clamp(value, min, max) {
      return value < min ? min : value > max ? max : value;
    }
    function sqr(value) {
      return value * value;
    }
    function find_nn(bins, idx, hasAlpha) {
      var nn = 0;
      var err = 1e100;
      const bin1 = bins[idx];
      const n1 = bin1.cnt;
      const wa = bin1.ac;
      const wr = bin1.rc;
      const wg = bin1.gc;
      const wb = bin1.bc;
      for (var i = bin1.fw; i != 0; i = bins[i].fw) {
        const bin = bins[i];
        const n2 = bin.cnt;
        const nerr2 = n1 * n2 / (n1 + n2);
        if (nerr2 >= err)
          continue;
        var nerr = 0;
        if (hasAlpha) {
          nerr += nerr2 * sqr(bin.ac - wa);
          if (nerr >= err)
            continue;
        }
        nerr += nerr2 * sqr(bin.rc - wr);
        if (nerr >= err)
          continue;
        nerr += nerr2 * sqr(bin.gc - wg);
        if (nerr >= err)
          continue;
        nerr += nerr2 * sqr(bin.bc - wb);
        if (nerr >= err)
          continue;
        err = nerr;
        nn = i;
      }
      bin1.err = err;
      bin1.nn = nn;
    }
    function create_bin() {
      return {
        ac: 0,
        rc: 0,
        gc: 0,
        bc: 0,
        cnt: 0,
        nn: 0,
        fw: 0,
        bk: 0,
        tm: 0,
        mtm: 0,
        err: 0
      };
    }
    function create_bin_list(data, format) {
      const bincount = format === "rgb444" ? 4096 : 65536;
      const bins = new Array(bincount);
      const size = data.length;
      if (format === "rgba4444") {
        for (let i = 0; i < size; ++i) {
          const color = data[i];
          const a = color >> 24 & 255;
          const b = color >> 16 & 255;
          const g = color >> 8 & 255;
          const r = color & 255;
          const index = rgba8888_to_rgba4444(r, g, b, a);
          let bin = index in bins ? bins[index] : bins[index] = create_bin();
          bin.rc += r;
          bin.gc += g;
          bin.bc += b;
          bin.ac += a;
          bin.cnt++;
        }
      } else if (format === "rgb444") {
        for (let i = 0; i < size; ++i) {
          const color = data[i];
          const b = color >> 16 & 255;
          const g = color >> 8 & 255;
          const r = color & 255;
          const index = rgb888_to_rgb444(r, g, b);
          let bin = index in bins ? bins[index] : bins[index] = create_bin();
          bin.rc += r;
          bin.gc += g;
          bin.bc += b;
          bin.cnt++;
        }
      } else {
        for (let i = 0; i < size; ++i) {
          const color = data[i];
          const b = color >> 16 & 255;
          const g = color >> 8 & 255;
          const r = color & 255;
          const index = rgb888_to_rgb565(r, g, b);
          let bin = index in bins ? bins[index] : bins[index] = create_bin();
          bin.rc += r;
          bin.gc += g;
          bin.bc += b;
          bin.cnt++;
        }
      }
      return bins;
    }
    function quantize2(rgba, maxColors, opts = {}) {
      const {
        format = "rgb565",
        clearAlpha = true,
        clearAlphaColor = 0,
        clearAlphaThreshold = 0,
        oneBitAlpha = false
      } = opts;
      if (!rgba || !rgba.buffer) {
        throw new Error("quantize() expected RGBA Uint8Array data");
      }
      if (!(rgba instanceof Uint8Array) && !(rgba instanceof Uint8ClampedArray)) {
        throw new Error("quantize() expected RGBA Uint8Array data");
      }
      const data = new Uint32Array(rgba.buffer);
      let useSqrt = opts.useSqrt !== false;
      const hasAlpha = format === "rgba4444";
      const bins = create_bin_list(data, format);
      const bincount = bins.length;
      const bincountMinusOne = bincount - 1;
      const heap = new Uint32Array(bincount + 1);
      var maxbins = 0;
      for (var i = 0; i < bincount; ++i) {
        const bin = bins[i];
        if (bin != null) {
          var d = 1 / bin.cnt;
          if (hasAlpha)
            bin.ac *= d;
          bin.rc *= d;
          bin.gc *= d;
          bin.bc *= d;
          bins[maxbins++] = bin;
        }
      }
      if (sqr(maxColors) / maxbins < 0.022) {
        useSqrt = false;
      }
      var i = 0;
      for (; i < maxbins - 1; ++i) {
        bins[i].fw = i + 1;
        bins[i + 1].bk = i;
        if (useSqrt)
          bins[i].cnt = Math.sqrt(bins[i].cnt);
      }
      if (useSqrt)
        bins[i].cnt = Math.sqrt(bins[i].cnt);
      var h, l, l2;
      for (i = 0; i < maxbins; ++i) {
        find_nn(bins, i, false);
        var err = bins[i].err;
        for (l = ++heap[0]; l > 1; l = l2) {
          l2 = l >> 1;
          if (bins[h = heap[l2]].err <= err)
            break;
          heap[l] = h;
        }
        heap[l] = i;
      }
      var extbins = maxbins - maxColors;
      for (i = 0; i < extbins; ) {
        var tb;
        for (; ; ) {
          var b1 = heap[1];
          tb = bins[b1];
          if (tb.tm >= tb.mtm && bins[tb.nn].mtm <= tb.tm)
            break;
          if (tb.mtm == bincountMinusOne)
            b1 = heap[1] = heap[heap[0]--];
          else {
            find_nn(bins, b1, false);
            tb.tm = i;
          }
          var err = bins[b1].err;
          for (l = 1; (l2 = l + l) <= heap[0]; l = l2) {
            if (l2 < heap[0] && bins[heap[l2]].err > bins[heap[l2 + 1]].err)
              l2++;
            if (err <= bins[h = heap[l2]].err)
              break;
            heap[l] = h;
          }
          heap[l] = b1;
        }
        var nb = bins[tb.nn];
        var n1 = tb.cnt;
        var n2 = nb.cnt;
        var d = 1 / (n1 + n2);
        if (hasAlpha)
          tb.ac = d * (n1 * tb.ac + n2 * nb.ac);
        tb.rc = d * (n1 * tb.rc + n2 * nb.rc);
        tb.gc = d * (n1 * tb.gc + n2 * nb.gc);
        tb.bc = d * (n1 * tb.bc + n2 * nb.bc);
        tb.cnt += nb.cnt;
        tb.mtm = ++i;
        bins[nb.bk].fw = nb.fw;
        bins[nb.fw].bk = nb.bk;
        nb.mtm = bincountMinusOne;
      }
      let palette = [];
      var k = 0;
      for (i = 0; ; ++k) {
        let r = clamp(Math.round(bins[i].rc), 0, 255);
        let g = clamp(Math.round(bins[i].gc), 0, 255);
        let b = clamp(Math.round(bins[i].bc), 0, 255);
        let a = 255;
        if (hasAlpha) {
          a = clamp(Math.round(bins[i].ac), 0, 255);
          if (oneBitAlpha) {
            const threshold2 = typeof oneBitAlpha === "number" ? oneBitAlpha : 127;
            a = a <= threshold2 ? 0 : 255;
          }
          if (clearAlpha && a <= clearAlphaThreshold) {
            r = g = b = clearAlphaColor;
            a = 0;
          }
        }
        const color = hasAlpha ? [r, g, b, a] : [r, g, b];
        const exists = existsInPalette(palette, color);
        if (!exists)
          palette.push(color);
        if ((i = bins[i].fw) == 0)
          break;
      }
      return palette;
    }
    function existsInPalette(palette, color) {
      for (let i = 0; i < palette.length; i++) {
        const p = palette[i];
        let matchesRGB = p[0] === color[0] && p[1] === color[1] && p[2] === color[2];
        let matchesAlpha = p.length >= 4 && color.length >= 4 ? p[3] === color[3] : true;
        if (matchesRGB && matchesAlpha)
          return true;
      }
      return false;
    }
    function euclideanDistanceSquared(a, b) {
      var sum = 0;
      var n;
      for (n = 0; n < a.length; n++) {
        const dx = a[n] - b[n];
        sum += dx * dx;
      }
      return sum;
    }
    function roundStep(byte, step) {
      return step > 1 ? Math.round(byte / step) * step : byte;
    }
    function prequantize(rgba, { roundRGB = 5, roundAlpha = 10, oneBitAlpha = null } = {}) {
      const data = new Uint32Array(rgba.buffer);
      for (let i = 0; i < data.length; i++) {
        const color = data[i];
        let a = color >> 24 & 255;
        let b = color >> 16 & 255;
        let g = color >> 8 & 255;
        let r = color & 255;
        a = roundStep(a, roundAlpha);
        if (oneBitAlpha) {
          const threshold2 = typeof oneBitAlpha === "number" ? oneBitAlpha : 127;
          a = a <= threshold2 ? 0 : 255;
        }
        r = roundStep(r, roundRGB);
        g = roundStep(g, roundRGB);
        b = roundStep(b, roundRGB);
        data[i] = a << 24 | b << 16 | g << 8 | r << 0;
      }
    }
    function applyPalette2(rgba, palette, format = "rgb565") {
      if (!rgba || !rgba.buffer) {
        throw new Error("quantize() expected RGBA Uint8Array data");
      }
      if (!(rgba instanceof Uint8Array) && !(rgba instanceof Uint8ClampedArray)) {
        throw new Error("quantize() expected RGBA Uint8Array data");
      }
      if (palette.length > 256) {
        throw new Error("applyPalette() only works with 256 colors or less");
      }
      const data = new Uint32Array(rgba.buffer);
      const length = data.length;
      const bincount = format === "rgb444" ? 4096 : 65536;
      const index = new Uint8Array(length);
      const cache = new Array(bincount);
      const hasAlpha = format === "rgba4444";
      if (format === "rgba4444") {
        for (let i = 0; i < length; i++) {
          const color = data[i];
          const a = color >> 24 & 255;
          const b = color >> 16 & 255;
          const g = color >> 8 & 255;
          const r = color & 255;
          const key2 = rgba8888_to_rgba4444(r, g, b, a);
          const idx = key2 in cache ? cache[key2] : cache[key2] = nearestColorIndexRGBA(r, g, b, a, palette);
          index[i] = idx;
        }
      } else {
        const rgb888_to_key = format === "rgb444" ? rgb888_to_rgb444 : rgb888_to_rgb565;
        for (let i = 0; i < length; i++) {
          const color = data[i];
          const b = color >> 16 & 255;
          const g = color >> 8 & 255;
          const r = color & 255;
          const key2 = rgb888_to_key(r, g, b);
          const idx = key2 in cache ? cache[key2] : cache[key2] = nearestColorIndexRGB(r, g, b, palette);
          index[i] = idx;
        }
      }
      return index;
    }
    function nearestColorIndexRGBA(r, g, b, a, palette) {
      let k = 0;
      let mindist = 1e100;
      for (let i = 0; i < palette.length; i++) {
        const px2 = palette[i];
        const a2 = px2[3];
        let curdist = sqr2(a2 - a);
        if (curdist > mindist)
          continue;
        const r2 = px2[0];
        curdist += sqr2(r2 - r);
        if (curdist > mindist)
          continue;
        const g2 = px2[1];
        curdist += sqr2(g2 - g);
        if (curdist > mindist)
          continue;
        const b2 = px2[2];
        curdist += sqr2(b2 - b);
        if (curdist > mindist)
          continue;
        mindist = curdist;
        k = i;
      }
      return k;
    }
    function nearestColorIndexRGB(r, g, b, palette) {
      let k = 0;
      let mindist = 1e100;
      for (let i = 0; i < palette.length; i++) {
        const px2 = palette[i];
        const r2 = px2[0];
        let curdist = sqr2(r2 - r);
        if (curdist > mindist)
          continue;
        const g2 = px2[1];
        curdist += sqr2(g2 - g);
        if (curdist > mindist)
          continue;
        const b2 = px2[2];
        curdist += sqr2(b2 - b);
        if (curdist > mindist)
          continue;
        mindist = curdist;
        k = i;
      }
      return k;
    }
    function snapColorsToPalette(palette, knownColors, threshold2 = 5) {
      if (!palette.length || !knownColors.length)
        return;
      const paletteRGB = palette.map((p) => p.slice(0, 3));
      const thresholdSq = threshold2 * threshold2;
      const dim = palette[0].length;
      for (let i = 0; i < knownColors.length; i++) {
        let color = knownColors[i];
        if (color.length < dim) {
          color = [color[0], color[1], color[2], 255];
        } else if (color.length > dim) {
          color = color.slice(0, 3);
        } else {
          color = color.slice();
        }
        const r = nearestColorIndexWithDistance(paletteRGB, color.slice(0, 3), euclideanDistanceSquared);
        const idx = r[0];
        const distanceSq = r[1];
        if (distanceSq > 0 && distanceSq <= thresholdSq) {
          palette[idx] = color;
        }
      }
    }
    function sqr2(a) {
      return a * a;
    }
    function nearestColorIndex(colors, pixel, distanceFn = euclideanDistanceSquared) {
      let minDist = Infinity;
      let minDistIndex = -1;
      for (let j = 0; j < colors.length; j++) {
        const paletteColor = colors[j];
        const dist = distanceFn(pixel, paletteColor);
        if (dist < minDist) {
          minDist = dist;
          minDistIndex = j;
        }
      }
      return minDistIndex;
    }
    function nearestColorIndexWithDistance(colors, pixel, distanceFn = euclideanDistanceSquared) {
      let minDist = Infinity;
      let minDistIndex = -1;
      for (let j = 0; j < colors.length; j++) {
        const paletteColor = colors[j];
        const dist = distanceFn(pixel, paletteColor);
        if (dist < minDist) {
          minDist = dist;
          minDistIndex = j;
        }
      }
      return [minDistIndex, minDist];
    }
    function nearestColor(colors, pixel, distanceFn = euclideanDistanceSquared) {
      return colors[nearestColorIndex(colors, pixel, distanceFn)];
    }
    function GIFEncoder2(opt = {}) {
      const { initialCapacity = 4096, auto = true } = opt;
      const stream = createStream(initialCapacity);
      const HSIZE = 5003;
      const accum = new Uint8Array(256);
      const htab = new Int32Array(HSIZE);
      const codetab = new Int32Array(HSIZE);
      let hasInit = false;
      return {
        reset() {
          stream.reset();
          hasInit = false;
        },
        finish() {
          stream.writeByte(constants_default.trailer);
        },
        bytes() {
          return stream.bytes();
        },
        bytesView() {
          return stream.bytesView();
        },
        get buffer() {
          return stream.buffer;
        },
        get stream() {
          return stream;
        },
        writeHeader,
        writeFrame(index, width, height, opts = {}) {
          const {
            transparent = false,
            transparentIndex = 0,
            delay = 0,
            palette = null,
            repeat = 0,
            colorDepth = 8,
            dispose = -1
          } = opts;
          let first = false;
          if (auto) {
            if (!hasInit) {
              first = true;
              writeHeader();
              hasInit = true;
            }
          } else {
            first = Boolean(opts.first);
          }
          width = Math.max(0, Math.floor(width));
          height = Math.max(0, Math.floor(height));
          if (first) {
            if (!palette) {
              throw new Error("First frame must include a { palette } option");
            }
            encodeLogicalScreenDescriptor(stream, width, height, palette, colorDepth);
            encodeColorTable(stream, palette);
            if (repeat >= 0) {
              encodeNetscapeExt(stream, repeat);
            }
          }
          const delayTime = Math.round(delay / 10);
          encodeGraphicControlExt(stream, dispose, delayTime, transparent, transparentIndex);
          const useLocalColorTable = Boolean(palette) && !first;
          encodeImageDescriptor(stream, width, height, useLocalColorTable ? palette : null);
          if (useLocalColorTable)
            encodeColorTable(stream, palette);
          encodePixels(stream, index, width, height, colorDepth, accum, htab, codetab);
        }
      };
      function writeHeader() {
        writeUTFBytes(stream, "GIF89a");
      }
    }
    function encodeGraphicControlExt(stream, dispose, delay, transparent, transparentIndex) {
      stream.writeByte(33);
      stream.writeByte(249);
      stream.writeByte(4);
      if (transparentIndex < 0) {
        transparentIndex = 0;
        transparent = false;
      }
      var transp, disp;
      if (!transparent) {
        transp = 0;
        disp = 0;
      } else {
        transp = 1;
        disp = 2;
      }
      if (dispose >= 0) {
        disp = dispose & 7;
      }
      disp <<= 2;
      const userInput = 0;
      stream.writeByte(0 | disp | userInput | transp);
      writeUInt16(stream, delay);
      stream.writeByte(transparentIndex || 0);
      stream.writeByte(0);
    }
    function encodeLogicalScreenDescriptor(stream, width, height, palette, colorDepth = 8) {
      const globalColorTableFlag = 1;
      const sortFlag = 0;
      const globalColorTableSize = colorTableSize(palette.length) - 1;
      const fields = globalColorTableFlag << 7 | colorDepth - 1 << 4 | sortFlag << 3 | globalColorTableSize;
      const backgroundColorIndex = 0;
      const pixelAspectRatio = 0;
      writeUInt16(stream, width);
      writeUInt16(stream, height);
      stream.writeBytes([fields, backgroundColorIndex, pixelAspectRatio]);
    }
    function encodeNetscapeExt(stream, repeat) {
      stream.writeByte(33);
      stream.writeByte(255);
      stream.writeByte(11);
      writeUTFBytes(stream, "NETSCAPE2.0");
      stream.writeByte(3);
      stream.writeByte(1);
      writeUInt16(stream, repeat);
      stream.writeByte(0);
    }
    function encodeColorTable(stream, palette) {
      const colorTableLength = 1 << colorTableSize(palette.length);
      for (let i = 0; i < colorTableLength; i++) {
        let color = [0, 0, 0];
        if (i < palette.length) {
          color = palette[i];
        }
        stream.writeByte(color[0]);
        stream.writeByte(color[1]);
        stream.writeByte(color[2]);
      }
    }
    function encodeImageDescriptor(stream, width, height, localPalette) {
      stream.writeByte(44);
      writeUInt16(stream, 0);
      writeUInt16(stream, 0);
      writeUInt16(stream, width);
      writeUInt16(stream, height);
      if (localPalette) {
        const interlace = 0;
        const sorted = 0;
        const palSize = colorTableSize(localPalette.length) - 1;
        stream.writeByte(128 | interlace | sorted | 0 | palSize);
      } else {
        stream.writeByte(0);
      }
    }
    function encodePixels(stream, index, width, height, colorDepth = 8, accum, htab, codetab) {
      lzwEncode_default(width, height, index, colorDepth, stream, accum, htab, codetab);
    }
    function writeUInt16(stream, short) {
      stream.writeByte(short & 255);
      stream.writeByte(short >> 8 & 255);
    }
    function writeUTFBytes(stream, text) {
      for (var i = 0; i < text.length; i++) {
        stream.writeByte(text.charCodeAt(i));
      }
    }
    function colorTableSize(length) {
      return Math.max(Math.ceil(Math.log2(length)), 1);
    }
    var src_default = GIFEncoder2;
  }
});

// src/engine/rng.ts
var mixVersion = 1;
function setRngVersion(v) {
  mixVersion = v;
}
var fmix = (h) => {
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  return (h ^ h >>> 16) >>> 0;
};
function makeRng(seed) {
  let s = mixVersion >= 2 ? fmix(fmix((seed | 0) ^ 2654435769) ^ 1663821227) || 1 : Math.imul((seed | 0) ^ 2654435769, 2246822507) >>> 0 || 1;
  const next = () => {
    s = s + 1831565813 | 0;
    let t = s;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  const r = next;
  r.float = (a = 0, b = 1) => a + (b - a) * next();
  r.int = (a, b) => Math.floor(a + (b - a + 1) * next());
  r.pick = (items) => items[Math.floor(next() * items.length)];
  r.chance = (p) => next() < p;
  r.gauss = () => {
    const u = 1 - next();
    const v = next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  return r;
}
var GRAD3 = [
  [1, 1, 0],
  [-1, 1, 0],
  [1, -1, 0],
  [-1, -1, 0],
  [1, 0, 1],
  [-1, 0, 1],
  [1, 0, -1],
  [-1, 0, -1],
  [0, 1, 1],
  [0, -1, 1],
  [0, 1, -1],
  [0, -1, -1]
];
function makeNoise(seed) {
  const rng = makeRng(seed ^ 20973);
  const p = new Uint8Array(256);
  for (let i = 0; i < 256; i++) p[i] = i;
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const t = p[i];
    p[i] = p[j];
    p[j] = t;
  }
  const perm = new Uint8Array(512);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const F3 = 1 / 3, G3 = 1 / 6;
  const n3 = (xin, yin, zin) => {
    const s = (xin + yin + zin) * F3;
    const i = Math.floor(xin + s), j = Math.floor(yin + s), k = Math.floor(zin + s);
    const t = (i + j + k) * G3;
    const x0 = xin - (i - t), y0 = yin - (j - t), z0 = zin - (k - t);
    let i1, j1, k1, i2, j2, k2;
    if (x0 >= y0) {
      if (y0 >= z0) {
        i1 = 1;
        j1 = 0;
        k1 = 0;
        i2 = 1;
        j2 = 1;
        k2 = 0;
      } else if (x0 >= z0) {
        i1 = 1;
        j1 = 0;
        k1 = 0;
        i2 = 1;
        j2 = 0;
        k2 = 1;
      } else {
        i1 = 0;
        j1 = 0;
        k1 = 1;
        i2 = 1;
        j2 = 0;
        k2 = 1;
      }
    } else {
      if (y0 < z0) {
        i1 = 0;
        j1 = 0;
        k1 = 1;
        i2 = 0;
        j2 = 1;
        k2 = 1;
      } else if (x0 < z0) {
        i1 = 0;
        j1 = 1;
        k1 = 0;
        i2 = 0;
        j2 = 1;
        k2 = 1;
      } else {
        i1 = 0;
        j1 = 1;
        k1 = 0;
        i2 = 1;
        j2 = 1;
        k2 = 0;
      }
    }
    const x1 = x0 - i1 + G3, y1 = y0 - j1 + G3, z1 = z0 - k1 + G3;
    const x2 = x0 - i2 + 2 * G3, y2 = y0 - j2 + 2 * G3, z2 = z0 - k2 + 2 * G3;
    const x3 = x0 - 1 + 3 * G3, y3 = y0 - 1 + 3 * G3, z3 = z0 - 1 + 3 * G3;
    const ii = i & 255, jj = j & 255, kk = k & 255;
    const corner = (x, y, z, gi) => {
      let tt = 0.6 - x * x - y * y - z * z;
      if (tt < 0) return 0;
      const g = GRAD3[gi % 12];
      tt *= tt;
      return tt * tt * (g[0] * x + g[1] * y + g[2] * z);
    };
    const n0 = corner(x0, y0, z0, perm[ii + perm[jj + perm[kk]]]);
    const n1 = corner(x1, y1, z1, perm[ii + i1 + perm[jj + j1 + perm[kk + k1]]]);
    const n2 = corner(x2, y2, z2, perm[ii + i2 + perm[jj + j2 + perm[kk + k2]]]);
    const nn3 = corner(x3, y3, z3, perm[ii + 1 + perm[jj + 1 + perm[kk + 1]]]);
    return 32 * (n0 + n1 + n2 + nn3);
  };
  const noise = (x, y, z = 0) => n3(x, y, z);
  noise.fbm = (x, y, opts = {}) => {
    const octaves = opts.octaves ?? 5, lac = opts.lacunarity ?? 2, gain = opts.gain ?? 0.5, z = opts.z ?? 0;
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * n3(x * freq, y * freq, z * freq + o * 17.3);
      norm += amp;
      amp *= gain;
      freq *= lac;
    }
    return sum / norm;
  };
  return noise;
}

// src/engine/color.ts
var color_exports = {};
__export(color_exports, {
  alpha: () => alpha,
  contrast: () => contrast,
  contrastLum: () => contrastLum,
  hex: () => hex,
  lum: () => lum,
  lumRGB: () => lumRGB,
  luma: () => luma,
  mix: () => mix,
  palettes: () => palettes,
  rgb: () => rgb,
  shade: () => shade
});
function rgb(c) {
  if (!c) return [0, 0, 0];
  c = c.trim();
  if (c[0] === "#") {
    let h = c.slice(1);
    if (h.length === 3 || h.length === 4) h = h.slice(0, 3).split("").map((x) => x + x).join("");
    const n = parseInt(h.slice(0, 6), 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  const m = c.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const [r, g, b] = m[1].split(",").map((x) => parseFloat(x));
    return [r, g, b];
  }
  return [0, 0, 0];
}
function hex([r, g, b]) {
  const h = (v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return "#" + h(r) + h(g) + h(b);
}
function mix(a, b, t) {
  const A = rgb(a), B = rgb(b);
  return hex([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}
function alpha(c, a) {
  const [r, g, b] = rgb(c);
  return `rgba(${r},${g},${b},${a})`;
}
var lin = (v) => {
  v /= 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};
function lumRGB(r, g, b) {
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function lum(c) {
  const [r, g, b] = rgb(c);
  return lumRGB(r, g, b);
}
function contrastLum(a, b) {
  const hi = Math.max(a, b), lo = Math.min(a, b);
  return (hi + 0.05) / (lo + 0.05);
}
function contrast(a, b) {
  return contrastLum(lum(a), lum(b));
}
function luma(r, g, b) {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}
function shade(c, amt) {
  return amt >= 0 ? mix(c, "#ffffff", amt) : mix(c, "#000000", -amt);
}
var palettes = {
  "indigo-orange": { colors: ["#151a45", "#2b3a8c", "#f26a3d", "#f2ead8"], note: "Two inks: ultramarine with a warm orange on cream." },
  "indigo-cream": { colors: ["#10154a", "#2c39c9", "#efe6d2"], note: "One blue ink on warm paper." },
  "riso-pink-blue": { colors: ["#0078bf", "#ff48b0", "#f7f2e8"], note: "Riso blue and fluorescent pink overprinting on off-white." },
  "riso-red-teal": { colors: ["#00838a", "#ff4c3b", "#f4efe6"], note: "Riso teal and bright red." },
  "mono-ink": { colors: ["#0b0b0b", "#f2f0eb"], note: "Black ink on off-white paper." },
  "mono-night": { colors: ["#050505", "#e9e6df"], note: "Light on black." },
  "tech-mono": { colors: ["#0a0a0a", "#1c1c1c", "#8a8a8a", "#f4f4f2"], note: "Near-black, graphite, mid grey, paper white: Perplexity and Linear style monochrome." },
  "teal-paper": { colors: ["#0f2a2e", "#1f6f6a", "#cfe3dc", "#f5f1e8"], note: "Deep teal to pale paper." },
  "terminal-green": { colors: ["#020a04", "#0e3a17", "#38ff6a", "#d8ffe0"], note: "Phosphor green on black." },
  "amber-crt": { colors: ["#0a0602", "#3a2205", "#ffb000", "#ffe9b8"], note: "Amber phosphor." },
  "dusk": { colors: ["#1a1030", "#4b2a6b", "#d9577a", "#ffb37a", "#ffe8c2"], note: "Violet night to apricot sky: luminous landscapes." },
  "dawn-field": { colors: ["#1d3b2a", "#5f8f4e", "#e8d9a8", "#f7c6a5", "#fff6e9"], note: "Green hills, pale gold light." },
  "airbrush-scifi": { colors: ["#0c1033", "#2a3f9d", "#e2416f", "#ff9e4a", "#ffe08a"], note: "1970s paperback sci-fi: navy, magenta, orange, yellow." },
  "signal-red": { colors: ["#111111", "#e6261f", "#f3f0e8"], note: "Black, one red, paper: Swiss and brutalist posters." },
  "electric": { colors: ["#000000", "#3d00ff", "#00e0ff", "#ffffff"], note: "Black with electric violet and cyan: launch gradients." },
  "sand-ink": { colors: ["#1e1b16", "#7a6a55", "#d9c7a7", "#f3ece0"], note: "Warm greys and sand: editorial calm." }
};

// src/engine/fx.ts
function newLayer(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  c.ctx = c.getContext("2d", { willReadFrequently: true });
  c.canvas = c;
  return c;
}
var sizeOf = (src) => {
  const s = src;
  return [s.naturalWidth || s.width, s.naturalHeight || s.height];
};
function copy(src, under) {
  const [w, h] = sizeOf(src);
  const L = newLayer(w, h);
  if (under) {
    L.ctx.fillStyle = under;
    L.ctx.fillRect(0, 0, w, h);
  }
  L.ctx.drawImage(src, 0, 0, w, h);
  return L;
}
function sample(src, w, h, under) {
  const L = newLayer(w, h);
  if (under) {
    L.ctx.fillStyle = under;
    L.ctx.fillRect(0, 0, w, h);
  }
  L.ctx.imageSmoothingEnabled = true;
  L.ctx.imageSmoothingQuality = "high";
  L.ctx.drawImage(src, 0, 0, w, h);
  return L.ctx.getImageData(0, 0, w, h);
}
function toneOf(t, o) {
  if (o.invert) t = 1 - t;
  t = (t - 0.5) * (1 + (o.contrast ?? 0)) + 0.5 + (o.brightness ?? 0);
  t = Math.min(1, Math.max(0, t));
  if (o.gamma && o.gamma !== 1) t = Math.pow(t, o.gamma);
  return t;
}
function bayer(n) {
  let m = [0];
  let size = 1;
  while (size < n) {
    const next = new Array(size * 2 * size * 2);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const v = m[y * size + x] * 4;
        next[y * 2 * size + x] = v;
        next[y * 2 * size + x + size] = v + 2;
        next[(y + size) * 2 * size + x] = v + 3;
        next[(y + size) * 2 * size + x + size] = v + 1;
      }
    m = next;
    size *= 2;
  }
  return m.map((v) => (v + 0.5) / (n * n));
}
var BLUE = null;
function blueNoise() {
  if (BLUE) return BLUE;
  const N = 64, rng = makeRng(1337);
  const w = new Float32Array(N * N).map(() => rng());
  const hp = new Float32Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let s = 0;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) s += w[(y + dy + N) % N * N + (x + dx + N) % N];
      hp[y * N + x] = w[y * N + x] - s / 25;
    }
  const idx = Array.from(hp.keys()).sort((a, b) => hp[a] - hp[b]);
  BLUE = new Float32Array(N * N);
  idx.forEach((i, r) => BLUE[i] = (r + 0.5) / (N * N));
  return BLUE;
}
function ditherByColor(d, sw, sh, pal, method, out) {
  const nearest = (r, g, b) => {
    let best = 0, bd = Infinity;
    for (let k = 0; k < pal.length; k++) {
      const dr = r - pal[k][0], dg = g - pal[k][1], db = b - pal[k][2];
      const dist = 2 * dr * dr + 4 * dg * dg + 3 * db * db;
      if (dist < bd) {
        bd = dist;
        best = k;
      }
    }
    return best;
  };
  if (method === "floyd" || method === "atkinson") {
    const v = new Float32Array(sw * sh * 3);
    for (let i = 0; i < sw * sh; i++) {
      v[i * 3] = d[i * 4];
      v[i * 3 + 1] = d[i * 4 + 1];
      v[i * 3 + 2] = d[i * 4 + 2];
    }
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        const i = y * sw + x;
        const q = nearest(v[i * 3], v[i * 3 + 1], v[i * 3 + 2]);
        out[i] = q;
        const e = [v[i * 3] - pal[q][0], v[i * 3 + 1] - pal[q][1], v[i * 3 + 2] - pal[q][2]];
        const add = (dx, dy, f) => {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || xx >= sw || yy >= sh) return;
          const j = (yy * sw + xx) * 3;
          v[j] += e[0] * f;
          v[j + 1] += e[1] * f;
          v[j + 2] += e[2] * f;
        };
        if (method === "floyd") {
          add(1, 0, 7 / 16);
          add(-1, 1, 3 / 16);
          add(0, 1, 5 / 16);
          add(1, 1, 1 / 16);
        } else {
          add(1, 0, 1 / 8);
          add(2, 0, 1 / 8);
          add(-1, 1, 1 / 8);
          add(0, 1, 1 / 8);
          add(1, 1, 1 / 8);
          add(0, 2, 1 / 8);
        }
      }
  } else {
    const n = method === "bayer2" ? 2 : method === "bayer8" ? 8 : 4;
    const m = method === "blue" ? blueNoise() : bayer(n);
    const mn = method === "blue" ? 64 : n;
    const spread = 255 / Math.max(2, pal.length - 1);
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        const i = y * sw + x, off = (m[y % mn * mn + x % mn] - 0.5) * spread;
        out[i] = nearest(d[i * 4] + off, d[i * 4 + 1] + off, d[i * 4 + 2] + off);
      }
  }
}
function dither(src, o = {}) {
  const [w, h] = sizeOf(src);
  const scale = Math.max(1, o.scale ?? 2);
  const sw = Math.ceil(w / scale), sh = Math.ceil(h / scale);
  const ink = o.ink ?? "#0b0b0b", paper = o.paper ?? "#f2f0eb";
  const steps = Math.max(2, o.levels ?? 2);
  const pal = (o.palette ?? Array.from({ length: steps }, (_, i) => mix(ink, paper, i / (steps - 1)))).map(rgb);
  if (o.match !== "color") pal.sort((a, b) => luma(a[0], a[1], a[2]) - luma(b[0], b[1], b[2]));
  const N = pal.length;
  const lightest = pal[N - 1];
  const img = sample(src, sw, sh, o.keepAlpha ? void 0 : o.palette ? `rgb(${lightest[0]},${lightest[1]},${lightest[2]})` : o.paper ?? "#f2f0eb");
  const d = img.data;
  const t = new Float32Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) t[i] = toneOf(luma(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]), o);
  const out = new Uint8Array(sw * sh);
  const method = o.method ?? "bayer4";
  if (o.match === "color" && o.palette) {
    ditherByColor(d, sw, sh, pal, method, out);
  } else if (method === "floyd" || method === "atkinson") {
    const v = t.map((x) => x * (N - 1));
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        const i = y * sw + x;
        const q = Math.max(0, Math.min(N - 1, Math.round(v[i])));
        out[i] = q;
        const e = v[i] - q;
        const add = (dx, dy, f) => {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && xx < sw && yy < sh) v[yy * sw + xx] += e * f;
        };
        if (method === "floyd") {
          add(1, 0, 7 / 16);
          add(-1, 1, 3 / 16);
          add(0, 1, 5 / 16);
          add(1, 1, 1 / 16);
        } else {
          add(1, 0, 1 / 8);
          add(2, 0, 1 / 8);
          add(-1, 1, 1 / 8);
          add(0, 1, 1 / 8);
          add(1, 1, 1 / 8);
          add(0, 2, 1 / 8);
        }
      }
  } else {
    const n = method === "bayer2" ? 2 : method === "bayer8" ? 8 : 4;
    const m = method === "blue" ? blueNoise() : bayer(n);
    const mn = method === "blue" ? 64 : n;
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        const i = y * sw + x;
        const v = t[i] * (N - 1);
        const base = Math.min(N - 2, Math.floor(v));
        const frac = v - base;
        out[i] = Math.max(0, base + (frac > m[y % mn * mn + x % mn] ? 1 : 0));
      }
  }
  for (let i = 0; i < sw * sh; i++) {
    const c = pal[out[i]];
    d[i * 4] = c[0];
    d[i * 4 + 1] = c[1];
    d[i * 4 + 2] = c[2];
    if (o.clearPaper && out[i] === N - 1) d[i * 4 + 3] = 0;
    else if (o.keepAlpha) d[i * 4 + 3] = d[i * 4 + 3] > 127 ? 255 : 0;
    else d[i * 4 + 3] = 255;
  }
  const small = newLayer(sw, sh);
  small.ctx.putImageData(img, 0, 0);
  const L = newLayer(w, h);
  L.ctx.imageSmoothingEnabled = false;
  L.ctx.drawImage(small, 0, 0, sw * scale, sh * scale);
  return L;
}
function ascii(src, o = {}) {
  const [w, h] = sizeOf(src);
  const ch = Math.max(4, o.cell ?? 14);
  const cw = ch * 0.6;
  const cols = Math.ceil(w / cw), rows = Math.ceil(h / ch);
  const chars = o.chars ?? " .:-=+*#%@";
  const img = sample(src, cols, rows, o.paper ?? void 0);
  const d = img.data;
  const L = newLayer(w, h);
  const c = L.ctx;
  if (o.paper !== null) {
    c.fillStyle = o.paper ?? "#0b0b0b";
    c.fillRect(0, 0, w, h);
  }
  c.font = `${o.weight ?? 500} ${ch}px "${o.font ?? "JetBrains Mono"}"`;
  c.textBaseline = "top";
  const ink = o.ink ?? "#e9e6df";
  const darkPaper = o.paper != null && luma(...rgb(o.paper ?? "#0b0b0b")) < 0.5;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const i = (y * cols + x) * 4;
      if (d[i + 3] < 20) continue;
      let t = toneOf(luma(d[i], d[i + 1], d[i + 2]), o);
      const inked = darkPaper ? t : 1 - t;
      const k = Math.round(inked * (chars.length - 1));
      const glyph = chars[k];
      if (!glyph || glyph === " ") continue;
      c.fillStyle = o.color === "source" ? `rgb(${d[i]},${d[i + 1]},${d[i + 2]})` : ink;
      c.fillText(glyph, x * cw, y * ch);
    }
  return L;
}
function halftone(src, o = {}) {
  const [w, h] = sizeOf(src);
  const cell = Math.max(2, o.cell ?? 10);
  const a = (o.angle ?? 45) * Math.PI / 180;
  const img = sample(src, w, h, o.paper ?? "#ffffff");
  const d = img.data;
  const L = newLayer(w, h);
  const c = L.ctx;
  if (o.paper !== null) {
    c.fillStyle = o.paper ?? "#f2f0eb";
    c.fillRect(0, 0, w, h);
  }
  c.fillStyle = o.ink ?? "#0b0b0b";
  const gain = o.gain ?? 1;
  const cos = Math.cos(a), sin = Math.sin(a);
  const R = Math.hypot(w, h) / 2, cx = w / 2, cy = h / 2;
  c.beginPath();
  for (let v = -R; v <= R; v += cell)
    for (let u = -R; u <= R; u += cell) {
      const x = cx + u * cos - v * sin, y = cy + u * sin + v * cos;
      if (x < -cell || y < -cell || x > w + cell || y > h + cell) continue;
      const px = Math.min(w - 1, Math.max(0, Math.round(x))), py = Math.min(h - 1, Math.max(0, Math.round(y)));
      const i = (py * w + px) * 4;
      const dark = 1 - toneOf(luma(d[i], d[i + 1], d[i + 2]), o);
      if (dark <= 0.01) continue;
      if (o.shape === "line") {
        const th = cell * Math.min(1, dark * gain);
        c.moveTo(x - cell / 2 * cos + th / 2 * sin, y - cell / 2 * sin - th / 2 * cos);
        c.lineTo(x + cell / 2 * cos + th / 2 * sin, y + cell / 2 * sin - th / 2 * cos);
        c.lineTo(x + cell / 2 * cos - th / 2 * sin, y + cell / 2 * sin + th / 2 * cos);
        c.lineTo(x - cell / 2 * cos - th / 2 * sin, y - cell / 2 * sin + th / 2 * cos);
        c.closePath();
      } else if (o.shape === "square") {
        const s = cell * Math.min(1, Math.sqrt(dark) * gain);
        c.rect(x - s / 2, y - s / 2, s, s);
      } else if (o.shape === "cross") {
        const s = cell * Math.min(1, Math.sqrt(dark) * gain), t = s * 0.34;
        c.rect(x - s / 2, y - t / 2, s, t);
        c.rect(x - t / 2, y - s / 2, t, s);
      } else {
        const r = cell * 0.71 * Math.sqrt(dark) * gain;
        c.moveTo(x + r, y);
        c.arc(x, y, r, 0, Math.PI * 2);
      }
    }
  c.fill();
  return L;
}
function lineScreen(src, o = {}) {
  const [w, h] = sizeOf(src);
  const sp = Math.max(2, o.spacing ?? 6);
  const a = (o.angle ?? 0) * Math.PI / 180;
  const img = sample(src, w, h, "#ffffff");
  const d = img.data;
  const L = newLayer(w, h);
  const c = L.ctx;
  if (o.paper !== null) {
    c.fillStyle = o.paper ?? "#f2f0eb";
    c.fillRect(0, 0, w, h);
  }
  c.fillStyle = o.ink ?? "#0b0b0b";
  const cos = Math.cos(a), sin = Math.sin(a);
  const R = Math.hypot(w, h) / 2, cx = w / 2, cy = h / 2;
  const step = 2;
  const wave = o.wave ?? 0;
  const tone = (x, y) => {
    const px = Math.min(w - 1, Math.max(0, Math.round(x))), py = Math.min(h - 1, Math.max(0, Math.round(y)));
    const i = (py * w + px) * 4;
    return 1 - toneOf(luma(d[i], d[i + 1], d[i + 2]), o);
  };
  for (let v = -R; v <= R; v += sp) {
    const top = [], bot = [];
    for (let u = -R; u <= R; u += step) {
      const off = wave ? Math.sin(u * 0.012 + v * 15e-4) * wave : 0;
      const x = cx + u * cos - (v + off) * sin, y = cy + u * sin + (v + off) * cos;
      const th = sp * 0.95 * tone(x, y);
      top.push(x + th / 2 * sin, y - th / 2 * cos);
      bot.push(x - th / 2 * sin, y + th / 2 * cos);
    }
    c.beginPath();
    c.moveTo(top[0], top[1]);
    for (let i = 2; i < top.length; i += 2) c.lineTo(top[i], top[i + 1]);
    for (let i = bot.length - 2; i >= 0; i -= 2) c.lineTo(bot[i], bot[i + 1]);
    c.closePath();
    c.fill();
  }
  return L;
}
function gradientMap(src, stops, o = {}) {
  const L = copy(src);
  const [w, h] = [L.width, L.height];
  const st = stops.map((s, i) => Array.isArray(s) ? s : [i / Math.max(1, stops.length - 1), s]);
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 0;
    while (k < st.length - 2 && t > st[k + 1][0]) k++;
    const [p0, c0] = st[k], [p1, c1] = st[Math.min(k + 1, st.length - 1)];
    const f = p1 > p0 ? Math.min(1, Math.max(0, (t - p0) / (p1 - p0))) : 0;
    const A = rgb(c0), B = rgb(c1);
    lut[i * 3] = A[0] + (B[0] - A[0]) * f;
    lut[i * 3 + 1] = A[1] + (B[1] - A[1]) * f;
    lut[i * 3 + 2] = A[2] + (B[2] - A[2]) * f;
  }
  const img = L.ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = Math.round(toneOf(luma(d[i], d[i + 1], d[i + 2]), o) * 255) * 3;
    d[i] = lut[k];
    d[i + 1] = lut[k + 1];
    d[i + 2] = lut[k + 2];
  }
  L.ctx.putImageData(img, 0, 0);
  return L;
}
function duotone(src, dark, light, o = {}) {
  if (typeof dark === "object") return gradientMap(src, [dark.dark, dark.light], dark);
  return gradientMap(src, [dark, light ?? "#ffffff"], o);
}
function posterize(src, levels = 4) {
  const L = copy(src);
  const img = L.ctx.getImageData(0, 0, L.width, L.height);
  const d = img.data, q = 255 / Math.max(1, levels - 1);
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.round(d[i] / q) * q;
    d[i + 1] = Math.round(d[i + 1] / q) * q;
    d[i + 2] = Math.round(d[i + 2] / q) * q;
  }
  L.ctx.putImageData(img, 0, 0);
  return L;
}
function threshold(src, o = {}) {
  const L = copy(src);
  const img = L.ctx.getImageData(0, 0, L.width, L.height);
  const d = img.data, ink = rgb(o.ink ?? "#0b0b0b"), paper = rgb(o.paper ?? "#f2f0eb"), at = o.at ?? 0.5;
  for (let i = 0; i < d.length; i += 4) {
    const c = toneOf(luma(d[i], d[i + 1], d[i + 2]), o) < at ? ink : paper;
    d[i] = c[0];
    d[i + 1] = c[1];
    d[i + 2] = c[2];
  }
  L.ctx.putImageData(img, 0, 0);
  return L;
}
function pixelate(src, size = 8) {
  const [w, h] = sizeOf(src);
  const sw = Math.ceil(w / size), sh = Math.ceil(h / size);
  const small = newLayer(sw, sh);
  small.ctx.drawImage(src, 0, 0, sw, sh);
  const L = newLayer(w, h);
  L.ctx.imageSmoothingEnabled = false;
  L.ctx.drawImage(small, 0, 0, sw * size, sh * size);
  return L;
}
function grain(src, o = {}) {
  const L = copy(src);
  const [w, h] = [L.width, L.height];
  const size = Math.max(1, o.size ?? 1);
  const gw = Math.ceil(w / size), gh = Math.ceil(h / size);
  const rng = makeRng(o.seed ?? 7);
  const amp = (o.amount ?? 0.07) * 255;
  const n = new Float32Array(gw * gh * 3);
  for (let i = 0; i < n.length; i += 3) {
    const a = rng.gauss() * amp;
    n[i] = a;
    n[i + 1] = o.mono === false ? rng.gauss() * amp : a;
    n[i + 2] = o.mono === false ? rng.gauss() * amp : a;
  }
  const img = L.ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = (Math.floor(y / size) * gw + Math.floor(x / size)) * 3;
      const i = (y * w + x) * 4;
      d[i] += n[k];
      d[i + 1] += n[k + 1];
      d[i + 2] += n[k + 2];
    }
  L.ctx.putImageData(img, 0, 0);
  return L;
}
function blur(src, radius = 8) {
  const [w, h] = sizeOf(src);
  const L = newLayer(w, h);
  L.ctx.filter = `blur(${radius}px)`;
  L.ctx.drawImage(src, 0, 0);
  L.ctx.filter = "none";
  return L;
}
function adjust(src, o = {}) {
  const [w, h] = sizeOf(src);
  const L = newLayer(w, h);
  L.ctx.filter = `brightness(${o.brightness ?? 1}) contrast(${o.contrast ?? 1}) saturate(${o.saturation ?? 1}) hue-rotate(${o.hue ?? 0}deg)`;
  L.ctx.drawImage(src, 0, 0, w, h);
  L.ctx.filter = "none";
  if (o.gamma && o.gamma !== 1) {
    const img = L.ctx.getImageData(0, 0, w, h), d = img.data;
    const lut = new Uint8ClampedArray(256).map((_, i) => 255 * Math.pow(i / 255, o.gamma));
    for (let i = 0; i < d.length; i += 4) {
      d[i] = lut[d[i]];
      d[i + 1] = lut[d[i + 1]];
      d[i + 2] = lut[d[i + 2]];
    }
    L.ctx.putImageData(img, 0, 0);
  }
  return L;
}
function chromatic(src, offset = 2) {
  const L = copy(src);
  const [w, h] = [L.width, L.height];
  const img = L.ctx.getImageData(0, 0, w, h), s = new Uint8ClampedArray(img.data), d = img.data;
  const o = Math.round(offset);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const xr = Math.min(w - 1, Math.max(0, x - o)), xb = Math.min(w - 1, Math.max(0, x + o));
      d[i] = s[(y * w + xr) * 4];
      d[i + 2] = s[(y * w + xb) * 4 + 2];
    }
  L.ctx.putImageData(img, 0, 0);
  return L;
}
function crt(src, o = {}) {
  const L = (o.aberration ?? 1.5) > 0 ? chromatic(src, o.aberration ?? 1.5) : copy(src);
  const [w, h] = [L.width, L.height];
  const scan = Math.max(2, o.scan ?? 3), k = o.strength ?? 0.28;
  const c = L.ctx;
  c.fillStyle = `rgba(0,0,0,${k})`;
  for (let y = 0; y < h; y += scan) c.fillRect(0, y, w, Math.max(1, scan / 3));
  const vg = o.vignette ?? 0.35;
  if (vg > 0) {
    const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.6);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, `rgba(0,0,0,${vg})`);
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
  return L;
}
function glow(src, o = {}) {
  const base = copy(src);
  const [w, h] = [base.width, base.height];
  const bright = copy(src);
  const img = bright.ctx.getImageData(0, 0, w, h), d = img.data, th = (o.threshold ?? 0.6) * 255;
  for (let i = 0; i < d.length; i += 4) {
    const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (v < th) {
      d[i] = d[i + 1] = d[i + 2] = 0;
    }
  }
  bright.ctx.putImageData(img, 0, 0);
  const b = blur(bright, o.radius ?? 24);
  base.ctx.globalCompositeOperation = "screen";
  base.ctx.globalAlpha = Math.min(1, o.strength ?? 0.8);
  base.ctx.drawImage(b, 0, 0);
  base.ctx.globalAlpha = 1;
  base.ctx.globalCompositeOperation = "source-over";
  return base;
}
function invert(src) {
  const L = copy(src);
  const img = L.ctx.getImageData(0, 0, L.width, L.height), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = 255 - d[i];
    d[i + 1] = 255 - d[i + 1];
    d[i + 2] = 255 - d[i + 2];
  }
  L.ctx.putImageData(img, 0, 0);
  return L;
}
function fill(src, color) {
  const L = copy(src);
  L.ctx.globalCompositeOperation = "source-in";
  L.ctx.fillStyle = color;
  L.ctx.fillRect(0, 0, L.width, L.height);
  L.ctx.globalCompositeOperation = "source-over";
  return L;
}
function mask(src, m, o = {}) {
  const L = copy(src);
  let M = m;
  if (o.luminance) {
    const ml = copy(m);
    const img = ml.ctx.getImageData(0, 0, ml.width, ml.height), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      d[i + 3] = luma(d[i], d[i + 1], d[i + 2]) * 255;
    }
    ml.ctx.putImageData(img, 0, 0);
    M = ml;
  }
  L.ctx.globalCompositeOperation = "destination-in";
  L.ctx.drawImage(M, 0, 0, L.width, L.height);
  L.ctx.globalCompositeOperation = "source-over";
  return L;
}
function key(src, o = {}) {
  const L = copy(src);
  const [w, h] = [L.width, L.height];
  const img = L.ctx.getImageData(0, 0, w, h), d = img.data;
  let bg;
  if (o.color) bg = rgb(o.color);
  else {
    let r = 0, g = 0, b = 0, n = 0;
    for (const [cx, cy] of [[0, 0], [w - 4, 0], [0, h - 4], [w - 4, h - 4]])
      for (let y = cy; y < cy + 4; y++) for (let x = cx; x < cx + 4; x++) {
        const i = (y * w + x) * 4;
        r += d[i];
        g += d[i + 1];
        b += d[i + 2];
        n++;
      }
    bg = [r / n, g / n, b / n];
  }
  const tol = (o.tolerance ?? 0.12) * 441.7, soft = Math.max(1, (o.soften ?? 0.05) * 441.7);
  for (let i = 0; i < d.length; i += 4) {
    const dist = Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2]);
    d[i + 3] = Math.round(d[i + 3] * Math.min(1, Math.max(0, (dist - tol) / soft)));
  }
  L.ctx.putImageData(img, 0, 0);
  return L;
}
function cutout(src, o = {}) {
  const L = copy(src);
  const [w, h] = [L.width, L.height];
  const img = L.ctx.getImageData(0, 0, w, h), d = img.data;
  let bg;
  if (o.color) bg = rgb(o.color);
  else {
    let r = 0, g = 0, b = 0, n = 0;
    const add = (x, y) => {
      const i = (y * w + x) * 4;
      r += d[i];
      g += d[i + 1];
      b += d[i + 2];
      n++;
    };
    for (let x = 0; x < w; x += 4) {
      add(x, 0);
      add(x, h - 1);
    }
    for (let y = 0; y < h; y += 4) {
      add(0, y);
      add(w - 1, y);
    }
    bg = [r / n, g / n, b / n];
  }
  const tol = (o.tolerance ?? 0.14) * 441.7;
  const edges = o.edges ?? 0.5;
  let wall = null;
  if (edges > 0) {
    const lum2 = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) lum2[i] = (0.2126 * d[i * 4] + 0.7152 * d[i * 4 + 1] + 0.0722 * d[i * 4 + 2]) / 255;
    const bl = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sum = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && xx < w && yy >= 0 && yy < h) {
          sum += lum2[yy * w + xx];
          n++;
        }
      }
      bl[y * w + x] = sum / n;
    }
    const thr = 0.02 + (1 - edges) * 0.16;
    wall = new Uint8Array(w * h);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = bl[i - w + 1] + 2 * bl[i + 1] + bl[i + w + 1] - bl[i - w - 1] - 2 * bl[i - 1] - bl[i + w - 1];
      const gy = bl[i + w - 1] + 2 * bl[i + w] + bl[i + w + 1] - bl[i - w - 1] - 2 * bl[i - w] - bl[i - w + 1];
      if (Math.hypot(gx, gy) / 4 > thr) wall[i] = 1;
    }
  }
  const distBg = (i) => Math.hypot(d[i * 4] - bg[0], d[i * 4 + 1] - bg[1], d[i * 4 + 2] - bg[2]);
  const guard = wall ? tol * 1.2 : tol;
  const isBg = (i) => (!wall || !wall[i]) && distBg(i) <= guard;
  const step = 0.015 * 441.7;
  const near = (i, j) => !wall || Math.hypot(d[i * 4] - d[j * 4], d[i * 4 + 1] - d[j * 4 + 1], d[i * 4 + 2] - d[j * 4 + 2]) <= step;
  const out = new Uint8Array(w * h);
  const stack = [];
  const seed = (i) => {
    if (!out[i] && isBg(i) && distBg(i) <= tol) {
      out[i] = 1;
      stack.push(i);
    }
  };
  const grow = (from, i) => {
    if (!out[i] && isBg(i) && near(from, i)) {
      out[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (stack.length) {
    const i = stack.pop(), x = i % w, y = i / w | 0;
    if (x > 0) grow(i, i - 1);
    if (x < w - 1) grow(i, i + 1);
    if (y > 0) grow(i, i - w);
    if (y < h - 1) grow(i, i + w);
  }
  if (wall) for (let pass = 0; pass < 2; pass++) {
    const add = [];
    for (let i = 0; i < w * h; i++) {
      if (out[i] || !wall[i] || distBg(i) > tol) continue;
      const x = i % w;
      if (x > 0 && out[i - 1] || x < w - 1 && out[i + 1] || i >= w && out[i - w] || i < w * h - w && out[i + w]) add.push(i);
    }
    for (const i of add) out[i] = 1;
  }
  if (o.holes) {
    const minArea = (o.minHole ?? 4e-4) * w * h;
    const seen = new Uint8Array(w * h);
    for (let s0 = 0; s0 < w * h; s0++) {
      if (out[s0] || seen[s0] || !isBg(s0) || distBg(s0) > tol) continue;
      const region = [s0];
      seen[s0] = 1;
      for (let k = 0; k < region.length; k++) {
        const i = region[k], x = i % w, y = i / w | 0;
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
          if (j >= 0 && !seen[j] && !out[j] && isBg(j) && near(i, j)) {
            seen[j] = 1;
            region.push(j);
          }
        }
      }
      if (region.length >= minArea) for (const i of region) out[i] = 1;
    }
  }
  const m = newLayer(w, h);
  const mi = m.ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = out[i] ? 0 : 255;
    mi.data[i * 4] = mi.data[i * 4 + 1] = mi.data[i * 4 + 2] = 255;
    mi.data[i * 4 + 3] = v;
  }
  m.ctx.putImageData(mi, 0, 0);
  let matte = m;
  const choke = o.choke ?? 1, feather = o.feather ?? 1;
  if (choke > 0 || feather > 0) {
    const b = newLayer(w, h);
    b.ctx.filter = `blur(${Math.max(0.5, feather + choke)}px)`;
    b.ctx.drawImage(m, 0, 0);
    b.ctx.filter = "none";
    const bi = b.ctx.getImageData(0, 0, w, h), bd = bi.data;
    const cut = 128 + Math.min(100, choke * 40), ramp = Math.max(1, feather * 40);
    for (let i = 3; i < bd.length; i += 4) bd[i] = Math.max(0, Math.min(255, (bd[i] - cut) / ramp * 255 + 128));
    b.ctx.putImageData(bi, 0, 0);
    matte = b;
  }
  L.ctx.globalCompositeOperation = "destination-in";
  L.ctx.drawImage(matte, 0, 0);
  L.ctx.globalCompositeOperation = "source-over";
  return L;
}
var fx = {
  dither,
  ascii,
  halftone,
  lineScreen,
  gradientMap,
  duotone,
  posterize,
  threshold,
  pixelate,
  grain,
  blur,
  adjust,
  chromatic,
  crt,
  glow,
  invert,
  fill,
  mask,
  key,
  cutout
};

// src/engine/gen.ts
var stopsOf = (stops) => stops.map((s, i) => Array.isArray(s) ? s : [i / Math.max(1, stops.length - 1), s]);
function makeGen(main, W, H, seed) {
  const full = { x: 0, y: 0, w: W, h: H };
  const noiseFor = (s) => makeNoise(seed * 7919 + (s ?? 0));
  function sky(stops, o = {}) {
    const c = o.ctx ?? main, b = o.box ?? full;
    const a = (o.angle ?? 90) * Math.PI / 180;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const r = (Math.abs(b.w * Math.cos(a)) + Math.abs(b.h * Math.sin(a))) / 2;
    const g = c.createLinearGradient(cx - Math.cos(a) * r, cy - Math.sin(a) * r, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    for (const [p, col] of stopsOf(stops)) g.addColorStop(Math.min(1, Math.max(0, p)), col);
    c.fillStyle = g;
    c.fillRect(b.x, b.y, b.w, b.h);
  }
  function ridge(o = {}) {
    const c = o.ctx ?? main, n = noiseFor(o.seed ?? 1);
    const base = (o.base ?? 0.62) * H, amp = (o.amp ?? 0.22) * H, freq = o.freq ?? 2.2;
    const pts = [];
    const step = Math.max(1, W / 600);
    for (let x = 0; x <= W + step; x += step) {
      const u = x / W * freq + (o.shift ?? 0);
      let v = n.fbm(u, 0.37, { octaves: o.octaves ?? 6, gain: o.rough ?? 0.5 });
      if (o.sharp) v = 1 - Math.abs(v) * 2;
      pts.push([x, base - v * amp]);
    }
    c.beginPath();
    c.moveTo(0, H + 2);
    for (const [x, y] of pts) c.lineTo(x, y);
    c.lineTo(W + 2, H + 2);
    c.closePath();
    c.fillStyle = o.color ?? "#1a1a1a";
    c.fill();
    return pts;
  }
  function hills(o = {}) {
    return ridge({ octaves: 2, rough: 0.35, freq: 1.2, amp: 0.12, ...o });
  }
  function glow2(o = {}) {
    const c = o.ctx ?? main;
    const x = o.x ?? W / 2, y = o.y ?? H / 2, r = o.r ?? Math.min(W, H) * 0.4;
    const col = o.color ?? "#fff3d6", s = o.strength ?? 0.9;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, alpha(col, s));
    g.addColorStop(0.35, alpha(col, s * 0.45));
    g.addColorStop(1, alpha(col, 0));
    c.save();
    c.globalCompositeOperation = "screen";
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
    c.restore();
  }
  function stars(o = {}) {
    const c = o.ctx ?? main, b = o.box ?? full, rng = makeRng(seed * 31 + (o.seed ?? 3));
    const [s0, s1] = o.size ?? [0.6, 2.2];
    c.fillStyle = o.color ?? "#ffffff";
    for (let i = 0; i < (o.count ?? 300); i++) {
      const x = b.x + rng() * b.w, y = b.y + rng() * b.h;
      const r = s0 + Math.pow(rng(), 6) * (s1 - s0);
      c.globalAlpha = 0.35 + rng() * 0.65;
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 1;
  }
  function flow(o = {}) {
    const c = o.ctx ?? main, b = o.box ?? full, n = noiseFor(o.seed ?? 5), rng = makeRng(seed * 13 + (o.seed ?? 5));
    const cols = Array.isArray(o.color) ? o.color : [o.color ?? "#ffffff"];
    const scale = o.scale ?? 25e-4, step = o.step ?? 2, steps = o.steps ?? 120, turn = o.turn ?? 2.5;
    c.lineWidth = o.width ?? 1;
    c.lineCap = "round";
    c.globalAlpha = o.alpha ?? 0.5;
    for (let i = 0; i < (o.count ?? 800); i++) {
      let x = b.x + rng() * b.w, y = b.y + rng() * b.h;
      c.strokeStyle = cols[i % cols.length];
      c.beginPath();
      c.moveTo(x, y);
      for (let s = 0; s < steps; s++) {
        const a = n(x * scale, y * scale) * Math.PI * turn;
        x += Math.cos(a) * step;
        y += Math.sin(a) * step;
        if (x < b.x || y < b.y || x > b.x + b.w || y > b.y + b.h) break;
        c.lineTo(x, y);
      }
      c.stroke();
    }
    c.globalAlpha = 1;
  }
  function noiseField(o = {}) {
    const c = o.ctx ?? main, b = o.box ?? full, n = noiseFor(o.seed ?? 9);
    const cols = (o.colors ?? ["#111111", "#eeeeee"]).map(rgb);
    const sw = Math.ceil(b.w / 2), sh = Math.ceil(b.h / 2);
    const img = new ImageData(sw, sh), d = img.data;
    const scale = (o.scale ?? 4e-3) * 2, k = o.contrast ?? 1;
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        let v = n.fbm(x * scale, y * scale, { octaves: o.octaves ?? 4, z: o.z ?? 0 }) * k * 0.5 + 0.5;
        v = Math.min(0.9999, Math.max(0, v)) * (cols.length - 1);
        const i0 = Math.floor(v), f = v - i0, A = cols[i0], B = cols[Math.min(cols.length - 1, i0 + 1)];
        const i = (y * sw + x) * 4;
        d[i] = A[0] + (B[0] - A[0]) * f;
        d[i + 1] = A[1] + (B[1] - A[1]) * f;
        d[i + 2] = A[2] + (B[2] - A[2]) * f;
        d[i + 3] = 255;
      }
    const t = document.createElement("canvas");
    t.width = sw;
    t.height = sh;
    t.getContext("2d").putImageData(img, 0, 0);
    c.drawImage(t, b.x, b.y, b.w, b.h);
  }
  function clouds(o = {}) {
    const c = o.ctx ?? main, b = o.box ?? { x: 0, y: 0, w: W, h: H * 0.5 }, n = noiseFor(o.seed ?? 11);
    const [r, g, bl] = rgb(o.color ?? "#ffffff");
    const sw = Math.ceil(b.w / 3), sh = Math.ceil(b.h / 3);
    const img = new ImageData(sw, sh), d = img.data;
    const scale = (o.scale ?? 35e-4) * 3, cover = o.cover ?? 0.4, soft = o.softness ?? 0.18;
    for (let y = 0; y < sh; y++)
      for (let x = 0; x < sw; x++) {
        const v = n.fbm(x * scale * 0.6 + (o.shift ?? 0), y * scale * 1.6, { octaves: 5 }) * 0.5 + 0.5;
        const a = Math.min(1, Math.max(0, (v - (1 - cover)) / soft));
        const i = (y * sw + x) * 4;
        d[i] = r;
        d[i + 1] = g;
        d[i + 2] = bl;
        d[i + 3] = a * 255;
      }
    const t = document.createElement("canvas");
    t.width = sw;
    t.height = sh;
    t.getContext("2d").putImageData(img, 0, 0);
    c.drawImage(t, b.x, b.y, b.w, b.h);
  }
  function scatter(count, fn, o = {}) {
    const b = o.box ?? full, rng = makeRng(seed * 17 + (o.seed ?? 2));
    for (let i = 0; i < count; i++) fn(b.x + rng() * b.w, b.y + rng() * b.h, i, rng);
  }
  function contours(fn, o = {}) {
    const b = o.box ?? full, st = Math.max(2, o.step ?? 6);
    const nx = Math.ceil(b.w / st) + 1, ny = Math.ceil(b.h / st) + 1;
    const v = new Float32Array(nx * ny);
    let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const z = fn(b.x + i * st, b.y + j * st);
      v[j * nx + i] = z;
      if (z < lo) lo = z;
      if (z > hi) hi = z;
    }
    const count = typeof o.levels === "number" ? o.levels : 10;
    const levels = Array.isArray(o.levels) ? o.levels : Array.from({ length: count }, (_, k) => lo + (k + 1) * (hi - lo) / (count + 1));
    const out = [];
    for (const L of levels) {
      const segs = [];
      const pts = /* @__PURE__ */ new Map();
      const edgePoint = (i0, j0, i1, j1) => {
        const key2 = i0 < i1 || j0 < j1 ? `${i0},${j0},${i1},${j1}` : `${i1},${j1},${i0},${j0}`;
        if (!pts.has(key2)) {
          const a = v[j0 * nx + i0], c = v[j1 * nx + i1], t = a === c ? 0.5 : (L - a) / (c - a);
          pts.set(key2, [b.x + (i0 + (i1 - i0) * t) * st, b.y + (j0 + (j1 - j0) * t) * st]);
        }
        return key2;
      };
      for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const a = v[j * nx + i] > L ? 1 : 0, bb = v[j * nx + i + 1] > L ? 2 : 0;
        const c = v[(j + 1) * nx + i + 1] > L ? 4 : 0, d = v[(j + 1) * nx + i] > L ? 8 : 0;
        const k = a | bb | c | d;
        if (k === 0 || k === 15) continue;
        const T = () => edgePoint(i, j, i + 1, j), R = () => edgePoint(i + 1, j, i + 1, j + 1);
        const B = () => edgePoint(i, j + 1, i + 1, j + 1), Lf = () => edgePoint(i, j, i, j + 1);
        const table = {
          1: [[Lf, T]],
          2: [[T, R]],
          3: [[Lf, R]],
          4: [[R, B]],
          5: [[Lf, T], [R, B]],
          6: [[T, B]],
          7: [[Lf, B]],
          8: [[B, Lf]],
          9: [[B, T]],
          10: [[T, R], [B, Lf]],
          11: [[B, R]],
          12: [[R, Lf]],
          13: [[R, T]],
          14: [[T, Lf]]
        };
        for (const [p, q] of table[k]) segs.push([p(), q()]);
      }
      const ends = /* @__PURE__ */ new Map();
      segs.forEach(([p, q], n) => {
        for (const e of [p, q]) (ends.get(e) ?? ends.set(e, []).get(e)).push(n);
      });
      const used = new Uint8Array(segs.length);
      const lines = [];
      for (let n = 0; n < segs.length; n++) {
        if (used[n]) continue;
        used[n] = 1;
        const chain = [segs[n][0], segs[n][1]];
        for (const dir of [1, -1]) {
          for (; ; ) {
            const tip = dir === 1 ? chain[chain.length - 1] : chain[0];
            const next = (ends.get(tip) ?? []).find((m) => !used[m]);
            if (next === void 0) break;
            used[next] = 1;
            const [p, q] = segs[next], other = p === tip ? q : p;
            if (dir === 1) chain.push(other);
            else chain.unshift(other);
          }
        }
        let line = chain.map((key2) => pts.get(key2));
        const closed = chain[0] === chain[chain.length - 1];
        for (let s2 = 0; s2 < (o.smooth ?? 2) && line.length > 2; s2++) {
          const sm = closed ? [] : [line[0]];
          const last = closed ? line.length - 1 : line.length - 1;
          for (let m = 0; m < last; m++) {
            const [x0, y0] = line[m], [x1, y1] = line[m + 1];
            sm.push([x0 * 0.75 + x1 * 0.25, y0 * 0.75 + y1 * 0.25], [x0 * 0.25 + x1 * 0.75, y0 * 0.25 + y1 * 0.75]);
          }
          if (closed) sm.push(sm[0]);
          else sm.push(line[line.length - 1]);
          line = sm;
        }
        lines.push(line);
      }
      out.push({ level: L, lines });
    }
    return out;
  }
  return { sky, ridge, hills, glow: glow2, stars, flow, noiseField, clouds, scatter, contours };
}

// src/engine/type.ts
var STRETCH_WORDS = ["ultra-condensed", "extra-condensed", "condensed", "semi-condensed", "normal", "semi-expanded", "expanded", "extra-expanded", "ultra-expanded"];
var pendingWidths = /* @__PURE__ */ new Set();
var readyWidths = /* @__PURE__ */ new Set();
function widthFamily(fam, stretch) {
  const key2 = `${fam}@${Math.round(stretch * 2) / 2}`;
  if (!readyWidths.has(key2)) pendingWidths.add(key2);
  return key2;
}
var fontString = (o, size, accent) => {
  const a = accent ? o.accent ?? {} : {};
  const style = (accent ? a.style : void 0) ?? o.style ?? "normal";
  const weight = (accent ? a.weight : void 0) ?? o.weight ?? 500;
  let fam = (accent ? a.font : void 0) ?? o.font ?? "Geist";
  let stretch = "";
  const st = o.stretch;
  const num = typeof st === "number" ? st : typeof st === "string" && /^\d+(\.\d+)?%$/.test(st) ? parseFloat(st) : null;
  if (num !== null) fam = widthFamily(fam, num);
  else if (st && st !== "normal") {
    if (typeof st === "string" && STRETCH_WORDS.includes(st)) stretch = ` ${st}`;
    else console.warn(`stretch "${st}" is not a number or a width keyword (${STRETCH_WORDS.join(", ")}); using normal`);
  }
  return `${style} ${weight}${stretch} ${Math.round(size * 100) / 100}px "${fam}"`;
};
function tokenize(str, o = {}) {
  return str.split("\n").map((para) => {
    const words = [];
    let accent = false, cur = [], buf = "";
    const flush = () => {
      if (buf) {
        cur.push({ text: buf, accent });
        buf = "";
      }
    };
    for (const ch of para) {
      if (ch === "*" && !o.plain) {
        flush();
        accent = !accent;
        continue;
      }
      if (ch === " " && !o.pre) {
        flush();
        if (cur.length) words.push(cur);
        cur = [];
        continue;
      }
      buf += ch;
    }
    flush();
    if (cur.length) words.push(cur);
    return words;
  });
}
function measure(ctx, o, size, runs) {
  let w = 0;
  ctx.letterSpacing = `${(o.tracking ?? 0) * size}px`;
  for (const r of runs) {
    ctx.font = fontString(o, size, r.accent);
    w += ctx.measureText(o.upper ? r.text.toUpperCase() : r.text).width;
  }
  return w;
}
function wrap(ctx, o, size, width, paras) {
  ctx.font = fontString(o, size, false);
  ctx.letterSpacing = `${(o.tracking ?? 0) * size}px`;
  const space = ctx.measureText(" ").width;
  const lines = [];
  for (const para of paras) {
    let line = { words: [], width: 0 };
    for (const runs of para) {
      const word = { runs, width: measure(ctx, o, size, runs) };
      const add = line.words.length ? space + word.width : word.width;
      if (line.words.length && line.width + add > width) {
        lines.push(line);
        line = { words: [word], width: word.width };
      } else {
        line.words.push(word);
        line.width += add;
      }
    }
    lines.push(line);
  }
  return lines;
}
function layoutText(ctx, str, o, W) {
  const paras = tokenize(str, o);
  const width = o.w ?? W;
  const leading = o.leading ?? 1.15;
  const fits = (size2) => {
    const lines2 = wrap(ctx, o, size2, width, paras);
    const tooWide = lines2.some((l) => l.width > width + 0.5);
    const tooMany = o.maxLines ? lines2.length > o.maxLines : false;
    const height = size2 * 0.72 + (lines2.length - 1) * size2 * leading + size2 * 0.22;
    const tooTall = o.h ? height > o.h : false;
    return { ok: !tooWide && !tooMany && !tooTall, lines: lines2 };
  };
  let size = o.size ?? 48;
  if (o.fit) {
    let lo = Math.floor(o.fit.min ?? 12), hi = Math.ceil(o.fit.max ?? 400);
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (fits(mid).ok) lo = mid;
      else hi = mid - 1;
    }
    size = lo;
  }
  let lines = wrap(ctx, o, size, width, paras);
  if ((o.balance ?? true) && lines.length > 1) {
    const n = lines.length;
    let lo = width * 0.4, hi = width;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (wrap(ctx, o, size, mid, paras).length <= n) hi = mid;
      else lo = mid;
    }
    lines = wrap(ctx, o, size, hi, paras);
  }
  ctx.font = fontString(o, size, false);
  ctx.letterSpacing = "0px";
  const cap = ctx.measureText("H").actualBoundingBoxAscent || size * 0.7;
  const lineH = size * leading;
  const inkW = Math.max(...lines.map((l) => l.width));
  const x0 = o.x ?? 0, y0 = o.y ?? 0;
  const bx = o.align === "center" ? x0 + (width - inkW) / 2 : o.align === "right" ? x0 + width - inkW : x0;
  const last = lines[lines.length - 1];
  let descent = 0;
  for (const word of last?.words ?? []) for (const r of word.runs) {
    ctx.font = fontString(o, size, r.accent);
    descent = Math.max(descent, ctx.measureText(o.upper ? r.text.toUpperCase() : r.text).actualBoundingBoxDescent || 0);
  }
  const box = { x: bx, y: y0, w: inkW, h: cap + (lines.length - 1) * lineH + Math.max(0, descent) };
  return { size, lines, lineH, cap, box, inkW };
}
function drawText(ctx, L, o, W, dx = 0, dy = 0) {
  const width = o.w ?? W;
  const x0 = (o.x ?? 0) + dx, y0 = (o.y ?? 0) + dy;
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.letterSpacing = `${(o.tracking ?? 0) * L.size}px`;
  ctx.font = fontString(o, L.size, false);
  const space = ctx.measureText(" ").width;
  L.lines.forEach((line, i) => {
    const base = y0 + L.cap + i * L.lineH;
    let x = o.align === "center" ? x0 + (width - line.width) / 2 : o.align === "right" ? x0 + width - line.width : x0;
    line.words.forEach((word, wi) => {
      if (wi) x += space;
      for (const r of word.runs) {
        ctx.font = fontString(o, L.size, r.accent);
        ctx.fillStyle = r.accent ? o.accent?.color ?? o.color ?? "#000" : o.color ?? "#000";
        const t = o.upper ? r.text.toUpperCase() : r.text;
        ctx.fillText(t, x, base);
        x += ctx.measureText(t).width;
      }
    });
  });
  ctx.restore();
}

// src/engine/checks.ts
var RULES = {
  contrast: "Text that does not stand off its background is skipped or misread, most of all on a phone in daylight.",
  minSize: "Type below this size turns to texture when the image is shown at its usual viewing size.",
  thumbSize: "A YouTube thumbnail is seen about 160 px wide; words with capitals under 9% of the height cannot be read there.",
  thumbWords: "At 160 px wide a viewer reads about four words; more turns the thumbnail into a paragraph.",
  thumbCorner: "YouTube covers the bottom-right corner with the video length; anything there is hidden.",
  safe: "Platforms crop edges and overlay buttons; keeping text inside the margin keeps it whole and calm.",
  collision: "Overlapping words read as a mistake and slow the eye down.",
  sizes: "Each extra type size weakens the hierarchy; three sizes are enough for almost any piece.",
  families: "Two type families plus one mono give contrast; a third family usually adds noise.",
  bounds: "Anything outside the canvas is lost in export."
};
var inter = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};
function safeBox(meta) {
  const [w, h] = meta.size;
  const m = Math.round(Math.min(w, h) * (meta.margin ?? 0.05));
  return { x: m, y: m, w: w - 2 * m, h: h - 2 * m };
}
var SCREEN_SIZES = ["1280x720", "1600x900", "1200x675", "1200x630", "1080x1080", "1080x1350", "1080x1920", "1456x816", "1200x600", "1200x400", "2560x1600"];
function isPrint(meta) {
  const [w, h] = meta.size, tags = meta.tags ?? [];
  if (tags.includes("print") || tags.includes("poster")) return true;
  return !SCREEN_SIZES.includes(`${w}x${h}`) && Math.max(w, h) >= 1800;
}
function isThumbnail(meta) {
  const [w, h] = meta.size;
  return (meta.tags ?? []).includes("thumbnail") || w === 1280 && h === 720;
}
function runChecks(meta, elements) {
  const out = [];
  const [W, H] = meta.size;
  const short = Math.min(W, H);
  const safe = safeBox(meta);
  const texts = elements.filter((e) => e.kind === "text" && !e.ornament);
  const ornaments = elements.filter((e) => e.kind === "text" && e.ornament);
  for (const e of ornaments) {
    if (e.contrast != null && e.contrast < 3) {
      out.push({ rule: "contrast", element: e.id, status: e.contrast >= 2.4 ? "warn" : "fail", message: `${e.id}: contrast ${e.contrast.toFixed(1)}:1 (needs 3:1)`, why: RULES.contrast });
    }
  }
  for (const e of texts) {
    const size = e.size ?? 0;
    const display = e.role === "display" || size >= short * 0.045;
    if (e.contrast != null) {
      const need = display && !isThumbnail(meta) ? 3 : 4.5;
      const ok = e.contrast >= need;
      out.push({
        rule: "contrast",
        element: e.id,
        status: ok ? "pass" : e.contrast >= need * 0.8 ? "warn" : "fail",
        message: `${e.id}: contrast ${e.contrast.toFixed(1)}:1 (needs ${need}:1)`,
        why: RULES.contrast
      });
    }
    const floor = isThumbnail(meta) ? H * 0.09 / 0.7 : isPrint(meta) ? H * 0.01 : short * 0.014;
    if (size < floor - 0.05) {
      const fmt = (v) => (Math.round(v * 10) / 10).toString();
      out.push({
        rule: isThumbnail(meta) ? "thumb-size" : "min-size",
        element: e.id,
        status: isThumbnail(meta) ? "warn" : "fail",
        message: `${e.id}: ${fmt(size)} px is below ${fmt(floor)} px (${isThumbnail(meta) ? "thumbnail: 12.8% of h" : isPrint(meta) ? "print: 1% of h" : "1.4% of the short side"})`,
        why: isThumbnail(meta) ? RULES.thumbSize : RULES.minSize
      });
    }
  }
  for (const e of elements) {
    const b = e.box;
    if (b.x + b.w < 0 || b.y + b.h < 0 || b.x > W || b.y > H) {
      out.push({ rule: "bounds", element: e.id, status: "fail", message: `${e.id} is outside the canvas`, why: RULES.bounds });
      continue;
    }
    if (e.kind === "text" && !e.bleed) {
      const tol = 1;
      const inside = b.x >= safe.x - tol && b.y >= safe.y - tol && b.x + b.w <= safe.x + safe.w + tol && b.y + b.h <= safe.y + safe.h + tol;
      if (!inside) out.push({ rule: "safe-area", element: e.id, status: "warn", message: `${e.id} crosses the safe margin`, why: RULES.safe });
    }
  }
  for (let i = 0; i < texts.length; i++)
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], b = texts[j];
      const pa = a.parts ?? [a.box], pb = b.parts ?? [b.box];
      let ov = 0;
      for (const x of pa) for (const y of pb) ov += inter(x, y);
      if (ov > 0.02 * Math.min(a.box.w * a.box.h, b.box.w * b.box.h)) {
        out.push({ rule: "collision", element: a.id, status: "fail", message: `${a.id} overlaps ${b.id}`, why: RULES.collision });
      }
    }
  if (isThumbnail(meta)) {
    const words = texts.map((e) => (e.text ?? "").split(/\s+/).filter(Boolean).length).reduce((a, b) => a + b, 0);
    if (words > 4) out.push({ rule: "thumb-words", status: "warn", message: `${words} words on a thumbnail`, why: RULES.thumbWords });
    const badge = { x: W * 0.82, y: H * 0.86, w: W * 0.18, h: H * 0.14 };
    for (const e of [...texts, ...elements.filter((x) => x.kind !== "text" && !x.bleed)]) {
      if (inter(e.box, badge) > 0) out.push({ rule: "thumb-corner", element: e.id, status: "warn", message: `${e.id} reaches the video-length corner`, why: RULES.thumbCorner });
    }
  }
  const sizes = new Set(texts.map((e) => Math.round((e.size ?? 0) / 2) * 2));
  const maxSizes = elements.length >= 8 ? 4 : 3;
  if (sizes.size > maxSizes) out.push({ rule: "type-sizes", status: "warn", message: `${sizes.size} type sizes (${maxSizes} allowed)`, why: RULES.sizes });
  const fams = new Set(texts.map((e) => e.font).filter(Boolean));
  const others = [...fams].filter((f) => !/mono/i.test(f));
  if (others.length > 2 || fams.size > 3) out.push({ rule: "families", status: "warn", message: `${fams.size} type families: ${[...fams].join(", ")} (2 plus a mono allowed)`, why: RULES.families });
  if (!out.some((c) => c.status !== "pass")) out.push({ rule: "all", status: "pass", message: "All rules pass", why: "" });
  return out;
}

// src/engine/runtime.ts
var fontsReady = null;
var loadedFamilies = [];
var library = [];
var libraryBase = "";
async function loadWidths() {
  const keys = [...pendingWidths];
  pendingWidths.clear();
  await Promise.all(keys.map(async (key2) => {
    const at = key2.lastIndexOf("@"), fam = key2.slice(0, at), n = key2.slice(at + 1);
    const files = library.filter((f) => f.family === fam);
    if (!files.length) console.warn(`stretch: ${fam} is not a library font, so a numeric width cannot be set; use a keyword`);
    for (const f of files) {
      try {
        const face = new FontFace(key2, `url("${libraryBase}${encodeURIComponent(f.file)}")`, { weight: f.weight, style: f.style, stretch: `${n}%` });
        await face.load();
        document.fonts.add(face);
      } catch (e) {
        console.warn("width face failed", key2, e);
      }
    }
    readyWidths.add(key2);
  }));
}
function initEngine(fontBase) {
  if (fontsReady) return fontsReady;
  fontsReady = (async () => {
    const list = await (await fetch(fontBase + "fonts.json")).json();
    library = list;
    libraryBase = fontBase;
    await Promise.all(
      list.map(async (f) => {
        try {
          const face = new FontFace(f.family, `url("${fontBase}${encodeURIComponent(f.file)}")`, { weight: f.weight, style: f.style });
          await face.load();
          document.fonts.add(face);
          if (!loadedFamilies.includes(f.family)) loadedFamilies.push(f.family);
        } catch (e) {
          console.warn("font failed", f.file, e);
        }
      })
    );
  })();
  return fontsReady;
}
var imageCache = /* @__PURE__ */ new Map();
function drawFlipped(c, img, x, y, w, h, flip) {
  if (!flip) {
    c.drawImage(img, x, y, w, h);
    return;
  }
  const fx2 = flip.includes("x"), fy = flip.includes("y");
  c.save();
  c.translate(fx2 ? x + w : x, fy ? y + h : y);
  c.scale(fx2 ? -1 : 1, fy ? -1 : 1);
  c.drawImage(img, 0, 0, w, h);
  c.restore();
}
var memoCache = /* @__PURE__ */ new Map();
function clearImageCache() {
  imageCache.clear();
  memoCache.clear();
}
function loadImage(url) {
  let p = imageCache.get(url);
  if (!p) {
    p = new Promise((res, rej) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => res(img);
      img.onerror = () => rej(new Error("Could not load image " + url));
      img.src = url;
    });
    imageCache.set(url, p);
  }
  return p;
}
function paramValues(meta, values) {
  const p = {};
  for (const prm of meta.params ?? []) p[prm.id] = prm.value;
  return { ...p, ...values ?? {} };
}
async function renderPiece(job) {
  const held = [];
  const orig = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  for (const k of Object.keys(orig)) console[k] = (...a) => held.push([k, a]);
  let r;
  try {
    r = await renderOnce(job);
  } finally {
    Object.assign(console, orig);
  }
  if (!pendingWidths.size) {
    for (const [k, a] of held) orig[k](...a);
    return r;
  }
  await loadWidths();
  return renderOnce(job);
}
async function renderOnce(job) {
  const t0 = performance.now();
  const { meta, canvas } = job;
  const [W, H] = meta.size;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "none";
  ctx.clearRect(0, 0, W, H);
  const seed = meta.seed ?? 1;
  setRngVersion(meta.rng ?? 1);
  const frames = meta.format === "gif" ? meta.frames ?? 48 : 1;
  const frame = job.frame ?? 0;
  const moves = meta.moves ?? {};
  const elements = [];
  const grids = { x: [], y: [] };
  const short = Math.min(W, H);
  const safe = safeBox(meta);
  const resolve = (path) => {
    if (/^(https?|data|blob|gmfile):/.test(path)) return path;
    if (path.startsWith("/")) return (job.fileBase ?? "file://") + path.split("/").map(encodeURIComponent).join("/");
    return new URL(path, job.base).toString();
  };
  const turnedBounds = (b, deg) => {
    if (!deg) return b;
    const t = deg * Math.PI / 180, cs = Math.abs(Math.cos(t)), sn = Math.abs(Math.sin(t));
    const w = b.w * cs + b.h * sn, h = b.w * sn + b.h * cs;
    return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h };
  };
  const turned = (c, b, deg, draw) => {
    if (!deg) return draw();
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    c.save();
    c.translate(cx, cy);
    c.rotate(deg * Math.PI / 180);
    c.translate(-cx, -cy);
    draw();
    c.restore();
  };
  const contrastUnder = (c, b, colors, id = "") => {
    if (![b.x, b.y, b.w, b.h].every(Number.isFinite)) {
      throw new Error(`text ${JSON.stringify(id)} has a box that is not a number (x ${b.x}, y ${b.y}, w ${b.w}, h ${b.h}); check the x, y, w, size and font you passed`);
    }
    const x = Math.max(0, Math.floor(b.x)), y = Math.max(0, Math.floor(b.y));
    const w = Math.min(W - x, Math.ceil(b.w)), h = Math.min(H - y, Math.ceil(b.h));
    if (w <= 0 || h <= 0) return void 0;
    const d = c.getImageData(x, y, w, h).data;
    const stride = Math.max(1, Math.floor(Math.sqrt(w * h / 4e3)));
    const lums = [];
    for (let yy = 0; yy < h; yy += stride)
      for (let xx = 0; xx < w; xx += stride) {
        const i = (yy * w + xx) * 4;
        if (d[i + 3] < 16) continue;
        lums.push(lumRGB(d[i], d[i + 1], d[i + 2]));
      }
    if (!lums.length) return void 0;
    let worst = 21;
    for (const col of colors) {
      const lt = lum(col);
      const cs = lums.map((l) => contrastLum(lt, l)).sort((a, b2) => a - b2);
      worst = Math.min(worst, cs[Math.floor(cs.length * 0.1)]);
    }
    return worst;
  };
  const rand = makeRng(seed);
  const noise = makeNoise(seed);
  const g = {
    w: W,
    h: H,
    canvas,
    ctx,
    seed,
    frame,
    frames,
    fps: meta.fps ?? 24,
    /** Loop time in [0, 1): frame / frames. 0 for still images. */
    t: frames > 1 ? frame / frames : 0,
    short,
    safe,
    margin: safe.x,
    rand,
    rng: (n = 0) => makeRng(seed * 1009 + n),
    noise,
    fbm: noise.fbm,
    color: color_exports,
    palettes,
    fx,
    gen: makeGen(ctx, W, H, seed),
    /** A blank layer, the size of the canvas unless w and h are given. Full-size layers keep dither grids aligned. */
    layer: (w = W, h = H) => newLayer(w, h),
    /** Box from fractions of the canvas: g.frac(0.1, 0.2, 0.5, 0.3). */
    frac: (x, y, w, h) => ({ x: x * W, y: y * H, w: w * W, h: h * H }),
    fill: (c, target = ctx) => {
      target.save();
      target.fillStyle = c;
      target.fillRect(0, 0, W, H);
      target.restore();
    },
    /** Draw a layer or image onto the main canvas (or opts.ctx). */
    draw: (src, o = {}) => {
      const c = o.ctx ?? ctx;
      c.save();
      c.globalAlpha = o.alpha ?? 1;
      if (o.blend) c.globalCompositeOperation = o.blend;
      const s = src;
      c.drawImage(src, o.x ?? 0, o.y ?? 0, o.w ?? s.width ?? W, o.h ?? s.height ?? H);
      c.restore();
    },
    image: (path) => loadImage(resolve(path)),
    /** Load a font file from the piece's assets under a family name. */
    font: async (path, family, desc = {}) => {
      const face = new FontFace(family, `url("${resolve(path)}")`, desc);
      await face.load();
      document.fonts.add(face);
    },
    /** Draw an image covering a box (cropped to fill), like CSS object-fit: cover. */
    cover: (img, box = { x: 0, y: 0, w: W, h: H }, o = {}) => {
      const c = o.ctx ?? ctx, s = img;
      const iw = s.naturalWidth || s.width, ih = s.naturalHeight || s.height;
      const k = Math.max(box.w / iw, box.h / ih) * (o.zoom ?? 1);
      const dw = iw * k, dh = ih * k;
      const [fx0, fy0] = o.focus ?? [0.5, 0.5];
      const dx = box.x + (box.w - dw) * fx0, dy = box.y + (box.h - dh) * fy0;
      c.save();
      c.beginPath();
      c.rect(box.x, box.y, box.w, box.h);
      c.clip();
      drawFlipped(c, img, dx, dy, dw, dh, o.flip);
      c.restore();
    },
    /** Draw an image fitted inside a box without cropping. Returns the drawn box. */
    contain: (img, box, o = {}) => {
      const c = o.ctx ?? ctx, s = img;
      const iw = s.naturalWidth || s.width, ih = s.naturalHeight || s.height;
      const k = Math.min(box.w / iw, box.h / ih);
      const dw = iw * k, dh = ih * k;
      const [ax, ay] = o.align ?? [0.5, 0.5];
      const r = { x: box.x + (box.w - dw) * ax, y: box.y + (box.h - dh) * ay, w: dw, h: dh };
      drawFlipped(c, img, r.x, r.y, r.w, r.h, o.flip);
      return r;
    },
    /**
     * Set text. id names the element for the canvas and the checks; `why` is the note the canvas
     * shows. Returns the laid-out box (after any drag offset).
     */
    text: (id, str, o = {}) => {
      const c = o.ctx ?? ctx;
      let L = layoutText(c, str, o, W);
      if (o.anchor === "middle" || o.anchor === "bottom") {
        const shift = o.anchor === "middle" ? L.box.h / 2 : L.box.h;
        o = { ...o, y: (o.y ?? 0) - shift, size: L.size, fit: void 0 };
        L = layoutText(c, str, o, W);
      }
      const [dx, dy] = moves[o.group ?? id] ?? [0, 0];
      const laid = { x: L.box.x + dx, y: L.box.y + dy, w: L.box.w, h: L.box.h };
      const deg = o.rotate ?? 0, box = turnedBounds(laid, deg);
      const cols = [o.color ?? "#000"];
      if (!o.plain && str.includes("*") && o.accent?.color) cols.push(o.accent.color);
      const contrast2 = contrastUnder(c, box, cols, id);
      turned(c, laid, deg, () => drawText(c, L, o, W, dx, dy));
      elements.push({
        id,
        kind: "text",
        box,
        movable: o.movable ?? true,
        why: o.why,
        text: o.plain ? str : str.replace(/\*/g, ""),
        size: Math.round(L.size * 10) / 10,
        font: o.font ?? "Geist",
        color: o.color,
        role: o.role,
        contrast: contrast2,
        bleed: o.bleed,
        ornament: o.ornament,
        group: o.group,
        rotate: deg || void 0
      });
      return { ...box, size: L.size, lines: L.lines.length };
    },
    /** Lay out text without drawing it: {x, y, w, h, size, lines, cap}. Same options as g.text. */
    measure: (str, o = {}) => {
      const L = layoutText(o && o.ctx ? o.ctx : ctx, str, o, W);
      return { ...L.box, size: L.size, lines: L.lines.length, cap: L.cap, lineH: L.lineH };
    },
    /** Draw a movable non-text element (image, mark, shape) in a box. draw(ctx, box) does the drawing. */
    place: (id, box, draw, o = {}) => {
      const [dx, dy] = moves[o.group ?? id] ?? [0, 0];
      const b = { x: box.x + dx, y: box.y + dy, w: box.w, h: box.h };
      const deg = o.rotate ?? 0, c = o.ctx ?? ctx;
      turned(c, b, deg, () => draw(c, b));
      const bounds = turnedBounds(b, deg);
      elements.push({ id, kind: o.kind ?? "mark", box: bounds, movable: o.movable ?? true, why: o.why, bleed: o.bleed ?? true, group: o.group, rotate: deg || void 0 });
      return b;
    },
    /**
     * Set one line of text along a circle. r is the radius of the letters' middle (half cap height), at is
     * the angle of the text's centre in degrees clockwise from the top (0 top, 90 right, 180 bottom). Text
     * reads clockwise with its tops outward; flip: true reads anticlockwise with tops inward, so text at the
     * bottom of a badge stays upright. Set top and bottom lines on the same r to share one ring.
     * Returns { from, to } in degrees and the cap height.
     */
    arcText: (id, str, o) => {
      const c = o.ctx ?? ctx, size = o.size ?? 24;
      const [dx, dy] = moves[o.group ?? id] ?? [0, 0];
      const cx = o.cx + dx, cy = o.cy + dy;
      c.save();
      c.font = fontString(o, size, false);
      c.letterSpacing = "0px";
      c.textBaseline = "alphabetic";
      const cap = c.measureText("H").actualBoundingBoxAscent || size * 0.7;
      const track = (o.tracking ?? 0) * size;
      const chars = [...str];
      const widths = chars.map((ch) => c.measureText(ch).width);
      const total = widths.reduce((a2, w) => a2 + w, 0) + track * Math.max(0, chars.length - 1);
      const rb = o.flip ? o.r + cap / 2 : o.r - cap / 2;
      const span = total / rb;
      const dir = o.flip ? -1 : 1;
      const at = (o.at ?? (o.flip ? 180 : 0)) * Math.PI / 180;
      let a = at - dir * span / 2;
      const parts = [];
      const glyphs = chars.map((ch, i) => {
        const mid = a + dir * (widths[i] / 2) / rb;
        a += dir * (widths[i] + track) / rb;
        const px = cx + o.r * Math.sin(mid), py = cy - o.r * Math.cos(mid);
        const s = Math.max(widths[i], cap);
        parts.push({ x: px - s / 2, y: py - s / 2, w: s, h: s });
        return { ch, mid, w: widths[i] };
      });
      const xs = parts.flatMap((p2) => [p2.x, p2.x + p2.w]), ys = parts.flatMap((p2) => [p2.y, p2.y + p2.h]);
      const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      const contrast2 = Math.min(...parts.map((p2) => contrastUnder(c, p2, [o.color ?? "#000"], id) ?? 21));
      c.fillStyle = o.color ?? "#000";
      for (const gl of glyphs) {
        if (gl.ch === " ") continue;
        c.save();
        c.translate(cx + rb * Math.sin(gl.mid), cy - rb * Math.cos(gl.mid));
        c.rotate(gl.mid + (o.flip ? Math.PI : 0));
        c.fillText(gl.ch, -gl.w / 2, 0);
        c.restore();
      }
      c.restore();
      elements.push({
        id,
        kind: "text",
        box,
        parts,
        movable: o.movable ?? true,
        why: o.why,
        text: str,
        size: Math.round(size * 10) / 10,
        font: o.font ?? "Geist",
        color: o.color,
        role: o.role,
        contrast: contrast2,
        group: o.group
      });
      const deg = (x) => Math.round(x * 180 / Math.PI * 10) / 10;
      return { from: deg(at - dir * span / 2), to: deg(at + dir * span / 2), cap };
    },
    /**
     * Reuse a slow result (an effect on a photo, a big generated layer) until its deps change. deps is any
     * JSON value listing the control values the step reads; seed and size are added automatically. Returns
     * whatever fn returns (a promise stays a promise).
     */
    memo: (key2, deps, fn) => {
      const k = job.base + "|" + key2;
      const d = JSON.stringify([deps, seed, W, H]);
      const hit = memoCache.get(k);
      if (hit && hit.deps === d) return hit.value;
      const value = fn();
      memoCache.set(k, { deps: d, value });
      return value;
    },
    /** Attach a note to an element after the fact. */
    note: (id, why) => {
      const e = elements.find((x) => x.id === id);
      if (e) e.why = why;
    },
    /**
     * A column grid inside the safe area (or opts.box). col(i, span) gives {x, w}; row(i, span)
     * gives {y, h}. The canvas snaps dragged elements to its lines.
     */
    grid: (o = {}) => {
      const b = o.box ?? safe, cols = o.cols ?? 12, rows = o.rows ?? 0, gut = o.gutter ?? Math.round(short * 0.02);
      const cw = (b.w - gut * (cols - 1)) / cols;
      const rh = rows ? (b.h - gut * (rows - 1)) / rows : 0;
      for (let i = 0; i < cols; i++) grids.x.push(b.x + i * (cw + gut), b.x + i * (cw + gut) + cw);
      for (let i = 0; i < rows; i++) grids.y.push(b.y + i * (rh + gut), b.y + i * (rh + gut) + rh);
      return {
        box: b,
        gutter: gut,
        colW: cw,
        rowH: rh,
        col: (i, span = 1) => ({ x: b.x + i * (cw + gut), w: span * cw + (span - 1) * gut }),
        row: (i, span = 1) => ({ y: b.y + i * (rh + gut), h: span * rh + (span - 1) * gut })
      };
    },
    ease: {
      inOut: (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
      out: (t) => 1 - Math.pow(1 - t, 3),
      in: (t) => t * t * t,
      /** 0 → 1 → 0 over one loop: smooth back-and-forth motion for GIFs. */
      pingpong: (t) => 0.5 - 0.5 * Math.cos(t * Math.PI * 2)
    },
    lerp: (a, b, t) => a + (b - a) * t,
    clamp: (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)),
    map: (v, a, b, c, d) => c + (v - a) / (b - a) * (d - c)
  };
  const p = paramValues(meta, job.values);
  g.p = p;
  let error;
  try {
    await job.mod.default(g, p);
  } catch (e) {
    error = e && (e.stack || e.message) || String(e);
  }
  const checks = error ? [] : runChecks(meta, elements);
  return { size: [W, H], elements, checks, grids, ms: Math.round(performance.now() - t0), error };
}

// src/engine/export.ts
var import_gifenc = __toESM(require_gifenc());
function pngB64(canvas) {
  return canvas.toDataURL("image/png").split(",")[1];
}
function bytesB64(bytes) {
  let s = "";
  const CH = 32768;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CH)));
  return btoa(s);
}
async function renderAll(job, opts = {}) {
  const isGif = job.meta.format === "gif";
  const frames = isGif ? job.meta.frames ?? 48 : 1;
  const c = opts.frame ?? job.meta.cover ?? 0;
  const cover = Math.max(0, Math.min(frames - 1, Math.round(c > 0 && c < 1 ? c * frames : c)));
  const result = await renderPiece({ ...job, frame: cover });
  const png = pngB64(job.canvas);
  if (!isGif || result.error || opts.frame !== void 0) return { png, result };
  const delay = Math.round(1e3 / (job.meta.fps ?? 24));
  const colors = Math.max(2, Math.min(256, Math.round(job.meta.colors ?? 256)));
  const [w, h] = job.meta.size;
  const gif = (0, import_gifenc.GIFEncoder)();
  const ctx = job.canvas.getContext("2d", { willReadFrequently: true });
  const stillData = ctx.getImageData(0, 0, w, h);
  for (let f = 0; f < frames; f++) {
    if (f !== cover) await renderPiece({ ...job, frame: f });
    else ctx.putImageData(stillData, 0, 0);
    const { data } = ctx.getImageData(0, 0, w, h);
    const palette = (0, import_gifenc.quantize)(data, colors);
    const index = (0, import_gifenc.applyPalette)(data, palette);
    gif.writeFrame(index, w, h, { palette, delay });
  }
  ctx.putImageData(stillData, 0, 0);
  gif.finish();
  return { png, gif: bytesB64(gif.bytes()), result };
}

// src/render/page.ts
function imageStats(canvas) {
  const w = canvas.width, h = canvas.height;
  const d = canvas.getContext("2d").getImageData(0, 0, w, h).data;
  const L = new Float32Array(w * h);
  let black = 0, bright = 0;
  for (let i = 0, j = 0; j < L.length; i += 4, j++) {
    const y = (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;
    L[j] = y;
    if (d[i] === 0 && d[i + 1] === 0 && d[i + 2] === 0) black++;
    if (y > 0.9) bright++;
  }
  const r = 2, tmp = new Float32Array(L.length), blur2 = new Float32Array(L.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += L[y * w + Math.min(w - 1, Math.max(0, x + k))];
    tmp[y * w + x] = s / (2 * r + 1);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0;
    for (let k = -r; k <= r; k++) s += tmp[Math.min(h - 1, Math.max(0, y + k)) * w + x];
    blur2[y * w + x] = s / (2 * r + 1);
  }
  let sum = 0, sum2 = 0;
  for (let j = 0; j < L.length; j++) {
    const v = L[j] - blur2[j];
    sum += v;
    sum2 += v * v;
  }
  const n = L.length, mean = sum / n;
  const round = (v) => Math.round(v * 1e3) / 1e3;
  return { black: round(black / n), bright: round(bright / n), texture: round(Math.sqrt(Math.max(0, sum2 / n - mean * mean))) };
}
var imports = 0;
function freshHost(url) {
  const fresh = `r${Date.now().toString(36)}${(imports++).toString(36)}`;
  if (url.startsWith("gmfile:")) return url.replace(/^gmfile:\/\/[^/]+/, `gmfile://${fresh}`);
  return url.replace(/^(https?:\/\/[^/]+\/[^/]+)/, `$1/${fresh}`);
}
window.gmRender = async (job) => {
  await initEngine(job.fontBase);
  clearImageCache();
  const base = job.fileBase + job.dir.split("/").map(encodeURIComponent).join("/") + "/";
  const meta = await (await fetch(base + "piece.json")).json();
  let mod;
  try {
    mod = await import(
      /* @vite-ignore */
      freshHost(base) + "piece.js"
    );
  } catch (e) {
    return { error: "piece.js failed to load: " + (e?.stack || e?.message || e) };
  }
  const canvas = document.createElement("canvas");
  const out = [];
  for (const seed of job.seeds) {
    const m = { ...meta, seed, ...job.stillOnly ? { format: "png" } : {} };
    const enc = await renderAll({ canvas, meta: m, mod, base, fileBase: job.fileBase, values: job.values }, { frame: job.frame });
    if (meta.jpeg && !enc.gif) enc.jpg = canvas.toDataURL("image/jpeg", meta.jpeg).split(",")[1];
    if (job.preview) {
      const s = document.createElement("canvas");
      s.width = job.preview;
      s.height = Math.round(job.preview * canvas.height / canvas.width);
      const sc = s.getContext("2d");
      sc.imageSmoothingQuality = "high";
      sc.drawImage(canvas, 0, 0, s.width, s.height);
      enc.preview = s.toDataURL("image/png").split(",")[1];
    }
    if (job.crop && out.length === 0) {
      const [cx, cy, cw, ch] = job.crop.map((v) => Math.max(0, Math.round(v)));
      const k = document.createElement("canvas");
      k.width = Math.max(1, Math.min(cw, canvas.width - cx));
      k.height = Math.max(1, Math.min(ch, canvas.height - cy));
      k.getContext("2d").drawImage(canvas, cx, cy, k.width, k.height, 0, 0, k.width, k.height);
      enc.crop = k.toDataURL("image/png").split(",")[1];
    }
    out.push({ seed, ...enc, ...out.length === 0 ? { stats: imageStats(canvas) } : {} });
  }
  let sheet;
  if (out.length > 1) {
    const [w, h] = meta.size;
    const cols = Math.min(out.length, 3), rows = Math.ceil(out.length / cols);
    const cw = 480, ch = Math.round(cw * h / w), pad = 24, lab = 28;
    const s = document.createElement("canvas");
    s.width = cols * cw + (cols + 1) * pad;
    s.height = rows * (ch + lab) + (rows + 1) * pad;
    const c = s.getContext("2d");
    c.fillStyle = "#1b1b1b";
    c.fillRect(0, 0, s.width, s.height);
    for (let i = 0; i < out.length; i++) {
      const img = new Image();
      img.src = "data:image/png;base64," + out[i].png;
      await img.decode();
      const x = pad + i % cols * (cw + pad), y = pad + Math.floor(i / cols) * (ch + lab + pad);
      c.drawImage(img, x, y + lab, cw, ch);
      c.fillStyle = "#bdbdbd";
      c.font = '500 16px "Geist Mono"';
      c.fillText("seed " + out[i].seed, x, y + 18);
    }
    sheet = s.toDataURL("image/png").split(",")[1];
  }
  return { meta, out, sheet };
};
window.gmReady = true;
