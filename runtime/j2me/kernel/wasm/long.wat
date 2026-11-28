;; Java long multiply, divide and remainder for vm/runtime.ts (lmul, ldiv, lrem).
;; Each function takes two longs as (low, high) i32 pairs, returns the low word of the result and stores the high
;; word at address 0 of the exported memory. The callers throw ArithmeticException for a zero divisor first.
(module
  (memory (export "memory") 1)

  (func $long (param $low i32) (param $high i32) (result i64)
    (i64.or
      (i64.extend_i32_u (local.get $low))
      (i64.shl (i64.extend_i32_u (local.get $high)) (i64.const 32))))

  (func $result (param $value i64) (result i32)
    (i32.store (i32.const 0) (i32.wrap_i64 (i64.shr_u (local.get $value) (i64.const 32))))
    (i32.wrap_i64 (local.get $value)))

  (func (export "mul") (param $al i32) (param $ah i32) (param $bl i32) (param $bh i32) (result i32)
    (call $result
      (i64.mul (call $long (local.get $al) (local.get $ah)) (call $long (local.get $bl) (local.get $bh)))))

  ;; i64.div_s traps on Long.MIN_VALUE / -1; Java wraps it to Long.MIN_VALUE, which is what 0 - a gives.
  (func (export "div") (param $al i32) (param $ah i32) (param $bl i32) (param $bh i32) (result i32)
    (local $a i64)
    (local.set $a (call $long (local.get $al) (local.get $ah)))
    (call $result
      (if (result i64) (i32.and (i32.eq (local.get $bl) (i32.const -1)) (i32.eq (local.get $bh) (i32.const -1)))
        (then (i64.sub (i64.const 0) (local.get $a)))
        (else (i64.div_s (local.get $a) (call $long (local.get $bl) (local.get $bh)))))))

  ;; i64.rem_s gives 0 for Long.MIN_VALUE % -1 and takes the sign of the dividend, as Java does.
  (func (export "rem") (param $al i32) (param $ah i32) (param $bl i32) (param $bh i32) (result i32)
    (call $result
      (i64.rem_s (call $long (local.get $al) (local.get $ah)) (call $long (local.get $bl) (local.get $bh))))))
