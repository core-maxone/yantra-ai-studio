(() => {
  const loadJSON = (key, fallback) => {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
  };
  try {
    // Migrate legacy askdo_* keys to yantra_* keys
    const legacy = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key && key.startsWith('askdo_')) legacy.push(key);
    }
    for (const key of legacy) {
      const target = `yantra_${key.slice(6)}`;
      const value = localStorage.getItem(key);
      if (value !== null && localStorage.getItem(target) === null) localStorage.setItem(target, value);
      localStorage.removeItem(key);
    }

    // Initialize modality providers from connected provider on first run
    const chatProv = loadJSON('yantra_chatProvider', null);
    const imageProv = loadJSON('yantra_imageProvider', null);
    const videoProv = loadJSON('yantra_videoProvider', null);
    const providersArray = loadJSON('yantra_providers', []);
    const firstProvider = providersArray[0];

    // If any modality provider is missing, set it to the first connected provider
    if (firstProvider && !chatProv) {
      localStorage.setItem('yantra_chatProvider', JSON.stringify(firstProvider));
    }
    if (firstProvider && !imageProv) {
      localStorage.setItem('yantra_imageProvider', JSON.stringify(firstProvider));
    }
    if (firstProvider && !videoProv) {
      localStorage.setItem('yantra_videoProvider', JSON.stringify(firstProvider));
    }
  } catch { /* storage unavailable */ }
})();
