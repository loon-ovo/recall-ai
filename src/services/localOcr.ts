// 前端浏览器端 OCR fallback，使用 tesseract.js（懒加载 + 单例）
// 后端 OCR（paddleocr）不可用时使用。它从 jsdelivr CDN 自动下载模型，
// 中文 + 英文模型第一次加载约 17 MB，可在 idle 时提前 warm。
import type { Worker } from 'tesseract.js'

let workerPromise: Promise<Worker> | null = null

/** 懒加载 OCR worker；多次调用复用同一个 worker。 */
export async function getOcrWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const Tesseract = await import('tesseract.js')
      const w = await Tesseract.createWorker(['chi_sim', 'eng'])
      return w as unknown as Worker
    })()
  }
  return workerPromise
}

export interface LocalOcrResult {
  text: string
  /** tesseract 原始未修改文本，便于人工校对 */
  raw: string
  confidence: number
}

/* ============================================================
 *  OCR 后处理（彻底重写 - 第三次）
 *  策略：分阶段、可控、不破坏非数学文本。
 *  Stage1 cleanBasics：通用清理（不破坏单词内空格）
 *  Stage2 looksLikeMath：启发式判断是否为数学题
 *  Stage3 fixMath：z→x、x?→x²、x1→x₁、a∈及→a∈ℝ 等
 *  Stage4 trimNoise：去掉题目末尾的 AI 答案残影（Ansa > 5 等）
 *  Stage5 touchUp：标点空格微调
 * ============================================================ */

// 阶段 1：通用清理（在任何上下文都能跑，不破坏内容）
function cleanBasics(s: string): string {
  return s
    .replace(/\u00a0/g, '')                                            // 不间断空格
    .replace(/[ \t]+\n/g, '\n')                                        // 行尾空白
    .replace(/\n{3,}/g, '\n\n')                                        // 多空行
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/([一-鿿])\s{2,}([一-鿿])/g, '$1$2')                       // 汉字间 2+ 空格
    .replace(/([一-鿿])\s([一-鿿])/g, '$1$2')                           // 汉字间 1 空格（OCR 常见错）
    .replace(/([一-鿿])\s+([，。！？：；、）])/g, '$1$2')                // 汉字与标点间空格
    .replace(/([（(])\s+([一-鿿])/g, '$1$2')                           // 半角括号与汉字间空格
    .replace(/^[\s\n]+|[\s\n]+$/g, '')
}

// 阶段 2：是否为数学题上下文（更宽松：任意 f(x) / 函数 / 数学符号即可）
function looksLikeMath(raw: string): boolean {
  return /(已知|设函数|设\s*f\(|函数|极值|单调|方程|不等式|因式|区间|最小值|最大值|解析|=|∈|≤|≥|≠|±|∞|∑|∫|sin|cos|tan|log|ln|lim|x₁|x₂|x_1|x_2|√|∵|∴|△)/i.test(
    raw,
  ) || /[a-zA-Z]\s*[\(（]\s*[a-zA-Z]\s*[\)）]/.test(raw)   // f(x) 形态
}

// 阶段 3：数学修复（按"安全到激进"顺序，前面的规则不能误伤后面的输入）
function fixMath(s: string): string {
  let x = s

  // 3.0a 物理/化学单位：OCR 把 ² 误识为 2、z、Z、?；把 ³ 误识为 3；° 误识为 o/0
  //   必须先于一切变量修复，避免 "m/s²" 被错改成 "m/sx"
  x = x
      // 物理：m/s² / cm² / m³ / km²
      .replace(/(\d|\b)(s|S|z|Z|2)\s*[zZ]\b/g, '$1s²')                // s2z / sz / sZ → s²
      .replace(/(\d|\b)(m|M)\s*[/÷]\s*s\s*[zZ?]\b/g, '$1m/s²')        // m/sz / m/s?
      .replace(/(\d|\b)(cm|mm|km|dm)\s*[zZ]\b/g, '$1cm²')
      .replace(/(\d|\b)(m|M)\s*[zZ]3\b/g, '$1m³')
      .replace(/(\d|\b)(cm|mm|km|dm)\s*3\b/g, '$1cm³')
      .replace(/(\d|\b)(m|M)\s*3\b/g, '$1m³')
      // 角度：90° → 90°（OCR 经常把 ° 误识为 o / 0 / .）
      .replace(/(\d)\s*°/g, '$1°')
      .replace(/(\d)\s+o\b/g, '$1°')
      .replace(/(\d)\s*\.(\d)\s*°?/g, '$1.$2')
      // 温度：℃ / °C
      .replace(/(\d)\s*[cC]\b(?=\s|$|[，。,.\s])/g, '$1℃')
      // 力的单位：N / kg
      .replace(/(\d|\b)\s*N\b/g, '$1N')
      .replace(/(\d|\b)\s*kg\b/gi, '$1kg')

  // 3.0 把题设开头 OCR 把"设函数"识别成的乱字符 EMER / EMIR / KNER 还原
  x = x.replace(/^[\s\n（(]*(?:[EK]M[A-Z]?R?|EM[A-Z]+R)\b[）)\s]*/i, '设函数 ')

  // 3.1 题目外（题干之外）的"答案残影"标记先去掉：例如 OCR 偶尔会把页面的
  //    "答案"或"Ansa > 5"勾到题干里。先抓出可能区间，到阶段 4 统一处理。
  //    这里只把 "Ans" 后跟随的答案区块标记为 [CUT_ANS] 占位。
  x = x.replace(/\n?\s*(?:[Aa]ns|Ans\.|【答案】|\[答案\]|答\s*案)\s*[：: ]?\s*[^\n]*(?:\n(?![一二三四五六七八九十]?[1-9]?[.．。])[^\n]*)*/g, '\n[CUT_ANS]')

  // 3.2 选项编号 ()0 1 / () 0 1 / （0）（1）/ 01 → （）① ②
  x = x.replace(/[（(]\s*[)）]\s*[0○]\s*1\s*[)）]?/g, '（）① ②')
  x = x.replace(/[（(]\s*0\s*[)）]\s*[（(]?\s*1\s*[)）]?/g, '（）① ②')
  x = x.replace(/[（(]\s*[1①]\s*[)）]\s*[（(]?\s*[2②]\s*[)）]?/g, '① ②')
  x = x.replace(/\)\s*0\s*\n?\s*1\b/g, '）① ②')
  x = x.replace(/\b0\s+1\b/g, '① ②')

  // 3.3 函数参变量 x 误识为 z：f(z) / z ln z / fz / +z
  x = x
    .replace(/\b([fghFGH])\s*[\(（]\s*z\s*[\)）]\b/g, '$1(x)')
    .replace(/\bz\s+ln\s+z\b/gi, 'x ln x')
    .replace(/\bzln\s+z\b/gi, 'x ln x')
    .replace(/\b([fgh])z\b/gi, '$1x')
    .replace(/([+\-*/=,(（])\s*z\b/g, '$1x')

  // 3.4a 变量字符修复（必须先于 ax? 的修复，否则 az? 永远匹配不上）
  //     抓 "字母+z+?" 这种 a 系数情形：OCR 经常把 ax² 识别成 az? / az²
  x = x.replace(/([a-zA-Z])\s*z\s*\?/g, '$1x²')
  // 3.4b 字母后跟 z²（即使没问号也是变量名错）
  x = x.replace(/([a-hA-H])z²/g, '$1x²')

  // 3.5 上标 ²：OCR 把 ² 误识为 ? / 2 / z（变量 ax²）
  x = x
    .replace(/([a-zA-Z])x\s*\?+/g, '$1x²')
    .replace(/([a-zA-Z])x\s*2\s*\??/g, '$1x²')
    .replace(/([a-zA-Z])\?(?=[,，)。;\s]|$)/g, '$1²')

  // 3.6a 列表 "21,22" / "21, 22" → x₁, x₂（不依赖 B/且 前缀），必须放在 3.8 之前
  x = x.replace(/(^|[\s，,(（（])21\s*[,，、]\s*22(?=[\s，,)）)）]|$)/g, '$1x₁, x₂')
  x = x.replace(/(^|[\s，,(（（])22\s*[,，、]\s*21(?=[\s，,)）)）]|$)/g, '$1x₂, x₁')

  // 3.6b 逗号后接 "B21 < z²" / "B71<z²" → ", 且 x₁ < x₂"
  //     （常见于 "极值点 21,22, B21 < z²" 中 21,22 已被前面规则替换成 x₁,x₂）
  x = x.replace(/[,，]\s*B[7z]?[0-9]+\s*(<|＜)\s*z[²?]/gi, ', 且 x₁ $1 x₂')
  // 3.6c "极值点 B[7zZ]?[0-9]+ < z[²?]" → "极值点, 且 x₁ < x₂"
  //     这种场景没有 21,22 列表前缀，但 B[7zZ]N 在数学题中一定是 "x₁/x₂"
  x = x.replace(/点\s*B[7zZ]?[0-9]+\s*(<|＜)\s*z[²?]/gi, '点, 且 x₁ $1 x₂')
  // 3.6d 其他位置的 B[7zZ]?[0-9]+ < z[²?] → , 且 x₁ < x₂
  x = x.replace(/(?<![且并,])\s*B[7zZ]?[0-9]+\s*(<|＜)\s*z[²?]/gi, ', 且 x₁ $1 x₂')

  // 3.6 不等式 + 端点 BZ1 < z² 之类 → 且 x₁ < x₂
  x = x
    .replace(/[且并]\s*B?\s*21\s*<?\s*22/gi, '且 x₁ < x₂')
    .replace(/[且并]\s*B?\s*[z7]1\s*<?\s*[z7]2/gi, '且 x₁ < x₂')
    .replace(/[且并]\s*[xXzZ]1\s*<?\s*[xXzZ]2/g, '且 x₁ < x₂')

  // 3.7 不等式右端 <z² / <z? → < x₂
  x = x.replace(/(<|＜)\s*B?\s*z\s*\?/gi, '$1 x₂')
  x = x.replace(/(<|＜)\s*B?\s*z²/gi, '$1 x₂')

  // 3.9 收尾的 z1 / z2 / B71 / Bz1 / BZ1 等孤立 token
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

  // 3.10 x₁, x₂ 列表前后空格标准化
  x = x.replace(/x₁\s*,\s*x₂/g, 'x₁, x₂')
  x = x.replace(/x₂\s*,\s*x₁/g, 'x₂, x₁')

  // 3.11 集合：a ∈ 及 / ∈ 双 / ∈ Z ） → a ∈ ℝ
  x = x
    .replace(/∈\s*[及双]/g, '∈ℝ')
    .replace(/[（(]\s*[aA]\s*∈\s*[及双]/g, '(a ∈ℝ')
    .replace(/∈\s*R(?![a-zA-Z])/g, '∈ℝ')
    .replace(/∈\s*[zZ](?=[,，)）\s])/g, '∈ℝ')

  // 修剪 ℝ) 多余空格
  x = x.replace(/ℝ\s+[)）]/g, 'ℝ)')

  return x
}

// 阶段 4：去掉题干外的答案残影：Ansa > 5 / 答案: 5 / Ans 5 / > 5 等
// 仅在数学题上下文启用（化学/语文题"答案是 C"是题干一部分，不能截断）
function trimNoise(s: string, mathContext: boolean): string {
  if (!mathContext) {
    // 非数学题：只清理多余空白，绝不截断内容
    return s.replace(/\n{3,}/g, '\n\n').replace(/^[\s\n]+|[\s\n]+$/g, '')
  }
  return s
    // 把 fixMath 标记过的占位去掉
    .replace(/\n?\[CUT_ANS\][^\n]*/g, '')
    .replace(/\[CUT_ANS\]/g, '')
    // 截断"答案/Ans/解答"开始的所有后续行
    .replace(/\n[\s\S]*(?:^|\n)\s*(?:[Aa]ns(?:wer)?\s*[：:.]?|答\s*案\s*[：:.→]?|【答\s*案】|\[\s*答\s*案\s*\])\s*[^\n]*/g, '')
    // 截断孤立的 "> 5" / "= a > 5" 这种明显是答案比较的行
    .replace(/\n\s*[=＞>]+\s*\d.*$/m, '')
    // 多空行压缩
    .replace(/\n{3,}/g, '\n\n')
    .replace(/^[\s\n]+|[\s\n]+$/g, '')
}

// 阶段 5：标点 / 空格微调
function touchUp(s: string): string {
  return s
    .replace(/([一-鿿]),(?=[一-鿿])/g, '$1，')
    .replace(/\+\s*x\s*[（(]/g, '+ x (')
    .replace(/^设函数\s*(?=[a-zA-Z])/i, '设函数 ')
    .replace(/^[\s\n]+|[\s\n]+$/g, '')
}

function postProcess(raw: string): string {
  const text = (raw || '').trim()
  if (!text) return ''
  const clean = cleanBasics(text)
  if (!clean) return ''
  const isMath = looksLikeMath(clean)
  const fixed = isMath ? fixMath(clean) : clean
  const trimmed = trimNoise(fixed, isMath)
  return touchUp(trimmed)
}

/** 浏览器端 OCR 识别图片。返回纯文本（已后处理）+ tesseract 原始文本。 */
export async function localOcr(file: File | Blob): Promise<LocalOcrResult> {
  const worker = await getOcrWorker()
  const { data } = await worker.recognize(file as any)
  const raw = (data.text || '').trim()
  return { text: postProcess(raw), raw, confidence: data.confidence ?? 0 }
}

/** 主动预热：空闲时调用，让用户在第一次截图前就下载好模型。 */
export function warmupOcr(): void {
  if (workerPromise) return
  if (typeof requestIdleCallback !== 'undefined') {
    ;(requestIdleCallback as any)(() => getOcrWorker().catch(() => {}))
  } else {
    setTimeout(() => getOcrWorker().catch(() => {}), 1500)
  }
}
