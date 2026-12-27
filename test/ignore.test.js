/* Which files `desma check` looks at in a folder. test/index.js loads this suite. */
import test from "node:test";
import assert from "node:assert/strict";
import { kept } from "../web/ignore.js";

const files = (...paths) => paths.map(path => path.endsWith("/") ? { path: path.slice(0, -1), folder: true } : { path, folder: false });
const left = (ignores, ...paths) => kept(ignores, files(...paths));

test("a check leaves the folders of tools and everything that is no source text", () => {
  assert.deepEqual(left([], ".git/", "node_modules/", "dist/", "build/", "src/", ".storybook/", "a.css", "b.tsx", "c.png", "d.min.js", "package-lock.json", "LICENSE", "tailwind.config.mjs", "page.html.erb"),
    ["src", ".storybook", "a.css", "b.tsx", "tailwind.config.mjs", "page.html.erb"]);
});

test("a check reads .gitignore as Git does", () => {
  const top = [{ at: "", text: "# words\n\n*.gen.css\n/only-here.css\nout/\nsrc/**/old.css\n!keep.gen.css\nlogs*\n[ab].css\nend.css  \r\n" }];
  assert.deepEqual(left(top, "a.gen.css", "keep.gen.css", "only-here.css", "src/only-here.css", "out/", "out.css", "src/old.css", "src/x/y/old.css", "logs/", "a.css", "c.css", "end.css"),
    ["keep.gen.css", "src/only-here.css", "out.css", "c.css"]);
  // A deeper file counts from its own folder, and after the one above it.
  const both = [...top, { at: "src", text: "/tmp\n!a.css" }];
  assert.deepEqual(left(both, "src/tmp/", "src/x/tmp/", "src/a.css", "a.css"), ["src/x/tmp", "src/a.css"]);
  assert.deepEqual(left([{ at: "", text: "[z-a].css\n**/deep.css\nfolder/**\na\\*b.css" }], "z.css", "x/deep.css", "deep.css", "folder/a.css", "a*b.css", "axb.css"), ["z.css", "axb.css"]);
});
