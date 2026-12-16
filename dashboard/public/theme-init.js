// Apply the stored theme before the first paint to avoid a flash of the wrong theme.
try {
  var stored = localStorage.getItem("sentinelle.theme");
  var dark = stored ? stored === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.classList.toggle("dark", dark);
} catch (e) {
  // storage unavailable: keep the default light theme
}
