(() => {
  const root = document.documentElement;
  const apply = (t) => { root.dataset.theme = t === "light" ? "light" : "dark"; };
  apply("dark");
  chrome.storage.local.get({ theme: "dark" }, (s) => apply(s.theme));
  chrome.storage.onChanged.addListener((c, area) => {
    if (area === "local" && c.theme) apply(c.theme.newValue);
  });
})();
