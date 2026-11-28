;; Pixel conversion for midp/gfx.js: MIDP 0xAARRGGBB ints to canvas ImageData ints (bytes R, G, B, A, so
;; 0xAABBGGRR on a little-endian machine). Graphics.drawRGB and Image.createRGBImage run it on every call.
;; gfx.js copies the source rows to address 0, calls argbToAbgr, and copies the result back out.
(module
  (memory (export "memory") 1)

  ;; height rows of width pixels from byte address $src, rows $scan pixels apart, are written packed to byte
  ;; address $dst with R and B swapped. $alpha is OR-ed into every result: 0 keeps the source alpha,
  ;; 0xff000000 makes the pixels opaque.
  (func (export "argbToAbgr") (param $src i32) (param $dst i32) (param $width i32) (param $height i32)
      (param $scan i32) (param $alpha i32)
    (local $p i32) (local $end i32) (local $mask v128) (local $v i32)
    (local.set $mask (i32x4.splat (local.get $alpha)))
    (block $done
      (loop $rows
        (br_if $done (i32.le_s (local.get $height) (i32.const 0)))
        (local.set $p (local.get $src))
        (local.set $end (i32.add (local.get $src) (i32.shl (local.get $width) (i32.const 2))))
        ;; Four pixels at a time: byte shuffle B G R A -> R G B A within each int.
        (block $quads_done
          (loop $quads
            (br_if $quads_done (i32.gt_u (i32.add (local.get $p) (i32.const 16)) (local.get $end)))
            (v128.store align=4 (local.get $dst)
              (v128.or
                (i8x16.swizzle (v128.load align=4 (local.get $p))
                  (v128.const i8x16 2 1 0 3 6 5 4 7 10 9 8 11 14 13 12 15))
                (local.get $mask)))
            (local.set $p (i32.add (local.get $p) (i32.const 16)))
            (local.set $dst (i32.add (local.get $dst) (i32.const 16)))
            (br $quads)))
        ;; The last width % 4 pixels of the row.
        (block $tail_done
          (loop $tail
            (br_if $tail_done (i32.ge_u (local.get $p) (local.get $end)))
            (local.set $v (i32.load (local.get $p)))
            (i32.store (local.get $dst)
              (i32.or
                (i32.or (i32.and (local.get $v) (i32.const 0xff00ff00))
                  (i32.or (i32.and (i32.shr_u (local.get $v) (i32.const 16)) (i32.const 0xff))
                    (i32.shl (i32.and (local.get $v) (i32.const 0xff)) (i32.const 16))))
                (local.get $alpha)))
            (local.set $p (i32.add (local.get $p) (i32.const 4)))
            (local.set $dst (i32.add (local.get $dst) (i32.const 4)))
            (br $tail)))
        (local.set $src (i32.add (local.get $src) (i32.shl (local.get $scan) (i32.const 2))))
        (local.set $height (i32.sub (local.get $height) (i32.const 1)))
        (br $rows))))
)
