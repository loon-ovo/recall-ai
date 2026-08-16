// OCR 后处理本地单元测试（不依赖 tesseract）
// 跑法：`node scripts/test-ocr-postprocess.mjs`

// ==================== 复制 src/services/localOcr.ts 的纯函数 ====================

function cleanBasics(s) {
  return s
    .replace(/\u00a0/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/([一-鿿])\s{2,}([一-鿿])/g, '$1$2')
    .replace(/^[\s\n]+|[\s\n]+$/g, '')
}

function looksLikeMath(raw) {
  return /(已知|设函数|设\s*f\(|函数|极值|单调|方程|不等式|因式|区间|最小值|最大值|解析|=|∈|≤|≥|≠|±|∞|∑|∫|sin|cos|tan|log|ln|lim|x₁|x₂|x_1|x_2|√|∵|∴|△)/i.test(raw)
      || /[a-zA-Z]\s*[\(（]\s*[a-zA-Z]\s*[\)）]/.test(raw)
}

function fixMath(s) {
  let x = s
  x = x.replace(/^[\s\n（(]*(?:[EK]M[A-Z]?R?|EM[A-Z]+R)\b[）)\s]*/i, '设函数 ')
  x = x.replace(/\n?\s*(?:[Aa]ns|Ans\.|【答案】|\[答案\]|答\s*案)\s*[：: ]?\s*[^\n]*(?:\n(?![一二三四五六七八九十]?[1-9]?[.．。])[^\n]*)*/g, '\n[CUT_ANS]')
  x = x.replace(/[（(]\s*[)）]\s*[0○]\s*1\s*[)）]?/g, '（）① ②')
  x = x.replace(/[（(]\s*0\s*[)）]\s*[（(]?\s*1\s*[)）]?/g, '（）① ②')
  x = x.replace(/[（(]\s*[1①]\s*[)）]\s*[（(]?\s*[2②]\s*[)）]?/g, '① ②')
  x = x.replace(/\)\s*0\s*\n?\s*1\b/g, '）① ②')
  x = x.replace(/\b0\s+1\b/g, '① ②')
  x = x
    .replace(/\b([fghFGH])\s*[\(（]\s*z\s*[\)）]\b/g, '$1(x)')
    .replace(/\bz\s+ln\s+z\b/gi, 'x ln x')
    .replace(/\bzln\s+z\b/gi, 'x ln x')
    .replace(/\b([fgh])z\b/gi, '$1x')
    .replace(/([+\-*/=,(（])\s*z\b/g, '$1x')
  x = x.replace(/([a-zA-Z])\s*z\s*\?/g, '$1x²')
  x = x.replace(/([a-hA-H])z²/g, '$1x²')
  x = x
    .replace(/([a-zA-Z])x\s*\?+/g, '$1x²')
    .replace(/([a-zA-Z])x\s*2\s*\??/g, '$1x²')
    .replace(/([a-zA-Z])\?(?=[,，)。;\s]|$)/g, '$1²')
  x = x.replace(/(^|[\s，,(（（])21\s*[,，、]\s*22(?=[\s，,)）)）]|$)/g, '$1x₁, x₂')
  x = x.replace(/(^|[\s，,(（（])22\s*[,，、]\s*21(?=[\s，,)）)）]|$)/g, '$1x₂, x₁')
  x = x.replace(/[,，]\s*B[7z]?[0-9]+\s*(<|＜)\s*z[²?]/gi, ', 且 x₁ $1 x₂')
  x = x.replace(/点\s*B[7zZ]?[0-9]+\s*(<|＜)\s*z[²?]/gi, '点, 且 x₁ $1 x₂')
  x = x.replace(/(?<![且并,])\s*B[7zZ]?[0-9]+\s*(<|＜)\s*z[²?]/gi, ', 且 x₁ $1 x₂')
  x = x
    .replace(/[且并]\s*B?\s*21\s*<?\s*22/gi, '且 x₁ < x₂')
    .replace(/[且并]\s*B?\s*[z7]1\s*<?\s*[z7]2/gi, '且 x₁ < x₂')
    .replace(/[且并]\s*[xXzZ]1\s*<?\s*[xXzZ]2/g, '且 x₁ < x₂')
  x = x.replace(/(<|＜)\s*B?\s*z\s*\?/gi, '$1 x₂')
  x = x.replace(/(<|＜)\s*B?\s*z²/gi, '$1 x₂')
  x = x
    .replace(/<\s*z(?=[\s,，)）]|$)/g, '< x₂')
    .replace(/<\s*z(?=[\s?？²])/g, '< x₂')
    .replace(/\bz\?(?=[\s,，)）]|$)/g, 'x₂')
    .replace(/\bz¹\b/gi, 'x₁')
    .replace(/\bz²\b/gi, 'x₂')
    .replace(/\bz1\b/gi, 'x₁')
    .replace(/\bz2\b/gi, 'x₂')
    .replace(/\bB[7z]?1\b/gi, 'x₁')
    .replace(/\bB[7z]?2\b/gi, 'x₂')
    .replace(/\bB[7z]\b/gi, '且')
    .replace(/([a-zA-Z])\s*z([12])\b/gi, '$1x$2')
  x = x.replace(/x₁\s*,\s*x₂/g, 'x₁, x₂')
  x = x.replace(/x₂\s*,\s*x₁/g, 'x₂, x₁')
  x = x
    .replace(/∈\s*[及双]/g, '∈ℝ')
    .replace(/[（(]\s*[aA]\s*∈\s*[及双]/g, '(a ∈ℝ')
    .replace(/∈\s*R(?![a-zA-Z])/g, '∈ℝ')
    .replace(/∈\s*[zZ](?=[,，)）\s])/g, '∈ℝ')
  x = x.replace(/ℝ\s+[)）]/g, 'ℝ)')
  return x
}

function trimNoise(s) {
  return s
    .replace(/\n?\[CUT_ANS\][^\n]*/g, '')
    .replace(/\[CUT_ANS\]/g, '')
    .replace(/\n[\s\S]*(?:^|\n)\s*(?:[Aa]ns(?:wer)?\s*[：:.]?|答\s*案\s*[：:.→]|【答\s*案】|\[\s*答\s*案\s*\])\s*[^\n]*/g, '')
    .replace(/\n\s*[=＞>]+\s*\d.*$/m, '')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[\s\n]+|[\s\n]+$/g, '')
}

function touchUp(s) {
  return s
    .replace(/([一-鿿]),(?=[一-鿿])/g, '$1，')
    .replace(/\+\s*x\s*[（(]/g, '+ x (')
    .replace(/^设函数\s*(?=[a-zA-Z])/i, '设函数 ')
    .replace(/^[\s\n]+|[\s\n]+$/g, '')
}

function postProcess(raw) {
  const text = (raw || '').trim()
  if (!text) return ''
  const clean = cleanBasics(text)
  if (!clean) return ''
  const fixed = looksLikeMath(clean) ? fixMath(clean) : clean
  const trimmed = trimNoise(fixed)
  return touchUp(trimmed)
}

// ==================== 测试用例 ====================
const cases = [
  {
    name: '用户截图 1（核心场景）',
    input: '设函数 f(x) = x ln x−az² + x (a∈及)，有两个不同极值点 21,22, B21 < z² ，则下列说法正确的是() 0\n1\nAnsa\n> 5',
    checks: [
      ['az² → ax²', 'ax²'],
      ['∈ 及 → ∈ℝ', '∈ℝ'],
      ['21,22 → x₁, x₂', 'x₁, x₂'],
      [', B21 < z² → , 且 x₁ < x₂', '且 x₁ < x₂'],
      ['选项编号 () 0 1 → （）① ②', '（）① ②'],
      ['Ansa 答案残影被截断', '> 5', 'NOT'],
    ],
  },
  {
    name: '题干正常 (无错乱)',
    input: '求 y = sin(2x+π/3) 的最小正周期与单调区间。',
    checks: [['非数学文本保持原样', '求 y = sin(2x+π/3) 的最小正周期与单调区间。', 'EQUAL']],
  },
  {
    name: '政治题，不应被破坏',
    input: '矛盾普遍性与特殊性的关系。',
    checks: [['政治题保持', '矛盾普遍性与特殊性的关系。', 'EQUAL']],
  },
  {
    name: 'az? 这种最坏情况',
    input: 'EMER f(z) = z ln z − az? + z(a ∈ 及 ) 有两个不同极值点 BZ1 < z?, 则下列说法正确的是()0 1',
    checks: [
      ['EMER → 设函数', '设函数'],
      ['f(z) → f(x)', 'f(x)'],
      ['az? → ax²', 'ax²'],
      ['BZ1 < z? → 且 x₁ < x₂', '且 x₁ < x₂'],
    ],
  },
  {
    name: '独立极值点列表 无 B 字符前缀',
    input: '已知函数 f(x) = x ln x − ax² + x (a ∈ ℝ)，有两个不同极值点 x1, x2, x1 < x2，求 a 的取值范围。',
    checks: [['合法输入保持', 'x1, x2', 'EQUAL_KEEP']],
  },
  {
    name: '题目末尾含 "答案：5"',
    input: '求 x² + x = 0 的解。\n答案：x=0 或 x=-1。',
    checks: [
      ['题干保留', '求 x² + x = 0 的解'],
      ['答案区块被截断', 'x=0 或 x=-1', 'NOT'],
    ],
  },
]

let pass = 0, fail = 0
for (const c of cases) {
  const got = postProcess(c.input)
  console.log('\n=== ' + c.name + ' ===')
  console.log('  in:  ' + JSON.stringify(c.input))
  console.log('  out: ' + JSON.stringify(got))
  let ok = true
  for (const ch of c.checks) {
    const [name, needle, mode] = ch
    let hit = false
    if (mode === 'EQUAL') hit = got === needle
    else if (mode === 'NOT') hit = !got.includes(needle)
    else hit = got.includes(needle)
    console.log((hit ? '  ✓ ' : '  ✗ ') + name + ' → ' + (mode === 'NOT' ? 'NOT ' : '') + JSON.stringify(needle))
    if (!hit) ok = false
  }
  if (ok) pass++; else fail++
}
console.log(`\n=== ${pass} pass / ${fail} fail ===`)
process.exit(fail ? 1 : 0)
