#!/usr/bin/env python3
"""Builds the tiny NES test cartridge used by libretro contract checks.

The ROM is written here, not copied from a game: it draws a changing backdrop, reads controller 1, and stores a
button counter in battery-backed SRAM ($6000). MIT-licensed like the repository.
"""
from pathlib import Path

OPS = {
    'SEI': (0x78, None), 'CLD': (0xD8, None), 'TXS': (0x9A, None), 'INX': (0xE8, None), 'DEX': (0xCA, None),
    'LSR_A': (0x4A, None), 'ASL_A': (0x0A, None), 'NOP': (0xEA, None),
    'LDA_IMM': (0xA9, 'imm'), 'LDX_IMM': (0xA2, 'imm'), 'AND_IMM': (0x29, 'imm'), 'ORA_IMM': (0x09, 'imm'),
    'LDA_ABS': (0xAD, 'abs'), 'STA_ABS': (0x8D, 'abs'), 'LDA_ZP': (0xA5, 'zp'), 'STA_ZP': (0x85, 'zp'), 'INC_ZP': (0xE6, 'zp'), 'ROL_ZP': (0x26, 'zp'), 'STX_ABS': (0x8E, 'abs'), 'INC_ABS': (0xEE, 'abs'),
    'BIT_ABS': (0x2C, 'abs'), 'ROL_ABS': (0x26, 'abs'), 'JMP_ABS': (0x4C, 'abs'),
    'BPL': (0x10, 'rel'), 'BNE': (0xD0, 'rel'), 'BEQ': (0xF0, 'rel'),
}


class Asm:
    def __init__(self, org):
        self.org = org
        self.lines = []
        self.labels = {}

    def label(self, name):
        self.lines.append(('label', name))

    def op(self, name, arg=None):
        self.lines.append(('op', name, arg))

    def assemble(self):
        size = 0
        for line in self.lines:
            if line[0] == 'label':
                self.labels[line[1]] = self.org + size
                continue
            _, name, arg = line
            _, mode = OPS[name]
            size += 1 if mode is None else (2 if mode in ('imm', 'rel', 'zp') else 3)
        out = bytearray(size)
        pos = 0
        for line in self.lines:
            if line[0] == 'label':
                continue
            _, name, arg = line
            opcode, mode = OPS[name]
            out[pos] = opcode
            if mode == 'imm':
                out[pos + 1] = arg & 0xFF
                pos += 2
            elif mode == 'zp':
                out[pos + 1] = arg & 0xFF
                pos += 2
            elif mode == 'abs':
                value = self.labels[arg] if isinstance(arg, str) else arg
                out[pos + 1] = value & 0xFF
                out[pos + 2] = (value >> 8) & 0xFF
                pos += 3
            elif mode == 'rel':
                target = self.labels[arg]
                delta = target - (self.org + pos + 2)
                if not -128 <= delta <= 127:
                    raise ValueError(f'branch out of range: {name} {arg} ({delta})')
                out[pos + 1] = delta & 0xFF
                pos += 2
            else:
                pos += 1
        return out


def build():
    a = Asm(0xC000)
    a.label('reset')
    a.op('SEI'); a.op('CLD')
    a.op('LDX_IMM', 0x40); a.op('STX_ABS', 0x4017)
    a.op('LDX_IMM', 0xFF); a.op('TXS'); a.op('INX')
    a.op('STX_ABS', 0x2000); a.op('STX_ABS', 0x2001); a.op('STX_ABS', 0x4010)
    a.op('LDA_IMM', 0); a.op('STA_ZP', 0x00); a.op('STA_ZP', 0x01); a.op('STA_ZP', 0x02)
    # Battery-backed counter survives a reset.
    a.op('LDA_ABS', 0x6000); a.op('STA_ZP', 0x00)
    # Backdrop and background palette. Tile 0 is all zeros, so the backdrop is the whole screen.
    a.op('LDA_IMM', 0x3F); a.op('STA_ABS', 0x2006)
    a.op('LDA_IMM', 0x00); a.op('STA_ABS', 0x2006)
    a.op('LDA_IMM', 0x0F); a.op('STA_ABS', 0x2007)
    a.op('LDA_IMM', 0x16); a.op('STA_ABS', 0x2007)
    a.op('LDA_IMM', 0x2A); a.op('STA_ABS', 0x2007)
    a.op('LDA_IMM', 0x21); a.op('STA_ABS', 0x2007)
    a.op('LDA_IMM', 0x0A); a.op('STA_ABS', 0x2001)
    a.op('LDA_IMM', 0x00); a.op('STA_ABS', 0x2000); a.op('STA_ABS', 0x2005); a.op('STA_ABS', 0x2005)
    a.label('main')
    # Controller 1: eight reads, shifted into $02.
    a.op('LDA_IMM', 1); a.op('STA_ABS', 0x4016)
    a.op('LDA_IMM', 0); a.op('STA_ABS', 0x4016)
    a.op('LDA_IMM', 0); a.op('STA_ZP', 0x02)
    a.op('LDX_IMM', 8)
    a.label('read'); a.op('LDA_ABS', 0x4016); a.op('LSR_A'); a.op('ROL_ZP', 0x02); a.op('DEX'); a.op('BNE', 'read')
    # A is bit 7; only a fresh press increments, so holding the button counts once.
    a.op('LDA_ZP', 0x02); a.op('AND_IMM', 0x80); a.op('BEQ', 'noa')
    a.op('LDA_ZP', 0x01); a.op('AND_IMM', 0x80); a.op('BNE', 'noa')
    a.op('INC_ZP', 0x00)
    a.op('LDA_ZP', 0x00); a.op('STA_ABS', 0x6000)
    a.label('noa')
    a.op('LDA_ZP', 0x02); a.op('STA_ZP', 0x01)
    # The backdrop colour follows the low two bits of the counter, so a frame hash shows input working.
    a.op('LDA_IMM', 0x3F); a.op('STA_ABS', 0x2006)
    a.op('LDA_IMM', 0x03); a.op('STA_ABS', 0x2006)
    a.op('LDA_ZP', 0x00); a.op('AND_IMM', 0x03); a.op('ASL_A'); a.op('ASL_A'); a.op('ASL_A'); a.op('ASL_A')
    a.op('ORA_IMM', 0x01); a.op('STA_ABS', 0x2007)
    a.op('LDA_IMM', 0); a.op('STA_ABS', 0x2005); a.op('STA_ABS', 0x2005)
    a.op('JMP_ABS', 'main')

    code = a.assemble()
    if len(code) > 0x3FFA:
        raise SystemExit('code too large')
    prg = bytearray(0x4000)
    prg[:len(code)] = code
    reset = a.labels['reset']
    for vector in (0x3FFA, 0x3FFC, 0x3FFE):
        prg[vector] = reset & 0xFF
        prg[vector + 1] = (reset >> 8) & 0xFF
    header = bytearray(b'NES\x1a') + bytes([1, 0, 0x02, 0, 1, 0, 0, 0, 0, 0, 0, 0])
    return header + prg


if __name__ == '__main__':
    target = Path(__file__).resolve().parent.parent / 'games' / 'libretro' / 'input-save-demo.nes'
    target.write_bytes(build())
    print(f'wrote {target} ({target.stat().st_size} bytes)')