# Flash 设备字体

构建时从 `NotoSansSC-Regular-subset.otf` 生成 `compact-sc.otf`，将每 1000 单位的上升和下降度量调整为 800 和 -200，保留字形与字宽。内置和导入的 SWF 共用 Ruffle 的 `embedded` 设备字体渲染模式，仅将 `_sans` 映射到 Noto Sans SC。游戏内嵌字形不做修改。

- 来源：[notofonts/noto-cjk](https://github.com/notofonts/noto-cjk) `Sans/SubsetOTF/SC/NotoSansSC-Regular.otf`
- 许可：SIL Open Font License 1.1，见 `LICENSE`
- 覆盖：ASCII、Latin-1、常用标点与符号、全角字符、GB2312 全部汉字、Big5 常用字

重新生成（fontTools）：

```sh
python3 -m fontTools.subset NotoSansSC-Regular.otf --unicodes-file=unicodes.txt \
  --output-file=NotoSansSC-Regular-subset.otf --layout-features='' --name-IDs='*' --no-hinting
```

`unicodes.txt` 为 U+0020–007E、U+00A0–00FF、U+2000–206F、U+2190–21FF、U+25A0–26FF、U+3000–303F、U+FF00–FFEF，加上 GB2312（0xA1A1–0xF7FE）和 Big5 0xA140–0xC6FE 解码得到的全部字符。
