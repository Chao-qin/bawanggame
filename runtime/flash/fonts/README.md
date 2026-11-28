# Flash 设备字体

`NotoSansSC-Regular-subset.otf` 是 Ruffle 渲染 Flash 设备字体（`_sans`、`_serif`、`_typewriter` 以及宋体、微软雅黑等未嵌入的字体）时使用的中文字体。Ruffle 自带的默认字体只有拉丁字形，没有这份字体时，使用设备字体的中文文本不显示。

- 来源：[notofonts/noto-cjk](https://github.com/notofonts/noto-cjk) `Sans/SubsetOTF/SC/NotoSansSC-Regular.otf`
- 许可：SIL Open Font License 1.1，见 `LICENSE`
- 覆盖：ASCII、Latin-1、常用标点与符号、全角字符、GB2312 全部汉字、Big5 常用字

重新生成（fontTools）：

```sh
python3 -m fontTools.subset NotoSansSC-Regular.otf --unicodes-file=unicodes.txt \
  --output-file=NotoSansSC-Regular-subset.otf --layout-features='' --name-IDs='*' --no-hinting
```

`unicodes.txt` 为 U+0020–007E、U+00A0–00FF、U+2000–206F、U+2190–21FF、U+25A0–26FF、U+3000–303F、U+FF00–FFEF，加上 GB2312（0xA1A1–0xF7FE）和 Big5 0xA140–0xC6FE 解码得到的全部字符。
