/* Which files of a codebase `desma check` leaves alone: the folders that tools fill, what Git is told to ignore, and everything
   that is no source text. Pure functions: kithost.js hands them to server/check.blood, which walks the folders itself.
   test/ignore.test.js tests them. */

const TOOLS = [".git", "node_modules", "dist", "build"];
const SOURCE = /\.(?:css|scss|sass|less|styl|pcss|postcss|html?|xhtml|svg|vue|svelte|astro|mdx?|[cm]?[jt]sx?|json|php|erb|ejs|hbs|liquid|twig|njk|py|rb|swift|kt|dart)$/i;
// These hold thousands of values that nobody wrote.
const MADE = /(?:^|\/)(?:package-lock\.json|[^/]*\.min\.(?:js|css)|[^/]*\.map)$/i;

// One line of a .gitignore as a test on a path below that file's folder, or null for a comment and an empty line.
function rule(row) {
  let text = row.replace(/(?<!\\)\s+$/, "").replace(/\\(\s)/g, "$1");
  if (!text || text[0] === "#") return null;
  const back = text[0] === "!";
  if (back) text = text.slice(1);
  const folder = text.endsWith("/");
  if (folder) text = text.slice(0, -1);
  // A slash anywhere but at the end ties the pattern to the folder of the file. Without one it holds at every depth.
  const tied = text.includes("/");
  let out = "";
  for (let i = text[0] === "/" ? 1 : 0; i < text.length; i++) {
    const sign = text[i];
    if (sign === "*" && text[i + 1] === "*") {
      const start = i === 0 || text[i - 1] === "/";
      i++;
      if (start && text[i + 1] === "/") { out += "(?:[^/]+/)*"; i++; } else out += start ? ".*" : "[^/]*";
    } else if (sign === "*") out += "[^/]*";
    else if (sign === "?") out += "[^/]";
    else if (sign === "[" && text.indexOf("]", i + 2) > 0) {
      const end = text.indexOf("]", i + 2);
      out += `[${text.slice(i + 1, end).replace(/^!/, "^").replace(/[\\[]/g, "\\$&")}]`;
      i = end;
    } else out += (sign === "\\" && i + 1 < text.length ? text[++i] : sign).replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
  }
  // A pattern that no regular expression can be made of matches nothing, as in Git.
  try { return { back, folder, test: new RegExp(`^${tied ? "" : "(?:.*/)?"}${out}$`) }; } catch { return null; }
}

/* What to look at in one folder. `ignores` are the .gitignore files from the top down to it, each { at, text } with the path of
   its folder ("" for the top), and `entries` are { path, folder }. The answer has the paths to go on with, folders and files. */
export function kept(ignores, entries) {
  const files = ignores.map(({ at, text }) => ({ at, rules: String(text).split(/\r?\n/).map(rule).filter(Boolean) }));
  return entries.filter(({ path, folder }) => {
    const name = path.split("/").at(-1);
    if (folder ? TOOLS.includes(name) : !SOURCE.test(name) || MADE.test(path)) return false;
    let left = false;
    // The last rule that fits counts, and those of a deeper folder come after those above it.
    for (const { at, rules } of files) {
      const own = at ? path.slice(at.length + 1) : path;
      for (const { back, folder: only, test } of rules) if ((!only || folder) && test.test(own)) left = !back;
    }
    return !left;
  }).map(({ path }) => path);
}
