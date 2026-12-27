/* Bundles web/host.js, or the module named as the argument (kithost), for desma's JavaScriptCore contexts. The dev and app builds
   call it once for each of the two. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, relative, resolve } from "node:path";

const root = fileURLToPath(new URL("../web/", import.meta.url));
const modules = new Map();

// Visit dependencies first and give each module a private scope. Only named imports and
// declaration exports are accepted. An unresolved export fails when the bundle is made.
function visit(file) {
  if (modules.has(file)) {
    const module = modules.get(file);
    if (!module.done) throw new Error(`cyclic import: ${file}`);
    return module;
  }
  const source = readFileSync(file, "utf8");
  const module = { name: `m${modules.size}`, exports: new Set(), code: "", done: false };
  modules.set(file, module);
  const bindings = [];
  const code = source.replace(/^import\s*\{([^}]+)\}\s*from\s*"([.][/][^"\n]+[.]js)";[ \t]*$/gm, (_, list, path) => {
    const dependency = visit(resolve(dirname(file), path));
    for (const name of list.split(",").map(name => name.trim())) {
      if (!/^[$\w]+$/.test(name) || !dependency.exports.has(name)) throw new Error(`unknown import ${name} in ${file}`);
      bindings.push(`const ${name} = ${dependency.name}.${name};`);
    }
    return "";
  }).replace(/^export (function|const|let|class) ([$\w]+)/gm, (_, kind, name) => {
    module.exports.add(name);
    return `${kind} ${name}`;
  });
  if (/^[ \t]*(?:import|export)\b/m.test(code)) throw new Error(`unsupported module syntax in ${file}`);
  module.code = `// ${relative(root, file)}\nconst ${module.name} = (() => {\n"use strict";\n${bindings.join("\n")}\n${code}\nreturn {${[...module.exports].join(",")}};\n})();`;
  module.done = true;
  output.push(module.code);
  return module;
}

const output = [];
const entry = process.argv[2] ?? "host";
if (!["host", "kithost"].includes(entry)) throw new Error("Name host or kithost.");
visit(resolve(root, `${entry}.js`));
process.stdout.write(`/* Bundled design host for JavaScriptCore. */\n(() => {\n${output.join("\n")}\n})();\n`);
