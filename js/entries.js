// Verbetes importados pelo próprio usuário, guardados SÓ neste navegador
// (IndexedDB). Nenhum texto do livro faz parte do código ou dos dados
// públicos do Daily Vibe. Sem sincronização entre aparelhos.
const DB_NAME = 'daily-vibe';
const STORE = 'entries';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) {
        req.result.createObjectStore(STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    const out = fn(store);
    t.oncomplete = () => { db.close(); resolve(out && out.result !== undefined ? out.result : out); };
    t.onerror = () => { db.close(); reject(t.error); };
  });
}
export async function listEntries() {
  const all = await tx('readonly', (s) => s.getAll());
  return (all || []).sort((a, b) => a.term.localeCompare(b.term));
}
export async function saveEntries(entries) {
  await tx('readwrite', (s) => { for (const e of entries) s.put(e); });
}
export async function clearEntries() {
  await tx('readwrite', (s) => s.clear());
}
export function deleteEntriesDb() {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
}

export function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const lower = {};
  for (const [k, v] of Object.entries(raw)) lower[k.toLowerCase()] = v;
  const term = String(lower.term ?? lower.termo ?? '').trim();
  const definition = String(lower.definition ?? lower.definicao ?? lower['definição'] ?? lower.text ?? lower.texto ?? '').trim();
  if (!term || !definition) return null;
  return {
    id: term.toLowerCase(),
    term,
    partOfSpeech: String(lower.partofspeech ?? lower.classe ?? lower.class ?? '').trim(),
    definition,
    note: String(lower.note ?? lower.nota ?? '').trim(),
  };
}
const dedupe = (list) => [...new Map(list.filter(Boolean).map((e) => [e.id, e])).values()];

export function parseEntriesJson(text) {
  const data = JSON.parse(text);
  const arr = Array.isArray(data) ? data : data.entries;
  if (!Array.isArray(arr)) throw new Error('JSON sem lista de verbetes (esperado um array ou {"entries": [...]}).');
  return dedupe(arr.map(normalizeEntry));
}

// CSV simples com aspas (RFC 4180 o suficiente para exportações comuns).
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  if (rows.length < 2) throw new Error('CSV precisa de cabeçalho e ao menos uma linha.');
  const head = rows[0].map((h) => h.trim().toLowerCase());
  return dedupe(rows.slice(1).map((r) => {
    const obj = {}; head.forEach((h, i) => { obj[h] = r[i] ?? ''; });
    return normalizeEntry(obj);
  }));
}

// TXT: blocos separados por linha "---"; 1ª linha "termo | classe";
// linhas seguintes = definição; linha "nota: ..." inicia a nota.
export function parseEntriesTxt(text) {
  const blocks = text.split(/^\s*---\s*$/m).map((b) => b.trim()).filter(Boolean);
  return dedupe(blocks.map((block) => {
    const lines = block.split(/\r?\n/);
    const [term, partOfSpeech = ''] = lines[0].split('|').map((s) => s.trim());
    const def = [], note = []; let inNote = false;
    for (const line of lines.slice(1)) {
      if (/^\s*nota\s*:/i.test(line)) { inNote = true; note.push(line.replace(/^\s*nota\s*:/i, '').trim()); }
      else (inNote ? note : def).push(line.trim());
    }
    return normalizeEntry({ term, partOfSpeech, definition: def.join(' ').trim(), note: note.join(' ').trim() });
  }));
}

/**
 * Importação do PDF no próprio navegador (pdf.js via CDN). Melhor esforço:
 * o parser foi calibrado pela ESTRUTURA tipográfica do livro (termo em corpo
 * maior, definição no corpo principal, nota/etimologia em corpo menor), mas
 * PDFs variam — por isso a UI mostra prévia/contagem e pede confirmação
 * antes de salvar. O arquivo nunca sai do aparelho.
 */
export async function parseEntriesPdf(arrayBuffer, onProgress = () => {}) {
  const pdfjs = await loadPdfJs();
  const pdf = await pdfjs.getDocument({ data: arrayBuffer }).promise;
  const lines = []; // {text, size, x, page}
  for (let p = 1; p <= pdf.numPages; p++) {
    onProgress(p, pdf.numPages);
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const byY = new Map();
    for (const item of content.items) {
      if (!item.str || !item.str.trim()) continue;
      const size = Math.hypot(item.transform[2], item.transform[3]) ||
                   Math.abs(item.transform[3]) || item.height || 0;
      const y = Math.round(item.transform[5]);
      const key = [...byY.keys()].find((k) => Math.abs(k - y) <= 2) ?? y;
      if (!byY.has(key)) byY.set(key, []);
      byY.get(key).push({ text: item.str, size, x: item.transform[4] });
    }
    const pageLines = [...byY.entries()].sort((a, b) => b[0] - a[0]).map(([, items]) => {
      items.sort((a, b) => a.x - b.x);
      return {
        text: items.map((i) => i.text).join(' ').replace(/\s+/g, ' ').trim(),
        size: Math.max(...items.map((i) => i.size)),
        x: Math.min(...items.map((i) => i.x)),
        page: p,
      };
    }).filter((l) => l.text);
    lines.push(...pageLines);
  }
  return entriesFromLines(lines);
}

export function entriesFromLines(lines) {
  if (!lines.length) return [];
  // Corpo principal = tamanho mais frequente (definições).
  const freq = new Map();
  for (const l of lines) { const k = Math.round(l.size * 2) / 2; freq.set(k, (freq.get(k) || 0) + 1); }
  const bodySize = [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];
  // Margem esquerda = x mais frequente das linhas de corpo/título. No livro,
  // título fica na margem, definição é indentada e nota tem indentação menor;
  // subtítulos de capítulo e legendas são centrados (x bem maior).
  const xFreq = new Map();
  for (const l of lines) {
    if (typeof l.x !== 'number' || l.size < bodySize * 0.9) continue;
    const k = Math.round(l.x); xFreq.set(k, (xFreq.get(k) || 0) + 1);
  }
  const leftMargin = xFreq.size ? [...xFreq.entries()].sort((a, b) => b[1] - a[1])[0][0] : null;
  const atMargin = (l, tol) => leftMargin === null || typeof l.x !== 'number' || l.x <= leftMargin + tol;
  const CLASS_START = /^(?:n|v|adj|adv|prep|conj|pron|interj)\s*\.(?:\s+(?:intr|tr|pl|sing|masc|fem)\s*\.)?\s/;
  const isBody = (l) => l.size >= bodySize * 0.9 && l.size <= bodySize * 1.04;
  const isNote = (l) => l.size <= bodySize * 0.85;
  const isTermSize = (l) => l.size >= bodySize * 1.04 && l.size <= bodySize * 1.3;
  // Título de verbete: corpo de título, na margem, curto, e a linha seguinte
  // é a definição começando pela classe gramatical ("n. ...", "adj. ...").
  // Isso aceita termos com maiúscula, número ou ligadura perdida no início
  // ("1202", "Eigenschauung", "\u0000tzcarraldo") e rejeita subtítulos de
  // capítulo centrados, que antes fundiam o ensaio no verbete anterior.
  const isTerm = (l, next) =>
    isTermSize(l) && atMargin(l, 8) &&
    l.text.split(/\s+/).length <= 5 && !/[.!?:;]$/.test(l.text) &&
    /^[A-Za-zÀ-ÿ0-9\u0000]/.test(l.text) &&
    !!next && isBody(next) && CLASS_START.test(next.text);
  // Qualquer cabeçalho (capítulo/parte/apêndices em corpo maior, ou linha em
  // corpo de título que não é verbete: subtítulo, "INDEX" etc.) encerra o
  // verbete corrente e abre uma região ignorada até o próximo verbete —
  // ensaios de capítulo e matéria final não vazam para definição/nota.
  const isHeading = (l, next) => l.size > bodySize * 1.3 || (isTermSize(l) && !isTerm(l, next));
  const structural = lines.some((l, i) => isTerm(l, lines[i + 1]));
  const entries = []; let cur = null; let skipping = false;
  const flush = () => { if (cur) entries.push(cur); cur = null; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (structural && isTerm(line, lines[i + 1])) {
      flush(); skipping = false;
      cur = { term: line.text, partOfSpeech: '', def: [], note: [] };
    } else if (structural && isHeading(line, lines[i + 1])) {
      flush(); skipping = true;
    } else if (!structural && isTermSize(line) &&
               line.text.split(/\s+/).length <= 4 && !/[.!?:;]$/.test(line.text) &&
               /^[a-zà-ÿ]/.test(line.text)) {
      // Layout desconhecido (nenhum verbete estrutural): heurística antiga.
      flush();
      cur = { term: line.text, partOfSpeech: '', def: [], note: [] };
    } else if (cur && !skipping && isBody(line)) {
      // Definição é indentada; parágrafo de ensaio na margem encerra o verbete.
      if (leftMargin === null || typeof line.x !== 'number' || line.x >= leftMargin + 8) {
        cur.def.push(line.text);
      } else { flush(); skipping = true; }
    } else if (cur && !skipping && isNote(line) && cur.def.length) {
      // Nota tem indentação própria; legendas de figura ("Fig. 4. ..."),
      // números de parte e índice ficam fora.
      if (!/^Fig\.\s*\d+\./.test(line.text) &&
          (leftMargin === null || typeof line.x !== 'number' ||
           (line.x >= leftMargin + 8 && line.x <= leftMargin + 32))) {
        cur.note.push(line.text);
      }
    }
  }
  flush();
  const tidy = (t) => t.replace(/\s+/g, ' ').replace(/\s+([.,;:!?%”’\])])/g, '$1').trim();
  // Hífen no fim da linha (composto ou sílaba de pronúncia) junta sem espaço.
  const joinLines = (arr) => arr.reduce((acc, line) => {
    if (!acc) return line;
    return /[A-Za-zÀ-ÿ]-$/.test(acc) && /^[a-zà-ÿ]/.test(line) ? acc + line : `${acc} ${line}`;
  }, '');
  const CLASS_RE = /^((?:n|v|adj|adv|prep|conj|pron|interj)\.(?:\s+(?:intr|tr|pl|sing|masc|fem)\.)?)\s+/;
  return dedupe(entries.map((e) => {
    let definition = tidy(joinLines(e.def));
    let partOfSpeech = '';
    const m = definition.match(CLASS_RE);
    if (m) { partOfSpeech = m[1]; definition = definition.slice(m[0].length); }
    return normalizeEntry({
      term: repairLigatures(tidy(e.term)), partOfSpeech,
      definition: repairLigatures(definition),
      note: repairLigatures(tidy(joinLines(e.note))),
    });
  }).filter((e) => e && e.definition.length >= 20));
}

let pdfJsPromise = null;
function loadPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      script.onload = () => {
        const lib = window.pdfjsLib;
        if (!lib) { reject(new Error('pdf.js carregou sem expor a biblioteca.')); return; }
        lib.GlobalWorkerOptions.workerSrc =
          'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        resolve(lib);
      };
      script.onerror = () => reject(new Error('Não foi possível carregar o pdf.js (sem internet?). A importação de PDF precisa de rede para a biblioteca; JSON/CSV/TXT funcionam offline.'));
      document.head.appendChild(script);
    });
  }
  return pdfJsPromise;
}

// --- Reparo de ligaduras perdidas na camada de texto do PDF ---
// O PDF do livro perde ligaduras tipográficas (ff/fi/fl/ffi/ffl) ao extrair
// texto. No pdf.js a ligadura vira um caractere nulo dentro da palavra:
// "di\u0000erent" por "different", "\u0000rst" por "first", "o\u0000" por
// "off". Em outros extratores ela some deixando espaço ou nada: "di erent",
// "e orts", "ashy" por "flashy". O reparo é VALIDADO contra a lista de
// palavras abaixo: só substitui/junta/completa quando o resultado é uma
// palavra conhecida da lista (e, no caso do fragmento solto, ele sozinho não
// é uma palavra comum). Nada é parafraseado; fora da lista, o texto importado
// permanece exatamente como veio. O nulo é tratado PRIMEIRO: sem isso, os
// fragmentos vizinhos ("con" de "con\u0000dence") eram "completados" para
// palavras erradas ("coffin\u0000dence").
const LIGATURE_WORDS = new Set((
  'different difference difficult difficulty diffuse diffident off offer offers offered offering ' +
  'effort efforts effective effectively effect effects affect affection affectionate afflict affluent afford ' +
  'affair affairs affirm affix affliction affluence affable affray affront affright affix affixed ' +
  'office officer official officially offline offset offspring offhand offend offense offensive ' +
  'suffer suffering sufficient suffocate suffuse suffix suffrage ' +
  'coffee coffin coffers coffer raffle raffish waffle waffles muffle muffled muffler ' +
  'shuffle shuffled scuffle scuffled ruffle ruffled truffle truffles duffle duffel ' +
  'buffer buffered buffet buffoon bluff bluffing cliff cliffs clifftop stiff stiffen stiffly ' +
  'sniff sniffing sniffle whiff whiffle griffin griffins staff staffs stuff stuffing stuffed ' +
  'puff puffing puffy fluffy fluff fluffed huff huffy huffing chuff chuffed ' +
  'flash flashy flashed flashing flame flames flaming flammable flamingo flare flared flaring ' +
  'flat flatten flattened flatter flattered flattery flattish flaw flawed flawless flax flaxen ' +
  'flee fleece fleeting flesh fleshy flex flexible flexed flick flicker flickering flickered ' +
  'flight flights flimsy flinch flinched fling flinging flint flinty flip flipped flipper ' +
  'flirt flirted flirting flit flitted flitting float floated floating flock flocked flocking ' +
  'flood flooded flooding floor floored flooring flop flopped floppy flora floral florid ' +
  'flour flourish flourished flourishing flow flowed flowing flower flowers flowering flown ' +
  'fluent fluently fluff fluid fluids fluke fluky flume flung flunk flunked fluor ' +
  'flush flushed flushing fluster flustered flute fluted flutter fluttered fluttering fly flying ' +
  'afflict afflicted afflicting affliction conflict conflicted conflicting inflict inflicted inflicting ' +
  'reflect reflected reflecting reflection reflective deflect deflected deflecting deflection ' +
  'inflect inflected inflecting afflux reflux influx efflux effluent effluence ' +
  'affine affines affine affix affixes suffix suffixes prefix prefixes affixed suffixed prefixed ' +
  'difficulties diffidence diffidently diffusely diffusion diffusive ' +
  'efface effaced effacing effacement effeminate effervesce effervescent effete efficacious ' +
  'efficacy efficient efficiently effigy effigies effloresce efflorescence effluent effluvium ' +
  'effortless effortlessly effrontery effulgence effulgent effuse effused effusion effusive effusively ' +
  'affability affable affably affianced affiance affidavit affidavits affiliate affiliated affiliation ' +
  'affinity affinities affirmation affirmative affirmatively affixation afflatus afflictive affluently ' +
  'baffle baffled baffling bafflement baffles chaff chaffed chaffing chaffinch chaffinches ' +
  'daffodil daffodils daffy daffier daft dafter daftest daftly daftness ' +
  'gaff gaffe gaffed gaffer gaffers gaffing gaffs giraffe giraffes giraffid ' +
  'chaff chaffs chaffy chaffier chaffiest ' +
  'file filed filing files fill filled filler filling fillip fillips film filmed filming films ' +
  'filter filtered filtering filters filth filthy filthier filthiest filthily filthiness ' +
  'final finally finale finales finalist finalists finalize finalized finalizes finalizing ' +
  'finance financed finances financial financially financier financiers financing ' +
  'find finder finders finding findings finds fine fined fineness finer finest finery fines ' +
  'finger fingered fingering fingers fingertip fingertips finial finials finicky fining finis finish ' +
  'finished finisher finishers finishes finishing finite finitely finiteness finitude finland finnish ' +
  'fiord fiords fir fire fired firefly fireflies firelight fireman firemen fireplace fireplaces ' +
  'fires fireside firesides firestorm firestorms firewood firework fireworks firing firm firmed ' +
  'firmer firmest firmly firmness firms first firstly firstborn firsthand firstling firstlings ' +
  'fiscal fiscally fish fished fisher fisherman fishermen fishery fishes fishhook fishhooks ' +
  'fishing fishnet fishnets fishpond fishponds fishwife fishwives fishy fissile fission fissions ' +
  'fissure fissured fissures fist fisted fistful fistfuls fisticuffs fists fit fitful fitfully ' +
  'fitfulness fitment fitments fitness fits fitted fitter fittest fitting fittings ' +
  'five fiver fivers fives fix fixable fixate fixated fixates fixating fixation fixations ' +
  'fixed fixedly fixedness fixer fixers fixes fixity fixture fixtures fizz fizzed fizzes fizzing fizzle fizzled fizzles fizzling fizzy ' +
  'affirm affirmed affirming affirms affirmation affirmations affirmer affirmers ' +
  'saffron saffrons saffrony scaffold scaffolding scaffolds scaffolder scaffolders ' +
  'waffle waffled waffler wafflers waffles waffling ' +
  'stiff stiffed stiffen stiffened stiffener stiffeners stiffening stiffens stiffer stiffest stiffly stiffness ' +
  'cliff cliffhanger cliffhangers cliffs cliffside cliffsides ' +
  'sniff sniffed sniffer sniffers sniffing sniffs sniffy ' +
  'whiff whiffed whiffing whiffs whiffle whiffled whiffler whifflers whiffles whiffling ' +
  'griffin griffins griffon griffons ' +
  'stuff stuffs stuffed stuffer stuffers stuffing stuffings stuffy stuffier stuffiest stuffily stuffiness ' +
  'puff puffs puffed puffer puffers puffier puffiest puffily puffiness puffing puffy ' +
  'fluffy fluffier fluffiest fluffily fluffiness fluffs fluffed fluffing ' +
  'huff huffs huffed huffer huffers huffier huffiest huffily huffiness huffing huffy ' +
  'chuff chuffs chuffed chuffing chuffy chuffier chuffiest ' +
  'scruff scruffs scruffed scruffier scruffiest scruffily scruffiness scruffing scruffy ' +
  'bluff bluffs bluffed bluffer bluffers bluffest bluffing bluffly bluffness ' +
  'duff duffs duffed duffer duffers duffing duffle duffles duffel duffels ' +
  'muff muffs muffed muffin muffins muffing muffle muffled muffler mufflers muffles muffling ' +
  'ruff ruffs ruffed ruffian ruffians ruffle ruffled ruffler rufflers ruffles ruffling ' +
  'scuff scuffs scuffed scuffing scuffle scuffled scuffler scufflers scuffles scuffling ' +
  'shuffle shuffled shuffler shufflers shuffles shuffling ' +
  'truffle truffles truffled truffle truffling ' +
  'waff waffs waffed ' +
  'afflict afflicts afflicted afflicting affliction afflictions afflictive ' +
  'conflict conflicts conflicted conflicting confliction ' +
  'inflict inflicts inflicted inflicting infliction inflictions ' +
  'reflect reflects reflected reflecting reflection reflections reflective reflectively reflectiveness reflector reflectors ' +
  'deflect deflects deflected deflecting deflection deflections deflector deflectors ' +
  'inflect inflects inflected inflecting inflection inflections inflective ' +
  'efface effaces effaced effacing effacement effacements ' +
  'effeminate effeminately effeminateness effeminacy ' +
  'effervesce effervesced effervescence effervescences effervescent effervescently effervesces effervescing ' +
  'effete effetely effeteness ' +
  'efficacious efficaciously efficaciousness efficacy efficacies ' +
  'efficient efficiently efficiencies efficiency ' +
  'effigy effigies ' +
  'effloresce effloresced efflorescence efflorescences efflorescent effloresces efflorescing ' +
  'effluent effluents effluence effluences ' +
  'effluvium effluvia ' +
  'effort efforts effortless effortlessly effortlessness ' +
  'effrontery effronteries ' +
  'effulgence effulgences effulgent effulgently ' +
  'effuse effuses effused effusing effusion effusions effusive effusively effusiveness ' +
  'different differently differences differentiate differentiated differentiates differentiating differentiation differentiations ' +
  'difficult difficulties difficultly ' +
  'diffidence diffidences diffident diffidently ' +
  'diffuse diffuses diffused diffusely diffuseness diffuser diffusers diffuses diffusing diffusion diffusions diffusive diffusively diffusiveness ' +
  'office offices officer officers official officials officially officialdom officialese officialism officialize officialized officializes officializing ' +
  'offline offload offloaded offloading offloads ' +
  'offset offsets offsetting ' +
  'offspring offsprings ' +
  'offhand offhanded offhandedly offhandedness ' +
  'offend offends offended offender offenders offending ' +
  'offense offenses offensive offensively offensiveness offensives ' +
  'suffer suffers suffered sufferer sufferers suffering sufferings ' +
  'sufficient sufficiently sufficiency sufficiencies ' +
  'suffocate suffocates suffocated suffocating suffocation suffocations ' +
  'suffuse suffuses suffused suffusing suffusion suffusions ' +
  'suffix suffixes suffixed suffixing ' +
  'suffrage suffrages suffragette suffragettes suffragist suffragists ' +
  'coffee coffees coffeehouse coffeehouses coffeepot coffeepots coffeeshop coffeeshops ' +
  'coffin coffins coffined coffining ' +
  'coffer coffers coffered coffering ' +
  'raffle raffles raffled raffler rafflers raffling ' +
  'raffish raffishly raffishness ' +
  'waffle waffles waffled waffler wafflers waffling ' +
  'muffle muffles muffled muffler mufflers muffling ' +
  'shuffle shuffles shuffled shuffler shufflers shuffling ' +
  'scuffle scuffles scuffled scuffler scufflers scuffling ' +
  'ruffle ruffles ruffled ruffler rufflers ruffling ' +
  'truffle truffles truffled truffling ' +
  'duffle duffles duffel duffels ' +
  'buffer buffers buffered buffering ' +
  'buffet buffets buffeted buffeting ' +
  'buffoon buffoons buffoonery buffooneries buffoonish buffoonishly ' +
  'bluff bluffs bluffed bluffer bluffers bluffest bluffing bluffly bluffness ' +
  'cliff cliffs cliffhanger cliffhangers cliffside cliffsides ' +
  'stiff stiffs stiffed stiffen stiffened stiffener stiffeners stiffening stiffens stiffer stiffest stiffly stiffness ' +
  'sniff sniffs sniffed sniffer sniffers sniffing sniffle sniffles sniffled sniffing sniffly sniffy ' +
  'whiff whiffs whiffed whiffing whiffle whiffles whiffled whiffler whifflers whiffling ' +
  'griffin griffins griffon griffons ' +
  'staff staffs staffed staffer staffers staffing ' +
  'stuff stuffs stuffed stuffer stuffers stuffing stuffings stuffy stuffier stuffiest stuffily stuffiness ' +
  'puff puffs puffed puffer puffers puffier puffiest puffily puffiness puffing puffy ' +
  'fluffy fluffier fluffiest fluffily fluffiness fluffs fluffed fluffing ' +
  'huff huffs huffed huffer huffers huffier huffiest huffily huffiness huffing huffy ' +
  'chuff chuffs chuffed chuffing chuffy chuffier chuffiest ' +
  // Palavras comuns com fi/fl/ff e termos cunhados do próprio livro, para o
  // reparo do caractere nulo (ligadura sem ToUnicode) também validar.
  'flag flagpole flags flagging flagged flailing flair flamboyant flap flapping flashes flashover ' +
  'flavor flavors flaws fibers fiction fidgety fleeing field fields fiery fleshed fleshing fifty ' +
  'fight fighting figurative figure figured figures flickers fliers flips flirtation fills filmmaker ' +
  'fin finches floorboards flourishes flows firsts fis fluidity fluidly fluorescence fluorescent flywheel ' +
  'eiffel indifference afloat affords artificial artificially benefit benefits buffed butterfly campfire ' +
  'circumflex conflated confidants confide confidence confident confine confining confirmation confirmed ' +
  'cuff defied definable define defined defines defining definition definitions definitively différence ' +
  'fortified graffitied gratification hyperdefinition inflation infinite infinitely infinitesimal infinity ' +
  'indefinitely indifferent ineffective justifications misfits mortified mystified oversimplification ' +
  'personification personified profits reflexively refilled redefined redefining riff riffle rifling ' +
  'sacrifice sacrificed scientific selfie selfless significance specific traffic trifling unfilled ' +
  'unfinished undefined unfalsifiable fitching flichtish fitzcarraldo affogatia offtides sayfish typifice'
).split(/\s+/));
// Fragmentos que, sozinhos, TAMBÉM são palavras comuns: nunca completar
// automaticamente (ex.: "ashy" pode ser flashy sem "fl", mas também é palavra).
const AMBIGUOUS_FRAGMENTS = new Set(['ashy','of','off','if','in','is','it','a','an','or','on','at','to','e','o','i','ame','ames','amey','ow','ows','owing','own','owns','owned','owner','owners','ownership','owning','ight','ights','ighten','ightened','ightening','ightens','ighter','ightest','ightly','ightness','ightning','ightnings','ightweight','ightweights','ightyear','ightyears']);
const FRAGMENT_TO_WORD = (() => {
  const map = new Map();
  for (const word of LIGATURE_WORDS) {
    for (const lig of ['ffi', 'ffl', 'ff', 'fi', 'fl']) {
      let i = word.indexOf(lig);
      while (i !== -1) {
        const frag = word.slice(0, i) + word.slice(i + lig.length);
        if (frag.length >= 3 && !LIGATURE_WORDS.has(frag) && !AMBIGUOUS_FRAGMENTS.has(frag)) {
          if (!map.has(frag)) map.set(frag, word);
          else if (map.get(frag) !== word) map.set(frag, null); // ambíguo: não reparar
        }
        i = word.indexOf(lig, i + 1);
      }
    }
  }
  // Fragmento inicial perdido é o caso mais arriscado; só os validados acima.
  return map;
})();
export function repairLigatures(text) {
  if (!text) return text;
  // 0) Ligadura como caractere nulo: "di\u0000erent" -> "different",
  // "\u0000tzcarraldo" -> "fitzcarraldo". Só substitui quando exatamente uma
  // ligadura produz palavra da lista; ambíguo ou desconhecido fica como veio.
  let out = text.replace(/[A-Za-zÀ-ÿ]*\u0000[A-Za-zÀ-ÿ]*/g, (token) => {
    const valid = ['ffi', 'ffl', 'ff', 'fi', 'fl'].filter(
      (lig) => LIGATURE_WORDS.has(token.replace('\u0000', lig).toLowerCase()));
    if (valid.length !== 1) return token;
    const lig = token === token.toUpperCase() ? valid[0].toUpperCase() : valid[0];
    return token.replace('\u0000', lig);
  });
  // 1) Junção com espaço: "di erent" -> "different" (validado na lista).
  // Varredura por tokens para não deixar um par vizinho "roubar" o fragmento.
  for (let pass = 0; pass < 3; pass++) {
    const tokens = out.split(/(\s+)/);
    let changed = false;
    for (let i = 0; i + 2 < tokens.length; i += 2) {
      const a = tokens[i], sep = tokens[i + 1], b = tokens[i + 2];
      if (a.includes('\u0000') || b.includes('\u0000')) continue;
      const ma = a.match(/^([^A-Za-z]*)([A-Za-z]{1,12})$/);
      const mb = b.match(/^([a-z]{2,14})([^A-Za-z]*)$/);
      if (sep !== ' ' || !ma || !mb) continue;
      for (const lig of ['ffi', 'ffl', 'ff', 'fi', 'fl']) {
        const joined = (ma[2] + lig + mb[1]).toLowerCase();
        if (LIGATURE_WORDS.has(joined)) {
          tokens[i] = ma[1] + (/^[A-Z]/.test(ma[2]) ? joined[0].toUpperCase() + joined.slice(1) : joined) + mb[2];
          tokens[i + 1] = ''; tokens[i + 2] = ''; changed = true; break;
        }
      }
    }
    out = tokens.join('');
    if (!changed) break;
  }
  // 2) Ligadura sumiu sem deixar espaço: "erent" -> "different" só quando o
  // fragmento não é palavra comum e o mapeamento é inequívoco.
  out = out.replace(/\b([A-Za-z]{3,16})\b/g, (whole, _g, offset, str) => {
    // Fragmento colado num nulo não resolvido não é fragmento solto: não mexer.
    if (str[offset - 1] === '\u0000' || str[offset + whole.length] === '\u0000') return whole;
    const lower = whole.toLowerCase();
    if (LIGATURE_WORDS.has(lower) || AMBIGUOUS_FRAGMENTS.has(lower)) return whole;
    const fixed = FRAGMENT_TO_WORD.get(lower);
    if (!fixed) return whole;
    return /^[A-Z]/.test(whole) ? fixed[0].toUpperCase() + fixed.slice(1) : fixed;
  });
  return out;
}
