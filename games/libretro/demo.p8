pico-8 cartridge // http://www.pico-8.com
version 41
__lua__
-- 小潮霸王 V2 libretro 合同验证用自制卡带（MIT）。
-- 左/右方向键改变计数，计数写入 cartdata，退出后再次进入应能恢复。
count = 0
function _init()
  cartdata("xiaochao_v2")
  count = dget(0)
end
function _update()
  if btn(0) then count += 1 end
  if btn(1) then count -= 1 end
  dset(0, count)
end
function _draw()
  cls(1)
  print("xiaochao v2", 8, 12, 7)
  print("count " .. count, 8, 40, 10)
  print("left/right", 8, 96, 6)
end
