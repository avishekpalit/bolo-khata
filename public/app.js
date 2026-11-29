/* Bolo Khata, browser side.

   This file only does what has to happen inside the browser:
   listen through the mic, show things on screen and speak the replies.
   Understanding the sentence happens in Python (app/parser.py), through /api/understand.

   The conversation is a small state machine. state.mode says what we are waiting for:
     idle           - a fresh command
     awaitAmount    - we asked "Kitne rupaye?"
     awaitCustomer  - we asked "Kiske khaate mein?"
     awaitChoice    - we asked "Sunita Verma ya Sunita Yadav?"
     awaitNew       - we asked "Naya grahak Suresh banaun?"
     awaitYes       - we read the entry back and asked "Sahi hai?"
     awaitRest      - we only heard a name, so we asked "Ramesh, boliye?"
     confirmWindow  - entry read back, 3 seconds to say "nahi" before it saves
*/
(() => {
  'use strict';

  const CONFIRM_MS = 3000;   // time the owner gets to say "nahi"
  const BIG_AMOUNT = 5000;   // above this we always ask "Sahi hai?"

  const $ = (id) => document.getElementById(id);
  const el = {
    mic: $('mic'), flash: $('flash'), status: $('status'), heard: $('heard'),
    replyBox: $('replyBox'), reply: $('reply'), gloss: $('gloss'),
    confirmBar: $('confirmBar'), countdown: $('countdown'), cancelBtn: $('cancelBtn'),
    typeForm: $('typeForm'), typeInput: $('typeInput'), typeToggle: $('typeToggle'),
    entries: $('entries'), customers: $('customers'), tips: $('tips'),
    lang: $('lang'), banner: $('banner'), resetBtn: $('resetBtn')
  };
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  const state = {
    customers: [], entries: [],
    mode: 'idle', pending: null, lastQuestion: null,
    fails: 0, retries: 0,
    recog: null, speaking: false, speakId: 0,
    confirmTimer: null, lastSavedAt: 0
  };

  // ---------- What the app says ----------
  // hi: spoken in Hindi mode. en: shown on screen and spoken in English mode. gloss: English meaning.
  const rs = (n) => Number(n).toLocaleString('en-IN');
  const nameHi = (c) => c.hi || c.name;

  // Hindi voices can misread digits ("7000" came out as "1,000"), so in Hindi mode
  // we speak numbers as Hindi words: 7000 -> "सात हज़ार", 1100 -> "एक हज़ार एक सौ".
  const HI_NUM = ('शून्य एक दो तीन चार पाँच छह सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह सोलह सत्रह अठारह उन्नीस ' +
    'बीस इक्कीस बाईस तेईस चौबीस पच्चीस छब्बीस सत्ताईस अट्ठाईस उनतीस तीस इकतीस बत्तीस तैंतीस चौंतीस पैंतीस छत्तीस ' +
    'सैंतीस अड़तीस उनतालीस चालीस इकतालीस बयालीस तैंतालीस चवालीस पैंतालीस छियालीस सैंतालीस अड़तालीस उनचास पचास ' +
    'इक्यावन बावन तिरेपन चौवन पचपन छप्पन सत्तावन अट्ठावन उनसठ साठ इकसठ बासठ तिरेसठ चौंसठ पैंसठ छियासठ सड़सठ ' +
    'अड़सठ उनहत्तर सत्तर इकहत्तर बहत्तर तिहत्तर चौहत्तर पचहत्तर छिहत्तर सतहत्तर अठहत्तर उन्यासी अस्सी इक्यासी बयासी ' +
    'तिरासी चौरासी पचासी छियासी सत्तासी अट्ठासी नवासी नब्बे इक्यानवे बानवे तिरानवे चौरानवे पचानवे छियानवे सत्तानवे ' +
    'अट्ठानवे निन्यानवे').split(' ');

  function hn(value) {
    let n = Math.round(Number(value));
    if (n < 0) return 'माइनस ' + hn(-n);
    if (n < 100) return HI_NUM[n];
    const parts = [];
    const crore = Math.floor(n / 1e7); n %= 1e7;
    const lakh = Math.floor(n / 1e5); n %= 1e5;
    const thousand = Math.floor(n / 1000); n %= 1000;
    const hundred = Math.floor(n / 100); n %= 100;
    if (crore) parts.push(hn(crore) + ' करोड़');
    if (lakh) parts.push(HI_NUM[lakh] + ' लाख');
    if (thousand) parts.push(HI_NUM[thousand] + ' हज़ार');
    if (hundred) parts.push(HI_NUM[hundred] + ' सौ');
    if (n) parts.push(HI_NUM[n]);
    return parts.join(' ');
  }
  const SAY = {
    credit: (c, a, b) => ({
      hi: `${nameHi(c)} के खाते में ${hn(a)} रुपये जोड़े। कुल बाकी ${hn(b)} रुपये।`,
      en: `${c.name} ke khaate mein ₹${rs(a)} jode. Kul baaki ₹${rs(b)}.`,
      gloss: `Added ₹${rs(a)} to ${c.name}. Total due ₹${rs(b)}.`
    }),
    payment: (c, a, b) => ({
      hi: `${nameHi(c)} से ${hn(a)} रुपये मिले। बाकी ${hn(b)} रुपये।`,
      en: `${c.name} se ₹${rs(a)} mile. Baaki ₹${rs(b)}.`,
      gloss: `Received ₹${rs(a)} from ${c.name}. ₹${rs(b)} left.`
    }),
    balance: (c) => ({
      hi: `${nameHi(c)} का ${hn(c.balance)} रुपये बाकी है।`,
      en: `${c.name} ka ₹${rs(c.balance)} baaki hai.`,
      gloss: `${c.name} owes ₹${rs(c.balance)}.`
    }),
    today: (sum, n) => ({
      hi: `आज ${hn(sum)} रुपये उधार गया, ${hn(n)} एंट्री।`,
      en: `Aaj ₹${rs(sum)} udhaar gaya, ${n} entry.`,
      gloss: `₹${rs(sum)} given on credit today, in ${n} entries.`
    }),
    top: (list) => list.length ? {
      hi: 'सबसे ज़्यादा बाकी: ' + list.map((c) => `${nameHi(c)} ${hn(c.balance)} रुपये`).join(', '),
      en: 'Sabse zyada baaki: ' + list.map((c) => `${c.name} ₹${rs(c.balance)}`).join(', '),
      gloss: 'Who owes the most.'
    } : { hi: 'किसी का कुछ बाकी नहीं है।', en: 'Kisi ka kuch baaki nahi hai.', gloss: 'Nobody owes anything.' },
    undone: (e) => ({
      hi: `पिछली एंट्री हटा दी: ${e.name}, ${hn(e.amount)} रुपये।`,
      en: `Pichli entry hata di: ${e.name}, ₹${rs(e.amount)}.`,
      gloss: 'Removed the last entry.'
    }),
    nothingToUndo: () => ({ hi: 'हटाने के लिए कुछ नहीं है।', en: 'Hatane ke liye kuch nahi hai.', gloss: 'Nothing to remove.' }),
    notHeard: () => ({ hi: 'आवाज़ साफ़ नहीं आई, फिर से बोलिए।', en: 'Awaaz saaf nahi aayi, phir se boliye.', gloss: "Couldn't hear clearly, please say it again." }),
    notUnderstood: () => ({ hi: 'समझ नहीं आया। ऐसे बोलिए: रमेश, ढाई सौ, उधार।', en: 'Samajh nahi aaya. Aise boliye: Ramesh, dhai sau, udhaar.', gloss: "Didn't understand. Try: Ramesh, 250, on credit." }),
    askAmount: () => ({ hi: 'कितने रुपये?', en: 'Kitne rupaye?', gloss: 'How many rupees?' }),
    askCustomer: () => ({ hi: 'किसके खाते में?', en: 'Kiske khaate mein?', gloss: 'Whose account?' }),
    askWhich: (cs) => ({ hi: cs.map(nameHi).join(' या ') + '?', en: cs.map((c) => c.name).join(' ya ') + '?', gloss: 'Which one?' }),
    askNew: (n) => ({ hi: `नया ग्राहक ${n.raw} बनाऊँ?`, en: `Naya grahak ${n.name} banaun?`, gloss: `Add ${n.name} as a new customer?` }),
    askYes: (p) => {
      const credit = p.intent === 'CREDIT';
      return {
        hi: `${nameHi(p.customer)}, ${hn(p.amount)} रुपये, ${credit ? 'उधार' : 'जमा'}। सही है?`,
        en: `${p.customer.name}, ₹${rs(p.amount)}, ${credit ? 'udhaar' : 'jama'}. Sahi hai?`,
        gloss: `${p.customer.name}, ₹${rs(p.amount)}, ${credit ? 'on credit' : 'payment'}. Is that right?`
      };
    },
    goOn: (said) => ({ hi: `${said}, बोलिए?`, en: `${said}, boliye?`, gloss: 'Go on: how much, and udhaar or jama?' }),
    cancelled: () => ({ hi: 'ठीक है, रद्द किया।', en: 'Theek hai, radd kiya.', gloss: 'Okay, cancelled.' }),
    typeInstead: () => ({ hi: 'आवाज़ नहीं पकड़ पाया। नीचे लिख भी सकते हैं।', en: 'Awaaz nahi pakad paya. Neeche likh bhi sakte hain.', gloss: "Couldn't catch that. You can also type below." }),
    serverDown: () => ({ hi: 'सर्वर से जुड़ नहीं पाया।', en: 'Server se jud nahi paya.', gloss: 'Could not reach the server.' })
  };

  // ---------- Talking to the Python server ----------
  async function api(path, body) {
    const options = body === undefined ? {} : {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    };
    const res = await fetch(path, options);
    if (!res.ok) throw new Error(await res.text() || res.statusText);
    return res.json();
  }

  async function refresh() {
    const s = await api('/api/state');
    state.customers = s.customers;
    state.entries = s.entries;
    renderEntries();
    renderCustomers();
  }

  // ---------- Speaking ----------
  const isHindi = () => el.lang.value === 'hi-IN';

  function pickVoice(lang) {
    const voices = speechSynthesis.getVoices();
    return voices.find((v) => v.lang === lang) || voices.find((v) => v.lang.startsWith(lang.slice(0, 2))) || null;
  }

  // Show a reply on screen, speak it, then run `then` (usually: listen for the answer).
  function say(msg, then) {
    el.replyBox.hidden = false;
    el.reply.textContent = msg.en;
    el.gloss.textContent = msg.gloss;
    speak(isHindi() ? msg.hi : msg.en, then);
  }

  function speak(text, then) {
    const id = ++state.speakId;
    const done = () => {
      if (id !== state.speakId) return;      // the owner interrupted, so don't carry on
      state.speaking = false;
      setMic('idle');
      if (then) then();
    };
    if (!('speechSynthesis' in window)) { setTimeout(done, 400); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = el.lang.value;
    const voice = pickVoice(u.lang);
    if (voice) u.voice = voice;
    let finished = false;
    const finish = () => { if (!finished) { finished = true; clearTimeout(guard); done(); } };
    u.onend = finish;
    u.onerror = finish;
    const guard = setTimeout(finish, 2000 + text.length * 90);   // some browsers forget to fire onend
    state.speaking = true;
    setMic('speaking');
    speechSynthesis.speak(u);
  }

  function stopSpeaking() {
    state.speakId++;
    state.speaking = false;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  // ---------- Listening ----------
  const SILENCE_MS = 1500;   // stop listening after this much quiet, not at the first tiny pause

  function listen(timeoutMs = 10000) {
    if (!Recognition) { showTyping(); return; }
    stopListening();
    const r = new Recognition();
    r.lang = el.lang.value;
    r.interimResults = true;     // show words as they are heard
    r.maxAlternatives = 3;       // Python picks the guess that makes the most sense
    r.continuous = true;         // keep listening through short pauses ("Ramesh bhaiya … dhai sau")
    let finalTexts = null;
    let interimText = '';        // what we heard but Chrome hadn't finalised yet (short words like "हाँ")
    let blocked = false;
    let silenceTimer = null;

    r.onresult = (e) => {
      // Join every piece heard so far into one sentence.
      const results = Array.from(e.results);
      interimText = results.map((res) => res[0].transcript).join(' ').trim();
      el.heard.textContent = '“' + interimText + '”';
      const finals = results.filter((res) => res.isFinal);
      if (finals.length) {
        const start = finals.slice(0, -1).map((res) => res[0].transcript).join(' ');
        const last = finals[finals.length - 1];
        // Alternatives differ only in the last piece, which is where most mishearings are.
        finalTexts = Array.from(last).map((alt) => (start + ' ' + alt.transcript).trim()).filter(Boolean);
      }
      clearTimeout(silenceTimer);
      silenceTimer = setTimeout(() => { try { r.stop(); } catch (_) { /* already stopped */ } }, SILENCE_MS);
    };
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        blocked = true;
        showBanner('The microphone is blocked. Allow it from the address bar, or type below.');
        showTyping();
      } else if (e.error === 'network') {
        blocked = true;
        showBanner('Voice recognition needs an internet connection. You can type below meanwhile.');
        showTyping();
      }
    };
    r.onend = () => {
      clearTimeout(timer);
      clearTimeout(silenceTimer);
      if (state.recog !== r) return;           // we stopped it on purpose
      state.recog = null;
      setMic('idle');
      if (blocked) return;
      // Prefer the full heard text if it is longer than the finalised part (the last word may not be final yet).
      if (interimText && (!finalTexts || interimText.length > finalTexts[0].length)) {
        finalTexts = [interimText, ...(finalTexts || [])];
      }
      if (finalTexts && finalTexts.length) onHeard(finalTexts);
      else onSilence();
    };
    const timer = setTimeout(() => { try { r.stop(); } catch (_) { /* already stopped */ } }, timeoutMs);

    state.recog = r;
    setMic('listening');
    try { r.start(); } catch (_) { state.recog = null; setMic('idle'); }
  }

  function stopListening() {
    const r = state.recog;
    state.recog = null;
    if (r) { try { r.abort(); } catch (_) { /* ignore */ } }
  }

  // ---------- The conversation ----------
  async function onHeard(texts) {
    // We only heard a name last time ("Ramesh bhaiya…"), so join it with what comes now.
    if (state.mode === 'awaitRest') {
      const prefix = state.prefix;
      clearPending();
      if (!texts.some((t) => /^(nahi|nahin|no|cancel|नहीं|रद्द)\b/i.test(t.trim()))) {
        texts = texts.map((t) => prefix + ' ' + t);
      }
    }
    el.heard.textContent = '“' + texts[0] + '”';
    let u;
    try {
      setMic('thinking');
      const body = { texts: texts.slice(0, 5) };
      if (state.mode === 'awaitChoice') body.candidate_ids = state.pending.candidates.map((c) => c.id);
      u = await api('/api/understand', body);
    } catch (err) {
      setMic('idle');
      return say(SAY.serverDown());
    }
    setMic('idle');
    const r = u.result;
    const p = state.pending;

    switch (state.mode) {
      case 'confirmWindow':
        if (u.is_no) cancelPending(true);   // anything else: the timer saves it
        return;

      case 'awaitAmount':
        if (u.is_no) return cancelPending(true);
        if (u.amount_only) {
          p.amount = u.amount_only;
          p.confidence = Math.max(p.confidence, 0.85);
          state.retries = 0;
          return proceed();
        }
        return retry();

      case 'awaitCustomer':
      case 'awaitChoice':
        if (u.is_no && !r.customer) return cancelPending(true);
        if (r.customer) {
          p.customer = r.customer;
          p.candidates = [];
          p.new_name = null;
          state.retries = 0;
          return proceed();
        }
        if (r.candidates.length > 1) {
          p.candidates = r.candidates;
          state.mode = 'awaitChoice';
          return ask(SAY.askWhich(r.candidates));
        }
        if (state.mode === 'awaitCustomer' && r.new_name) {
          p.new_name = r.new_name;
          state.mode = 'awaitNew';
          return ask(SAY.askNew(r.new_name));
        }
        return retry();

      case 'awaitNew':
        if (u.is_yes) {
          try {
            const { customer } = await api('/api/customers', { name: p.new_name.name, hi: p.new_name.raw });
            state.customers.push(customer);
            renderCustomers();
            p.customer = customer;
            p.new_name = null;
            state.retries = 0;
            return proceed();
          } catch (err) {
            clearPending();
            return say(SAY.serverDown());
          }
        }
        if (u.is_no) {
          p.new_name = null;
          state.mode = 'awaitCustomer';
          return ask(SAY.askCustomer());
        }
        return retry();

      case 'awaitYes':
        if (u.is_yes) return commitPending(true);
        if (u.is_no) return cancelPending(true);
        return retry();

      default:
        // "nahi" right after an entry saved also undoes it.
        if (u.is_no && r.intent === 'UNKNOWN' && Date.now() - state.lastSavedAt < 5000) return undoLast();
        return handleCommand(r);
    }
  }

  function onSilence() {
    if (state.mode === 'confirmWindow') return;          // silence means "yes, save it"
    if (state.mode !== 'idle') return retry();
    state.fails++;
    if (state.fails >= 2) { showTyping(); return say(SAY.typeInstead()); }
    say(SAY.notHeard(), () => listen());
  }

  async function handleCommand(r) {
    switch (r.intent) {
      case 'UNDO':
        state.fails = 0;
        return undoLast();
      case 'TOP': {
        state.fails = 0;
        const list = state.customers.filter((c) => c.balance > 0).sort((a, b) => b.balance - a.balance).slice(0, 3);
        return say(SAY.top(list));
      }
      case 'TODAY': {
        state.fails = 0;
        const today = new Date().toDateString();
        const credits = state.entries.filter((e) => e.type === 'CREDIT' && new Date(e.at).toDateString() === today);
        return say(SAY.today(credits.reduce((sum, e) => sum + e.amount, 0), credits.length));
      }
      case 'BALANCE':
      case 'CREDIT':
      case 'PAYMENT':
        state.fails = 0;
        state.retries = 0;
        state.pending = { ...r };
        return proceed();
      default:
        // Only a name so far: wait for the rest instead of saying "samajh nahi aaya".
        if (r.customer || (r.candidates && r.candidates.length)) {
          state.fails = 0;
          state.retries = 0;
          state.prefix = r.transcript;
          state.mode = 'awaitRest';
          return ask(SAY.goOn(r.transcript.trim()));
        }
        state.fails++;
        if (state.fails >= 2) showTyping();
        return say(SAY.notUnderstood());
    }
  }

  // Fill in whatever is missing, one short question at a time, then confirm.
  function proceed() {
    const p = state.pending;
    if (!p.customer) {
      if (p.candidates && p.candidates.length > 1) { state.mode = 'awaitChoice'; return ask(SAY.askWhich(p.candidates)); }
      if (p.new_name && p.intent !== 'BALANCE') { state.mode = 'awaitNew'; return ask(SAY.askNew(p.new_name)); }
      state.mode = 'awaitCustomer';
      return ask(SAY.askCustomer());
    }
    const c = latest(p.customer);
    if (p.intent === 'BALANCE') { clearPending(); return say(SAY.balance(c)); }
    if (!p.amount) { state.mode = 'awaitAmount'; return ask(SAY.askAmount()); }

    // Big amounts, unclear numbers or a guessed entry type: read it all back and wait for "haan".
    if (p.amount > BIG_AMOUNT || p.confidence < 0.7 || p.type_guessed) {
      state.mode = 'awaitYes';
      return ask(SAY.askYes(p));
    }
    // Clear enough: read it back, then give the owner 3 seconds to say "nahi".
    const after = c.balance + (p.intent === 'CREDIT' ? p.amount : -p.amount);
    state.mode = 'confirmWindow';
    renderEntries();
    say(p.intent === 'CREDIT' ? SAY.credit(c, p.amount, after) : SAY.payment(c, p.amount, after), startConfirmWindow);
  }

  function ask(msg) {
    state.lastQuestion = msg;
    say(msg, () => listen());
  }

  // Ask the same question again once. After that, give up gently and offer typing.
  function retry() {
    state.retries++;
    if (state.retries >= 2 || !state.lastQuestion) {
      clearPending();
      showTyping();
      return say(SAY.typeInstead());
    }
    ask(state.lastQuestion);
  }

  function startConfirmWindow() {
    if (state.mode !== 'confirmWindow' || state.confirmTimer) return;
    el.confirmBar.hidden = false;
    el.countdown.classList.remove('run');
    void el.countdown.offsetWidth;          // restart the shrinking bar animation
    el.countdown.classList.add('run');
    state.confirmTimer = setTimeout(() => commitPending(false), CONFIRM_MS + 300);
    listen(CONFIRM_MS);
  }

  async function commitPending(speakAfter) {
    const p = state.pending;
    if (!p) return;
    clearTimeout(state.confirmTimer);
    state.confirmTimer = null;
    stopListening();
    try {
      const { customer } = await api('/api/entries', {
        customer_id: p.customer.id, type: p.intent, amount: p.amount,
        items: p.items || '', transcript: p.transcript || ''
      });
      clearPending();
      state.lastSavedAt = Date.now();
      flash('ok');
      await refresh();
      if (speakAfter) {
        say(p.intent === 'CREDIT' ? SAY.credit(customer, p.amount, customer.balance) : SAY.payment(customer, p.amount, customer.balance));
      }
    } catch (err) {
      clearPending();
      say(SAY.serverDown());
    }
  }

  function cancelPending(speakIt) {
    stopListening();
    clearPending();
    flash('no');
    if (speakIt) say(SAY.cancelled());
  }

  function clearPending() {
    clearTimeout(state.confirmTimer);
    state.confirmTimer = null;
    state.pending = null;
    state.mode = 'idle';
    state.retries = 0;
    state.lastQuestion = null;
    state.prefix = '';
    el.confirmBar.hidden = true;
    renderEntries();
  }

  async function undoLast() {
    if (state.pending) return cancelPending(true);
    try {
      const { removed } = await api('/api/undo', {});
      await refresh();
      if (!removed) return say(SAY.nothingToUndo());
      flash('no');
      say(SAY.undone(removed));
    } catch (err) {
      say(SAY.serverDown());
    }
  }

  // ---------- Screen ----------
  const latest = (c) => state.customers.find((x) => x.id === c.id) || c;

  function setMic(look) {
    el.mic.className = 'mic ' + look;
    const waiting = state.mode !== 'idle' && state.mode !== 'confirmWindow';
    el.status.textContent = {
      idle: waiting ? 'Tap the mic to answer' : 'Tap the mic and speak',
      listening: 'Listening… बोलिए',
      thinking: 'Understanding…',
      speaking: 'Speaking… tap to interrupt'
    }[look];
  }

  function flash(kind) {
    el.flash.textContent = kind === 'ok' ? '✓' : '✕';
    el.flash.className = 'flash ' + kind;
    el.flash.hidden = false;
    setTimeout(() => { el.flash.hidden = true; }, 900);
  }

  function showBanner(text) {
    el.banner.textContent = text;
    el.banner.hidden = false;
  }

  function showTyping() {
    el.typeForm.hidden = false;
    el.typeToggle.hidden = true;
  }

  // Built with textContent (not innerHTML) so a customer's name can never inject HTML.
  function entryItem(e, pending) {
    const li = document.createElement('li');
    li.className = (e.type === 'CREDIT' ? 'credit' : 'payment') + (pending ? ' pending' : '');
    const left = document.createElement('div');
    const who = document.createElement('div');
    who.className = 'who';
    who.textContent = e.name;
    const meta = document.createElement('div');
    meta.className = 'meta';
    const when = pending ? 'saving…' : new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    meta.textContent = [e.type === 'CREDIT' ? 'Udhaar' : 'Jama', e.items, when].filter(Boolean).join(' · ');
    left.append(who, meta);
    const amt = document.createElement('div');
    amt.className = 'amt';
    amt.textContent = (e.type === 'CREDIT' ? '+' : '−') + '₹' + rs(e.amount);
    li.append(left, amt);
    return li;
  }

  function renderEntries() {
    const list = [];
    const p = state.pending;
    if (p && state.mode === 'confirmWindow') {
      list.push(entryItem({ name: p.customer.name, type: p.intent, amount: p.amount, items: p.items }, true));
    }
    state.entries.slice(-5).reverse().forEach((e) => list.push(entryItem(e, false)));
    if (!list.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = 'No entries yet';
      list.push(li);
    }
    el.entries.replaceChildren(...list);
  }

  function renderCustomers() {
    const rows = [...state.customers].sort((a, b) => b.balance - a.balance).map((c) => {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = c.name;
      const bal = document.createElement('span');
      bal.className = 'bal';
      bal.textContent = '₹' + rs(c.balance);
      li.append(name, bal);
      return li;
    });
    el.customers.replaceChildren(...rows);
  }

  // Typed text and tapped example phrases go through exactly the same path as speech.
  function runText(text) {
    text = text.trim();
    if (!text) return;
    stopSpeaking();
    stopListening();
    onHeard([text]);
  }

  // ---------- Wiring ----------
  el.mic.addEventListener('click', () => {
    if (state.speaking) stopSpeaking();                 // owner interrupts: stop talking and listen
    if (state.recog) { stopListening(); setMic('idle'); return; }
    if (state.mode === 'confirmWindow' && !state.confirmTimer) return startConfirmWindow();
    listen();
  });

  el.cancelBtn.addEventListener('click', () => cancelPending(true));

  el.typeToggle.addEventListener('click', () => { showTyping(); el.typeInput.focus(); });

  el.typeForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runText(el.typeInput.value);
    el.typeInput.value = '';
  });

  el.tips.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    if (state.mode !== 'idle') clearPending();
    runText(button.textContent);
  });

  el.lang.addEventListener('change', () => {
    try { localStorage.setItem('bolo-lang', el.lang.value); } catch (_) { /* private mode */ }
  });

  el.resetBtn.addEventListener('click', async () => {
    stopSpeaking();
    stopListening();
    clearPending();
    await api('/api/reset', {});
    el.replyBox.hidden = true;
    el.heard.textContent = '';
    await refresh();
  });

  // ---------- Start ----------
  try {
    const saved = localStorage.getItem('bolo-lang');
    if (saved) el.lang.value = saved;
  } catch (_) { /* private mode */ }

  if (!Recognition) {
    showBanner('Voice input needs Chrome or Edge. Spoken replies still work, and you can type below.');
    showTyping();
  } else if (!window.isSecureContext) {
    showBanner('The microphone only works on localhost or an https address. You can type below.');
    showTyping();
  }
  if ('speechSynthesis' in window) speechSynthesis.getVoices();   // starts loading the voices early

  setMic('idle');
  refresh().catch(() => showBanner('Could not reach the server. Is it running?'));
})();
