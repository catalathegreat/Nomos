// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz arayuz kodu). SPEC-v44 3.4: kod ve stil dosyalari yorumsuz ve girintisiz gider.
// Yorumlar inen kodun dortte biriydi. Diskteki dosya degismez; satir sayisi korunur (konsoldaki satir numarasi kaynakla ayni).
// Kucuk bir sozcuk ayirici: dize, sablon ve duzenli ifadeyi taniyip yalniz yorumu atar. Emin olamadigi dosyaya dokunmaz.
const SPACE = /\s+/y;
const LINE = /\/\/[^\n\r]*/y;
const BLOCK = /\/\*[\s\S]*?\*\//y;
const STRING = /'(?:[^'\\\n]|\\[\s\S])*'|"(?:[^"\\\n]|\\[\s\S])*"/y;
const TEMPLATE = /(?:[^`\\$]|\\[\s\S]|\$(?!\{))*(?:`|\$\{)/y;
const REGEX = /\/(?:[^\\/[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/y;
const WORD = /[\w$\u0080-\uffff]+/y;
// Bu sozcuklerden sonra gelen egik cizgi bolme degil, duzenli ifadedir
const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'instanceof', 'await', 'yield']);

const lines = (s) => '\n'.repeat(s.split('\n').length - 1);
const space = (s) => lines(s) || ' ';

export function stripJs(src) {
  let i = 0;
  let out = '';
  let prev = ''; // son anlamli parca
  const open = []; // acik ${ } icindeki suslu ayrac derinligi
  const eat = (re) => { re.lastIndex = i; const m = re.exec(src); if (!m) return ''; i = re.lastIndex; return m[0]; };
  const template = () => {
    const part = eat(TEMPLATE);
    if (!part) return false;
    out += part;
    if (part.endsWith('`')) prev = '`'; else { open.push(0); prev = '{'; }
    return true;
  };
  while (i < src.length) {
    const c = src[i];
    let part;
    if ((part = eat(SPACE))) { out += space(part); continue; }
    if (c === '/' && src[i + 1] === '/') { eat(LINE); continue; }
    if (c === '/' && src[i + 1] === '*') { if (!(part = eat(BLOCK))) return src; out += space(part); continue; }
    if (c === "'" || c === '"') { if (!(part = eat(STRING))) return src; out += part; prev = c; continue; }
    if (c === '`') { out += c; i++; if (!template()) return src; continue; }
    if (c === '/' && (!/[\w$)\]}`'"\u0080-\uffff]$/.test(prev) || BEFORE_REGEX.has(prev))) {
      if (!(part = eat(REGEX))) return src;
      out += part;
      prev = ')';
      continue;
    }
    if ((part = eat(WORD))) { out += part; prev = part; continue; }
    if (open.length && c === '{') open[open.length - 1]++;
    if (open.length && c === '}' && open[open.length - 1]-- === 0) { open.pop(); out += c; i++; if (!template()) return src; continue; }
    out += c;
    prev = c;
    i++;
  }
  return open.length ? src : out;
}

export const stripCss = (src) => src.replace(/("(?:[^"\\\n]|\\[\s\S])*"|'(?:[^'\\\n]|\\[\s\S])*')|\/\*[\s\S]*?\*\/|\s+/g, (m, str) => str || space(m));

export const STRIPPERS = { '.js': stripJs, '.css': stripCss };
