/* Loads selected suites when Node runs this file. npm test discovers every test file directly. */
import "./doc.test.js";
import "./snap.test.js";
import "./engine.test.js";
import "./store.test.js";

// The shared command layer runs independently of the editor UI.
import "./replica.test.js";
import "./live.test.js";

// The server loads the same modules through its generated classic script.
import "./host.test.js";

// Brands are designs with their own readers, list line and exported files.
import "./brand.test.js";

// Cropping, copying a style and downloads are pure functions that the interface calls.
import "./crop.test.js";
import "./wear.test.js";
import "./files.test.js";

// Styled words and fitting a page are pure functions behind two operations of the document.
import "./words.test.js";
import "./fit.test.js";

// Templates are designs of one page that another design can take.
import "./template.test.js";

// What an agent sees, and the files a design leaves as.
import "./pictures.test.js";

// What agents are told about searching for pictures.
import "./prompt.test.js";

// A brand's roles, the brand on a page, what is not in the brand, and its finished kit. The brand page loads these when asked.
import "./roles.test.js";
import "./dress.test.js";
import "./check.test.js";
import "./kit.test.js";
import "./read-site.test.js";

// The second bundle, and the rules by which a check walks a folder.
import "./ignore.test.js";
import "./kithost.test.js";

// Which connected agents the copy popover offers to open.
import "./connect.test.js";

// Home keeps the waiting and visible editors in step with the address.
import "./rooms.test.js";

// Lists that redraw while a pointer is down keep the clicked element in place.
import "./press.test.js";
