/* Teleprompter for recording the demo video.
   Only appears when the address ends with ?demo, e.g. http://localhost:3000/?demo
   Keys:  → or N = next line,  ← or P = previous line,  H = hide/show. */
(() => {
  'use strict';
  if (!new URLSearchParams(location.search).has('demo')) return;

  // Each step: what you narrate to the viewer (tell), what you say to the app (say), and a stage note.
  // Short version: about 2.5 minutes. Narration is one short line per step.
  const STEPS = [
    { tell: 'India has about 13 million kirana shops that give goods on credit every day, mostly tracked in a notebook. Typing at a busy counter doesn\'t work, so in Bolo Khata you just say the entry.' },
    { say: 'Ramesh bhaiya, do kilo cheeni aur ek tel, dhai sau, udhaar.', note: 'Stay quiet while the bar runs down. Then narrate the next line.' },
    { tell: 'It found Ramesh, knew do kilo is a quantity and dhai sau is 250, read it back, and saved after 3 seconds. Saying nahi would have cancelled it.' },
    { say: 'Sharma ji ne paanch sau diye.', note: 'A payment: the balance goes down.' },
    { say: 'Sunita, teen sau, udhaar.', note: 'When it asks which one, say: "Yadav." Then narrate.' },
    { tell: 'Two Sunitas, so it asks instead of guessing. It never guesses money either.' },
    { say: 'Ramesh, saat hazaar, udhaar.', note: 'When it asks "Sahi hai?", say: "Haan." Then narrate.' },
    { tell: 'Big amounts need a spoken haan.' },
    { say: 'Ramesh ka kitna baaki hai?' },
    { tell: 'It runs in Docker with no API keys, understands Hindi, Hinglish and English, and "pichla wala hatao" undoes any entry. Speak, and the ledger writes itself. That\'s Bolo Khata.', note: 'Stop recording.' }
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
    kindEl.textContent = speakingToApp ? '🎙 Tap the mic and say' : '🗣 Narrate';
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
