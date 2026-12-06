(() => {
  // Keep the original text so game logic, labels and clipboard still read the same values.
  const glyphs = {
    '🧭':'compass', '🔔':'bell', '🔨':'hammer', '🏗':'hammer', '👥':'people', '👪':'people',
    '🛡':'shield', '🏆':'trophy', '🚩':'flag', '🐾':'paw', '🌿':'leaf', '🤝':'handshake',
    '📊':'chart', '📈':'chart', '📚':'book', '📖':'book', '⚒':'tools', '🛠':'tools',
    '⚙':'settings', '🌐':'globe', '🌍':'globe', '🏠':'home', '🏡':'home', '🏘':'home',
    '🛖':'home', '➕':'plus', '➖':'minus', '↻':'refresh', '🪵':'wood', '🪨':'stone',
    '🍎':'food', '🍖':'food', '🥖':'food', '💧':'water', '📦':'crate', '⚠':'warning',
    '✅':'check', '✓':'check', '✕':'close', '⛔':'close', '🔒':'lock', '🔐':'lock',
    '🔑':'key', '🕒':'clock', '⏳':'hourglass', '📅':'calendar', '☀':'sun', '🌅':'sun',
    '🌙':'moon', '🌧':'cloud', '📍':'pin', '❤':'heart', '💞':'heart', '🔥':'flame',
    '✨':'star', '⭐':'star', '🔬':'flask', '🧪':'flask', '📜':'scroll', '📋':'scroll',
    '🏛':'castle', '🏰':'castle', '🌳':'tree', '🔎':'search', '🔍':'search', '⚓':'anchor',
    '🛶':'boat', '🪓':'axe', '⛏':'pick', '⚔':'sword', '📬':'mail', '📩':'mail',
    '📨':'mail', '🗺':'map', '🛒':'cart', '🚚':'cart', '🛞':'wheel', '🪙':'coin',
    '💎':'gem', '🌾':'wheat', '🐇':'rabbit', '🐎':'horse', '🦄':'horse', '🐖':'pig',
    '🐂':'cow', '🐄':'cow', '🐟':'fish', '🐉':'dragon', '❄':'snow', '🚶':'walk',
    '👣':'walk', '🧑':'person', '👨':'person', '👩':'person', '👤':'person', '👷':'person',
    '👶':'person', '👧':'person', '👦':'person', '🧍':'person', '🤰':'person', '⚖':'scales',
    '🗑':'bin', '✏':'edit', '🧺':'basket', '🥛':'jar', '🪣':'jar', '🦪':'shell',
    '🪸':'shell', '🧱':'brick', '🔭':'telescope', '⛺':'tent', '🏕':'tent', '🍄':'mushroom',
    '🧚':'wing', '🧜':'wave', '🌊':'wave', '🎁':'gift', '👁':'eye', '💤':'sleep',
    '🐍':'snake', '🐸':'frog', '🐧':'penguin', '🗿':'monument', '🐜':'bug', '🎵':'music',
    '📥':'download', '📤':'upload', '🌱':'seed', '🏹':'bow', '🎒':'bag', '🎨':'palette', '🟢':'dot', '🟩':'dot'
  };
  const expression = new RegExp(
    '[' + Object.keys(glyphs).join('') + '][\uFE0E\uFE0F]?\\p{Emoji_Modifier}?', 'gu'
  );
  const excluded = 'script,style,noscript,textarea,select,option,pre,code,svg,canvas,[contenteditable],.realm-glyph';
  const ns = 'http://www.w3.org/2000/svg';
  const sprite = new URL('realm-icons.svg?v=1', document.currentScript.src).href;

  function decorateText(node) {
    const source = node.data;
    const matches = [...source.matchAll(expression)].filter(match =>
      source[match.index - 1] !== '\u200D' && source[match.index + match[0].length] !== '\u200D'
    );
    if (!matches.length) return;

    const fragment = document.createDocumentFragment();
    let end = 0;
    for (const match of matches) {
      const glyph = match[0];
      if (end < match.index) fragment.append(source.slice(end, match.index));
      const wrapper = document.createElement('span');
      wrapper.className = 'realm-glyph';
      const original = document.createElement('span');
      original.className = 'realm-glyph-text';
      original.textContent = glyph;
      const icon = document.createElementNS(ns, 'svg');
      icon.setAttribute('class', 'realm-icon');
      icon.setAttribute('aria-hidden', 'true');
      icon.setAttribute('focusable', 'false');
      const use = document.createElementNS(ns, 'use');
      use.setAttribute('href', sprite + '#' + glyphs[String.fromCodePoint(glyph.codePointAt(0))]);
      icon.append(use);
      wrapper.append(original, icon);
      fragment.append(wrapper);
      end = match.index + glyph.length;
    }
    if (end < source.length) fragment.append(source.slice(end));
    node.replaceWith(fragment);
  }

  function decorate(root) {
    if (!root.isConnected) return;
    if (root.nodeType === Node.TEXT_NODE) {
      if (!root.parentElement?.closest(excluded)) decorateText(root);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE || root.closest(excluded)) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        return node.matches(excluded) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      }
    });
    const textNodes = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode);
    textNodes.forEach(decorateText);
  }

  decorate(document.body);
  const observer = new MutationObserver(records => {
    observer.disconnect();
    const roots = new Set();
    for (const record of records) {
      if (record.type === 'characterData') roots.add(record.target);
      else for (const node of record.addedNodes) roots.add(node);
    }
    roots.forEach(decorate);
    observer.observe(document.body, options);
  });
  const options = {subtree: true, childList: true, characterData: true};
  observer.observe(document.body, options);
})();
