(() => {
  try {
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
  } catch { /* storage unavailable */ }
})();
