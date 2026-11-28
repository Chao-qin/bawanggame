import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

// Runs the SAX parser of src/jaxp on the host JDK. The JDK has its own javax.xml.parsers and org.xml.sax, so the
// sources are compiled under renamed packages.
const HARNESS = `
import java.io.*;
import jsr172.parsers.*;
import jsr172.sax.*;
import jsr172.sax.helpers.DefaultHandler;

public class Harness extends DefaultHandler {
  StringBuffer out = new StringBuffer();
  StringBuffer chars = new StringBuffer();
  Locator locator;
  void flush() { if (chars.length() > 0) { out.append("text ").append(escape(chars.toString())).append('\\n'); chars.setLength(0); } }
  static String escape(String s) {
    StringBuffer b = new StringBuffer();
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c == '\\n') b.append("\\\\n"); else if (c == '\\t') b.append("\\\\t"); else b.append(c);
    }
    return b.toString();
  }
  public void setDocumentLocator(Locator l) { locator = l; }
  public void startDocument() { out.append("startDocument\\n"); }
  public void endDocument() { flush(); out.append("endDocument\\n"); }
  public void startPrefixMapping(String p, String u) { flush(); out.append("prefix ").append(p).append('=').append(u).append('\\n'); }
  public void endPrefixMapping(String p) { flush(); out.append("endPrefix ").append(p).append('\\n'); }
  public void startElement(String uri, String local, String q, Attributes a) {
    flush();
    out.append("start {").append(uri).append('}').append(local).append(' ').append(q);
    for (int i = 0; i < a.getLength(); i++) out.append(" {").append(a.getURI(i)).append('}').append(a.getLocalName(i)).append('|').append(a.getQName(i)).append("=").append(escape(a.getValue(i)));
    out.append('\\n');
  }
  public void endElement(String uri, String local, String q) { flush(); out.append("end {").append(uri).append('}').append(local).append(' ').append(q).append('\\n'); }
  public void characters(char[] ch, int start, int len) { chars.append(ch, start, len); }
  public void skippedEntity(String name) { flush(); out.append("skipped ").append(name).append('\\n'); }
  public void processingInstruction(String t, String d) { flush(); out.append("pi ").append(t).append('|').append(d).append('\\n'); }

  public static void main(String[] args) throws Exception {
    PrintStream stdout = new PrintStream(System.out, true, "UTF-8");
    for (int i = 1; i < args.length; i++) {
      Harness h = new Harness();
      try {
        SAXParserFactory f = SAXParserFactory.newInstance();
        f.setNamespaceAware(args[0].equals("ns"));
        InputStream in = new FileInputStream(args[i]);
        if (args[i].endsWith(".reader.xml")) f.newSAXParser().parse(new InputSource(new InputStreamReader(in, "UTF-8")), h);
        else f.newSAXParser().parse(in, h);
      } catch (SAXParseException e) {
        h.flush();
        h.out.append("error ").append(e.getLineNumber()).append(':').append(e.getColumnNumber()).append(' ').append(e.getMessage()).append('\\n');
      }
      stdout.print("== " + new File(args[i]).getName() + "\\n" + h.out);
    }
  }
}
`

function hasJavac() {
  try {
    execFileSync('javac', ['-version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

const work = mkdtempSync(join(tmpdir(), 'i18n-jaxp-'))
test.after(() => rmSync(work, { recursive: true, force: true }))

let compiled = false
function compile() {
  if (compiled) return
  const src = join(work, 'src')
  mkdirSync(src)
  const root = new URL('src/jaxp/java/', import.meta.url).pathname
  const files = []
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else files.push(path)
    }
  }
  walk(root)
  const sources = files.map((file, i) => {
    mkdirSync(join(src, String(i)))
    const out = join(src, String(i), file.split('/').pop())
    const text = readFileSync(file, 'utf8').replaceAll('javax.xml.parsers', 'jsr172.parsers').replaceAll('org.xml.sax', 'jsr172.sax')
    writeFileSync(out, text)
    return out
  })
  writeFileSync(join(src, 'Harness.java'), HARNESS)
  execFileSync('javac', ['-nowarn', '-encoding', 'UTF-8', '-d', join(work, 'cls'), ...sources, join(src, 'Harness.java')], { stdio: 'pipe' })
  compiled = true
}

function parse(mode, docs) {
  compile()
  const paths = Object.entries(docs).map(([name, content]) => {
    const path = join(work, name)
    writeFileSync(path, content)
    return path
  })
  const out = execFileSync('java', ['-cp', join(work, 'cls'), 'Harness', mode, ...paths], { encoding: 'utf8' })
  const result = {}
  for (const block of out.split(/^== /m).slice(1)) {
    const [name, ...lines] = block.trimEnd().split('\n')
    result[name] = lines
  }
  return result
}

const skip = hasJavac() ? false : 'javac not installed'

test('parses elements, attributes, entities, CDATA and PIs and skips comments and the DOCTYPE', { skip }, () => {
  const doc = `<?xml version="1.0"?>
<!DOCTYPE game [ <!ENTITY e "x>y"> ]>
<!-- c --><game name='a &amp; b' n="1&#9;2" ws="a	b
c" bare="x&y">
  <?pi data?><t>&lt;&gt;&quot;&apos;&#20320;&#x597D;&#x1F600;</t><e/>
  <c><![CDATA[<raw> & ]] ]]>!</c>tom & jerry &custom;
</game>
`
  assert.deepEqual(parse('plain', { 'a.xml': doc })['a.xml'], [
    'startDocument',
    'start {}game game {}name|name=a & b {}n|n=1\\t2 {}ws|ws=a b c {}bare|bare=x&y',
    'text \\n  ',
    'pi pi|data',
    'start {}t t',
    'text <>"\'你好😀',
    'end {}t t',
    'start {}e e',
    'end {}e e',
    'text \\n  ',
    'start {}c c',
    'text <raw> & ]] !',
    'end {}c c',
    'text tom & jerry ',
    'skipped custom',
    'text \\n',
    'end {}game game',
    'endDocument',
  ])
})

test('decodes GBK and UTF-8 bytes, BOMs and character streams', { skip }, () => {
  const gbk = Buffer.concat([Buffer.from('<?xml version="1.0" encoding="GB2312"?>\r\n<t a="'), Buffer.from('c4e3', 'hex'), Buffer.from('">'), Buffer.from('bac3cac0bde7', 'hex'), Buffer.from('</t>')])
  const result = parse('plain', {
    'gbk.xml': gbk,
    'bom.xml': Buffer.concat([Buffer.from('efbbbf', 'hex'), Buffer.from('<t>中文</t>')]),
    'utf8.xml': '<t>中文</t>',
    'utf16.xml': Buffer.concat([Buffer.from('fffe', 'hex'), Buffer.from('<t>中文</t>', 'utf16le')]),
    'char.reader.xml': '﻿<t>中文</t>',
  })
  assert.deepEqual(result['gbk.xml'], ['startDocument', 'start {}t t {}a|a=你', 'text 好世界', 'end {}t t', 'endDocument'])
  for (const name of ['bom.xml', 'utf8.xml', 'utf16.xml', 'char.reader.xml']) {
    assert.deepEqual(result[name], ['startDocument', 'start {}t t', 'text 中文', 'end {}t t', 'endDocument'], name)
  }
})

test('reports namespaces when namespace aware', { skip }, () => {
  const doc = '<a:r xmlns:a="urn:a" xmlns="urn:d" a:x="1" y="2"><c/></a:r>'
  assert.deepEqual(parse('ns', { 'ns.xml': doc })['ns.xml'], [
    'startDocument',
    'prefix a=urn:a',
    'prefix =urn:d',
    'start {urn:a}r a:r {urn:a}x|a:x=1 {}y|y=2',
    'start {urn:d}c c',
    'end {urn:d}c c',
    'end {urn:a}r a:r',
    'endPrefix ',
    'endPrefix a',
    'endDocument',
  ])
})

test('stops with a located SAXParseException on malformed documents', { skip }, () => {
  const result = parse('plain', {
    'mismatch.xml': '<a>\n  <b></a>',
    'open.xml': '<a><b>',
    'empty.xml': '  ',
    'attr.xml': '<a x=1/>',
  })
  assert.deepEqual(result['mismatch.xml'].slice(-1), ['error 2:9 end tag </a> does not match the open element'])
  assert.deepEqual(result['open.xml'].slice(-1), ['error 1:6 element <b> is not closed'])
  assert.deepEqual(result['empty.xml'].slice(-1), ['error 1:2 no root element'])
  assert.deepEqual(result['attr.xml'].slice(-1), ['error 1:6 value of attribute x is not quoted'])
})
