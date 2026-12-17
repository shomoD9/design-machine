/*
 * assets.d.ts — TypeScript's view of non-code imports. build.mjs loads .css as CSS for the app (src/app/index.tsx
 * imports styles.css for its side effect) and as text for the sheet runtime (src/sheet/runtime.tsx puts
 * sheet.css inside each artefact's shadow root).
 */
declare module "*.css" {
  const text: string;
  export default text;
}
