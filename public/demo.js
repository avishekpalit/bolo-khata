/* Teleprompter for recording the demo video.
   Only appears when the address ends with ?demo, e.g. http://localhost:3000/?demo
   Keys:  → or N = next line,  ← or P = previous line,  H = hide/show. */
(() => {
  'use strict';
  if (!new URLSearchParams(location.search).has('demo')) return;

  // Each step: what you say to the camera (tell), what you say to the app (say), and a stage note.
  const STEPS = [
    { tell: 'India has about 13 million kirana shops, and they give goods on credit, udhaar, every day. Most track it in memory or a torn notebook, so entries get missed and amounts get disputed. Typing in a busy shop doesn\'t work. So in Bolo Khata, you just say the entry.' },
    { tell: 'It\'s a Python FastAPI app that starts with one Docker command and needs no API keys. Speech runs in the browser, and the Python server understands Hindi, Hinglish and English.', note: 'Show the terminal briefly, then come back here.' },
    { say: 'Ramesh bhaiya, do kilo cheeni aur ek tel, dhai sau, udhaar.', note: 'Stay quiet while the bar runs down.' },
    { tell: 'It worked out that do kilo is a quantity and dhai sau is 250 rupees, found Ramesh, and read it back. I stayed quiet for 3 seconds, so it saved.' },
    { say: 'Sharma ji, teen sau, udhaar.', note: 'As soon as it reads back, say: "Nahi."' },
    { tell: 'If it\'s wrong, I just say nahi and nothing is saved.' },
    { say: 'Sharma ji ne paanch sau diye.', note: 'Payments lower the balance.' },
    { say: 'Sunita, teen sau, udhaar.', note: 'When it asks which one, say: "Yadav."' },
    { tell: 'There are two Sunitas, so it asks instead of guessing.' },
    { say: 'Ramesh ka udhaar likho.', note: 'When it asks "Kitne rupaye?", say: "Dedh sau."' },
    { tell: 'I didn\'t say an amount, so it asks. It never guesses money.' },
    { say: 'Ramesh, saat hazaar, udhaar.', note: 'When it asks "Sahi hai?", say: "Haan."' },
    { tell: 'Anything over 5,000 rupees needs a spoken haan before it\'s saved.' },
    { say: 'Ramesh ka kitna baaki hai?' },
    { say: 'Pichla wala hatao.' },
    { tell: 'Speak, and the ledger writes itself: no typing, no reading needed. That\'s Bolo Khata.', note: 'Stop recording.' }
  ];

  let index = 0;

  const bar = document.createElement('aside');
  bar.className = 'prompter';
  bar.innerHTML = `
    <div class="prompter-head">
      <span class="prompter-step"></span>
      <span class="prompter-kind"></span>
      <span class="prompter-keys">← → to move · H to hide</span>
    </div>
    <p class="prompter-line"></p>
    <p class="prompter-note"></p>`;
  document.body.appendChild(bar);
  document.body.classList.add('with-prompter');

  const stepEl = bar.querySelector('.prompter-step');
  const kindEl = bar.querySelector('.prompter-kind');
  const lineEl = bar.querySelector('.prompter-line');
  const noteEl = bar.querySelector('.prompter-note');

  function show() {
    const step = STEPS[index];
    const speakingToApp = Boolean(step.say);
    stepEl.textContent = `${index + 1} / ${STEPS.length}`;
    kindEl.textContent = speakingToApp ? '🎙 Tap the mic and say' : '🗣 Say to the camera';
    kindEl.className = 'prompter-kind ' + (speakingToApp ? 'to-app' : 'to-camera');
    lineEl.textContent = speakingToApp ? `“${step.say}”` : step.tell;
    noteEl.textContent = step.note || '';
    noteEl.hidden = !step.note;
  }

  document.addEventListener('keydown', (e) => {
    if (e.target.closest('input, select, textarea')) return;   // don't steal keys while typing
    const key = e.key.toLowerCase();
    if (key === 'arrowright' || key === 'n') index = Math.min(index + 1, STEPS.length - 1);
    else if (key === 'arrowleft' || key === 'p') index = Math.max(index - 1, 0);
    else if (key === 'h') { bar.hidden = !bar.hidden; return; }
    else return;
    e.preventDefault();
    show();
  });

  show();
})();
